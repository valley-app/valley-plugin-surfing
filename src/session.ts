/**
 * What the exported command handlers work on. config.json names them as exports of the UI module, which loads before
 * `register(api)` runs, so each handler looks the running plugin up when it is called.
 */
import type { PluginViewCommandContext, ValleyPluginApi } from '@valley/plugin-sdk'
import type { SurfingBrowserService } from './commands'
import type { WebStore } from './store'
import type { WebFetcher } from './webFetch'
import { uiText } from './localization'
import { shortRevision } from './revision'

export interface Session {
  api: ValleyPluginApi
  store: WebStore
  fetcher: WebFetcher
  /** The person's own commands; `assistant` reaches only the profiles whose Agent switch is on. */
  browser: SurfingBrowserService
  assistant: SurfingBrowserService
  ready: Promise<void>
  /** Refuses once the plugin stopped or another realm opened. */
  assertCurrent(messageKey?: string): void
  /** Runs work the plugin waits for before it stops. */
  accept<T>(operation: () => Promise<T>, messageKey?: string): Promise<T>
}

let session: Session | undefined

export const refused = (code: string, message: string): Error => Object.assign(new Error(message), { code, outcome: 'not-applied', retryable: false })
const changed = (messageKey = 'surfing.error.action'): Error => refused('OWNER_CHANGED', uiText(messageKey))

export function openSession(services: Omit<Session, 'assertCurrent' | 'accept'>): () => Promise<void> {
  const { api } = services
  const root = api.getState().realm?.path
  const pending = new Set<Promise<unknown>>()
  let active = true, revoked = false
  const offRealm = api.subscribeState(['realm'], ({ state }) => { if (state.realm?.path !== root) revoked = true })
  const next: Session = {
    ...services,
    assertCurrent: (messageKey) => { if (!active || revoked || api.getState().realm?.path !== root) throw changed(messageKey) },
    accept: (operation, messageKey) => {
      try { next.assertCurrent(messageKey) } catch (error) { return Promise.reject(error) }
      const task = Promise.resolve().then(operation)
      pending.add(task)
      void task.then(() => pending.delete(task), () => pending.delete(task))
      return task
    }
  }
  session = next
  let closing: Promise<void> | undefined
  return () => {
    if (closing) return closing
    active = false
    offRealm()
    if (session === next) session = undefined
    return closing = Promise.allSettled([...pending]).then(() => {})
  }
}

/** The running plugin with its profiles loaded; refuses while there is none. */
export async function runningSession(profiles = false): Promise<Session> {
  const owner = session
  if (!owner) throw changed()
  owner.assertCurrent()
  await owner.ready.catch((cause: unknown) => { if (profiles) throw Object.assign(refused('ACTION_UNAVAILABLE', cause instanceof Error ? cause.message : String(cause)), { cause }) })
  owner.assertCurrent()
  return owner
}

/** Whether the person runs the command, and not an agent, the command line or another plugin. */
export const byPerson = ({ caller }: PluginViewCommandContext): boolean => caller === 'palette' || caller === 'hotkey'

type Answered<O> = Awaited<O> extends { value: infer V; revert: unknown } ? V : Awaited<O>

export interface CommandHandlers<I, O> {
  /** Refuse while the stored profiles cannot be read. */
  profiles?: boolean
  parse?: (input: I) => I
  revision?: (owner: Session, input: I) => unknown
  run: (owner: Session, input: I, context: PluginViewCommandContext) => O
  text?: (value: Answered<O>) => string
}

/** One command's exports. Each parses its input, and none reaches a store that was replaced while it waited. */
export function command<I, O>({ profiles = false, parse = (input) => input, revision, run, text }: CommandHandlers<I, O>) {
  const open = () => runningSession(profiles)
  return {
    run: async (input: unknown, context: PluginViewCommandContext): Promise<Awaited<O>> => {
      const owner = await open()
      context.cancellation?.throwIfAborted()
      return await run(owner, parse((input ?? {}) as I), context)
    },
    revision: async (input: unknown): Promise<unknown> => {
      const owner = await open()
      return shortRevision(await revision!(owner, parse((input ?? {}) as I)))
    },
    text: (value: unknown): string => text!(value as Answered<O>)
  }
}

/** SHA-256 of a text, for a revision that must not collide. */
export async function digest(text: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}
