import {
  TEXT_SELECTION_ACTION_V1,
  WEB_ACTIVE_CONTEXT_V1,
  type ActiveWebContext
} from '@valley/plugin-sdk'
import { api } from './runtime'

export type { ActiveWebContext }

function current(): ActiveWebContext | null {
  return api.interop.state.get(WEB_ACTIVE_CONTEXT_V1)
}

/** The private page in front. Only Surfing's own sidebar reads it: every plugin can read what is published. */
const privatePage = () => api.runtime.getOrCreate('surfing.privatePage', () => ({ page: null as ActiveWebContext | null, listeners: new Set<() => void>() }))
function setPrivatePage(page: ActiveWebContext | null): void {
  const state = privatePage()
  if (state.page === page) return
  state.page = page
  state.listeners.forEach((listener) => listener())
}
const same = (prev: ActiveWebContext | null, ctx: ActiveWebContext): boolean => prev?.instanceId === ctx.instanceId && prev.url === ctx.url && prev.title === ctx.title

/** The website in front, a private one included. */
export const activeWebContext = (): ActiveWebContext | null => privatePage().page ?? current()
export function onActiveWebContext(listener: () => void): () => void {
  const { listeners } = privatePage(), off = api.interop.state.subscribe(WEB_ACTIVE_CONTEXT_V1, listener)
  listeners.add(listener)
  return () => { listeners.delete(listener); off() }
}

export function publishWebContext(ctx: ActiveWebContext, isPrivate = false): void {
  if (isPrivate) {
    if (!same(privatePage().page, ctx)) setPrivatePage(ctx)
    if (current()) api.interop.state.publish(WEB_ACTIVE_CONTEXT_V1, null)
    return
  }
  if (!same(current(), ctx)) api.interop.state.publish(WEB_ACTIVE_CONTEXT_V1, ctx)
  setPrivatePage(null)
}

export function clearWebContext(instanceId: string): void {
  if (privatePage().page?.instanceId === instanceId) setPrivatePage(null)
  const prev = current()
  if (!prev || prev.instanceId !== instanceId) return
  api.interop.state.publish(WEB_ACTIVE_CONTEXT_V1, null)
}

export function requestWebNoteFromSelection(url: string, snippet: string): void {
  const action = api.interop.extensions.providers(TEXT_SELECTION_ACTION_V1)
    .find(({ extension }) => extension.surfaces.includes('web'))
  if (!action) return
  void action.extension.run({ surface: 'web', url, text: snippet.trim().slice(0, 200) })
}
