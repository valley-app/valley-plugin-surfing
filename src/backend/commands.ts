/** The backend exports `ui.commands` in config.json names. Each works on the store of the call that runs it. */
import type { PluginBackendOperationContext } from '@valley/plugin-sdk'
import { createDataOwner } from './data'
import { fetchUrl } from './fetch'
import { shortRevision } from '../revision'

type Owner = ReturnType<typeof createDataOwner>
type Context = Pick<PluginBackendOperationContext, 'api' | 'cancellation'>

const owner = (context: Context): Owner => createDataOwner(context.api, () => context.cancellation.throwIfAborted())
const data = (method: keyof Owner) => async (input: unknown, context: Context): Promise<unknown> => owner(context)[method](input)
/** Valley does not say who calls, so the pages of a profile whose Agent switch is off are refused to everybody. */
async function assertReadable(store: Owner, id: unknown): Promise<void> {
  const profile = (await store['profiles.list']({})).profiles.find((entry) => entry.id === id)
  if (profile && !profile.assistant) throw Object.assign(new Error(`The agent may not use the “${profile.name}” profile`), { code: 'ACTION_UNAVAILABLE', outcome: 'not-applied', retryable: false })
}
/** A list of one profile's pages. */
const pages = (method: 'saved.list' | 'history.list') => async (input: unknown, context: Context): Promise<unknown> => {
  const store = owner(context)
  await assertReadable(store, (input as { profileId?: unknown } | null)?.profileId)
  return await store[method](input)
}

export const commandFetchUrl = async (input: unknown, context: Context): Promise<unknown> => fetchUrl(context.api, input, context.cancellation)
export const commandProfilesList = data('profiles.list')
export const commandProfilesSet = data('profiles.set')
export const commandProfilesCreate = data('profiles.create')
export const commandProfilesPatch = data('profiles.patch')
export const commandProfilesDelete = data('profiles.delete')
export const commandSavedList = pages('saved.list')
export const commandSavedSet = data('saved.set')
export const commandHistoryList = pages('history.list')
/** The same lists in a workflow the person built: its blocks read every profile, as before. */
export const workflowSavedList = data('saved.list')
export const workflowHistoryList = data('history.list')
export const commandHistoryClear = data('history.clear')
export const commandHistoryAppend = data('history.append')
export const commandHistoryDelete = data('history.delete')
export const commandHistoryRetitle = data('history.retitle')

/** What a command would change, as it is now: Valley asks before the preview and again before the approved run. */
const revision = (read: (owner: Owner, input: Record<string, unknown>) => Promise<unknown>) => async (request: unknown, context: Context): Promise<unknown> => {
  const input = (request as { input?: unknown } | null)?.input
  return shortRevision(await read(owner(context), input && typeof input === 'object' ? input as Record<string, unknown> : {}))
}

export const commandProfilesRevision = revision(async (owner) => (await owner['profiles.list']({})).revisions)
export const commandSavedRevision = revision(async (owner, { profileId, kind }) => (await owner['saved.list']({ profileId, kind })).revision)
export const commandHistoryRevision = revision(async (owner, { profileId }) => (await owner['history.list']({ profileId })).revision)
/** It holds page titles, and a preview shows it without a question. */
export const commandVisitsRevision = revision(async (owner, { profileId, id, ids }) => {
  await assertReadable(owner, profileId)
  const named = new Set<unknown>(Array.isArray(ids) ? ids : [id])
  return (await owner['history.list']({ profileId })).pages.filter((page) => named.has(page.id)).map((page) => [page.id, page.title])
})

export const revisions = { commandProfilesRevision, commandSavedRevision, commandHistoryRevision, commandVisitsRevision }
