/** The commands on one mounted `.url`, `.mhtml` or `.har` view. */
import type { MountedPluginView, PluginViewCommandContext, ValleyPluginApi } from '@valley/plugin-sdk'
import { React, api } from './runtime'
import { command } from './session'

type SurfingFileAction = { type: 'reload' | 'previous' | 'next' | 'save' } | { type: 'draft' | 'search' | 'select' | 'anchor'; value: string }
interface SurfingFileController { snapshot(): Record<string, unknown>; run(action: SurfingFileAction, validate: () => Promise<void>): void | Promise<void> }
interface Entry { target: MountedPluginView; controller: SurfingFileController; signature: string; revision: string; pending: boolean }
type Mount = Pick<MountedPluginView, 'mountId' | 'generation'>
/** `path` is what the Guards are asked about (`files` in config.json), so it must be the file the view shows. */
type Target = Mount & { path: string }
interface FileInput { target: Target; expectedRevision?: string; action?: SurfingFileAction }

const registry = (owner: ValleyPluginApi) => owner.runtime.getOrCreate('surfing.fileCommands', () => ({ entries: new Map<string, Entry>(), identity: crypto.randomUUID(), sequence: 0 }))
const keyOf = (target: Mount) => JSON.stringify([target.mountId, target.generation])
const refused = (code: string, message: string) => Object.assign(new Error(message), { code, outcome: 'not-applied' })

function observe(owner: ValleyPluginApi, target: Target) {
  const state = registry(owner), entry = state.entries.get(keyOf(target))
  if (!entry || entry.target.filePath !== target.path) throw refused('TARGET_REPLACED', 'The exact Surfing file view is unavailable.')
  const view = entry.controller.snapshot(), signature = JSON.stringify(view)
  if (new TextEncoder().encode(signature).byteLength > 131072) throw refused('OUTPUT_TOO_LARGE', 'This complete Surfing file observation exceeds its response bound.')
  if (signature !== entry.signature) { entry.signature = signature; entry.revision = `${state.identity}:${++state.sequence}` }
  return { entry, result: { target: { mountId: target.mountId, generation: target.generation, path: target.path }, filePath: entry.target.filePath, revision: entry.revision, view } }
}

export function useSurfingFileCommands(target: MountedPluginView | undefined, controller: SurfingFileController): void {
  const latest = React.useRef(controller); latest.current = controller
  const [owner] = React.useState(() => api), key = target ? keyOf(target) : null
  React.useEffect(() => { if (!key || !target) return; const state = registry(owner), entry: Entry = { target, controller: { snapshot: () => latest.current.snapshot(), run: (action, validate) => latest.current.run(action, validate) }, signature: '', revision: '', pending: false }; if (state.entries.has(key)) throw new Error('Duplicate Surfing file mount.'); state.entries.set(key, entry); return () => { if (state.entries.get(key) === entry) state.entries.delete(key) } }, [owner, key])
}

/** Forgets every mounted view when the plugin stops. */
export function clearSurfingFileCommands(owner: ValleyPluginApi): void {
  registry(owner).entries.clear()
}

async function control(owner: ValleyPluginApi, { target, expectedRevision, action }: FileInput, { cancellation }: PluginViewCommandContext) {
  const state = registry(owner), { entry, result } = observe(owner, target)
  if (!action || entry.pending || result.revision !== expectedRevision) throw refused('REVISION_CONFLICT', 'Surfing file state changed. Inspect its exact view again.')
  const validate = async (): Promise<void> => {
    if (cancellation?.aborted) throw refused('CANCELLED', 'The Surfing file action was cancelled before dispatch.')
    if (state.entries.get(keyOf(target)) !== entry) throw refused('TARGET_REPLACED', 'The Surfing file mount changed before dispatch.')
  }
  await validate()
  entry.pending = true
  try {
    await entry.controller.run(action, validate)
    if (state.entries.get(keyOf(target)) !== entry) throw new Error('The Surfing file mount changed after dispatch.')
    return { value: { status: 'queued' as const, target: result.target, action: action.type }, revert: null }
  } catch (cause) {
    if ((cause as { outcome?: string } | null)?.outcome === 'not-applied') throw cause
    throw Object.assign(new Error('The Surfing file action dispatched without confirmed effect; inspect its original execution and retained draft instead of replaying.'), { code: 'EFFECT_UNVERIFIED', outcome: 'unknown', retryable: false, cause })
  } finally {
    entry.pending = false
    entry.signature = ''
    entry.revision = `${state.identity}:${++state.sequence}`
  }
}

const inspectView = command({
  revision: ({ api: owner }, { target }: FileInput) => observe(owner, target).result.revision,
  run: ({ api: owner }, { target }: FileInput) => observe(owner, target).result
})
const controlView = command({ run: ({ api: owner }, input: FileInput, context) => control(owner, input, context) })

export const fileViewInspectCommand = inspectView.run
export const fileViewRevision = inspectView.revision
export const fileViewControlCommand = controlView.run
