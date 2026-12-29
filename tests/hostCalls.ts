import type { PluginBackendApi, PluginBackendCommandContext, PluginBackendOperationContext } from '@valley/plugin-sdk'

type Handler = (input: unknown, context: unknown) => unknown
interface BackendCommand { id: string; run: { kind: string; handler: string; request?: { constants?: Record<string, unknown> } }; revisionMethod?: string }

/** A value as it crosses between Valley and the backend: plain data in JSON, and nothing else. */
function wire(value: unknown): unknown {
  const visit = (part: unknown): void => {
    if (typeof part === 'number' ? !Number.isFinite(part) : !['string', 'boolean', 'object'].includes(typeof part)) throw new Error('Backend operation value is not serializable')
    if (!part || typeof part !== 'object') return
    if (!Array.isArray(part) && ![Object.prototype, null].includes(Object.getPrototypeOf(part) as object | null)) throw new Error('Backend operation values require plain objects')
    for (const next of Object.values(part)) if (next !== undefined || Array.isArray(part)) visit(next)
  }
  if (value === undefined) return undefined
  visit(value)
  return JSON.parse(JSON.stringify(value)) as unknown
}

/**
 * Starts a backend and calls its declared commands as Valley does (`pluginRuntimeBootstrap.ts` and `backendCommand.ts`):
 * every call is an operation that is sent `{ input, execution }`. An export the command names takes the bare input and
 * answers the bare result, which Valley wraps in `{ value }`. A name `register` took with `handleOperation` gets the
 * whole call, and that is the only way Valley finds a revision.
 */
export function startHostBackend(module: { register(api: PluginBackendApi): unknown }, commands: readonly BackendCommand[], api: PluginBackendApi) {
  const methods = new Set<string>(), operations = new Map<string, Handler>()
  const take = (name: string) => { if (methods.has(name) || operations.has(name)) throw new Error('Invalid or duplicate backend method') }
  const backendApi = { ...api, rpc: {
    ...api.rpc,
    handle: (name: string) => { take(name); methods.add(name); return () => { methods.delete(name) } },
    handleOperation: (name: string, handler: Handler) => { take(name); operations.set(name, handler); return () => { operations.delete(name) } }
  } } as unknown as PluginBackendApi
  const dispose = module.register(backendApi)
  const declared = commands.filter(({ run }) => run.kind === 'backend')
  for (const name of new Set(declared.map(({ run }) => run.handler))) {
    if (operations.has(name)) continue
    if (methods.has(name)) throw new Error(`The command handler ${name} is registered with api.rpc.handle`)
    const handler = (module as unknown as Record<string, unknown>)[name]
    if (typeof handler !== 'function') throw new Error(`The backend does not export the command handler ${name}`)
    operations.set(name, async (payload, context) => {
      const { input, execution } = payload as { input: unknown; execution: unknown }
      const value: unknown = await (handler as Handler)(input, Object.freeze({ ...context as PluginBackendCommandContext, execution }))
      return { value: value === undefined ? null : value }
    })
  }
  let calls = 0
  const call = async (method: string, { run: { request } }: BackendCommand, input: unknown, as: PluginBackendApi, cancellation: AbortSignal): Promise<unknown> => {
    const operation = operations.get(method), id = `call-${++calls}`
    if (!operation) throw new Error(`Unknown owned backend method: ${method}`)
    const payload = wire({ input: request ? { ...input as object, ...request.constants } : input, execution: { id: `execution-${id}`, correlationId: `correlation-${id}` } })
    return wire(await operation(payload, Object.freeze({ id, cancellation, api: as }) as unknown as PluginBackendOperationContext))
  }
  const named = (id: string): BackendCommand => declared.find((command) => command.id === id)!
  return {
    api: backendApi,
    dispose,
    /** Runs a command and unwraps the `{ value }` Valley requires of the operation. */
    run: async (id: string, input: unknown, as = backendApi, cancellation: AbortSignal = new AbortController().signal): Promise<unknown> => {
      const answer = await call(named(id).run.handler, named(id), input, as, cancellation)
      if (!answer || typeof answer !== 'object' || !Object.hasOwn(answer, 'value')) throw new Error(`The backend handler ${named(id).run.handler} of ${id} must answer { value }`)
      return (answer as { value: unknown }).value
    },
    /** What an approval of the command is tied to: Valley takes the answer as it is, and refuses none or a long one. */
    revision: async (id: string, input: unknown, as = backendApi): Promise<unknown> => {
      const answer = await call(named(id).revisionMethod!, named(id), input, as, new AbortController().signal)
      if (answer === undefined || JSON.stringify(answer).length > 8192) throw new Error(`The revision handler of ${id} answered nothing or too much`)
      return answer
    }
  }
}
