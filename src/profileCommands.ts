/** The commands on browser profiles, their Timeline and their saved pages. */
import type { PluginViewCommandContext } from '@valley/plugin-sdk'
import type { WebStore } from './store'
import { canDeleteProfile, INCOGNITO_PROFILE_ID, isIncognito, profileSettingsPatchSchema, type WebProfile } from './profiles'
import { byPerson, command, digest, refused } from './session'
import { uiText } from './localization'

const required = (value: string, key: string): string => {
  if (!value.trim()) throw new Error(uiText('surfing.error.required', { value: key }))
  return value.trim()
}

export const safeUrl = (raw: string): string => {
  const url = new URL(required(raw, 'url'))
  if (!['https:', 'http:'].includes(url.protocol)) throw new Error(uiText('surfing.error.url'))
  return url.href
}

export function profileFor(store: WebStore, id: string): WebProfile {
  const profile = store.getSnapshot().profiles.find((item) => item.id === id)
  if (!profile) throw refused('TARGET_NOT_FOUND', uiText('surfing.error.profile'))
  return profile
}

/**
 * Refuses a profile whose Agent switch is off, unless the person asks: its pages are not for an agent to read or change.
 * A revision tells of them too, in a preview nobody is asked about, and Valley does not say who wants it: it refuses everybody.
 */
function readableProfile(store: WebStore, id: string, context?: PluginViewCommandContext): void {
  const { name } = profileFor(store, id)
  if (!(context && byPerson(context)) && !store.assistantMay(id)) throw refused('ACTION_UNAVAILABLE', uiText('surfing.error.assistantOff', { p0: name }))
}

async function profileRevision(store: WebStore, profileId: string): Promise<string> {
  const before = JSON.stringify(profileFor(store, profileId))
  const revision = await digest(before)
  if (JSON.stringify(profileFor(store, profileId)) !== before) throw refused('REVISION_CONFLICT', uiText('surfing.error.profileChanged'))
  return revision
}

type ProfileInput = { profileId: string }
const profileInput = ({ profileId }: ProfileInput): ProfileInput => ({ profileId: required(profileId, 'profileId') })

const listProfiles = command({ profiles: true, run: ({ store }) => store.getSnapshot().profiles })

const readProfileSettings = command({
  profiles: true,
  parse: profileInput,
  revision: ({ store }, { profileId }) => profileRevision(store, profileId),
  run: async ({ store }, { profileId }) => {
    await store.flushProfiles()
    return { profile: profileFor(store, profileId), revision: await profileRevision(store, profileId) }
  }
})

const patchProfileSettings = command({
  profiles: true,
  parse: ({ profileId, expectedRevision, patch }: ProfileInput & { expectedRevision: string; patch: unknown }) => ({ profileId, expectedRevision, patch: profileSettingsPatchSchema.parse(patch) }),
  run: async ({ store }, { profileId, expectedRevision, patch }) => {
    if (expectedRevision !== await profileRevision(store, profileId)) throw refused('REVISION_CONFLICT', uiText('surfing.error.profileChanged'))
    const settings = patch as Parameters<WebStore['patchProfileSettings']>[1]
    if (isIncognito(profileFor(store, profileId)) && ['name', 'icon', 'private', 'assistant'].some((key) => Object.hasOwn(settings, key))) throw refused('ACTION_UNAVAILABLE', uiText('surfing.error.incognito'))
    await store.patchProfileSettings(profileId, settings)
    return { value: { profile: profileFor(store, profileId), revision: await profileRevision(store, profileId) }, revert: null }
  }
})

const createProfile = command({
  profiles: true,
  parse: ({ name }: { name: string }) => ({ name: required(name, 'name') }),
  revision: ({ store }) => store.getSnapshot().profiles.map(({ id, name }) => [id, name]),
  run: async ({ store }, { name }) => ({ value: profileFor(store, await store.createProfile(name)), revert: null })
})

const deleteProfile = command({
  profiles: true,
  parse: profileInput,
  run: async ({ store }, { profileId }) => {
    profileFor(store, profileId)
    if (profileId === INCOGNITO_PROFILE_ID) throw refused('ACTION_UNAVAILABLE', uiText('surfing.error.incognito'))
    if (!canDeleteProfile(store.getSnapshot().profiles, profileId)) throw refused('ACTION_UNAVAILABLE', uiText('surfing.error.lastProfile'))
    await store.deleteProfile(profileId)
    return { value: { profileId }, revert: null }
  }
})

const clearHistory = command({
  profiles: true,
  parse: profileInput,
  revision: async ({ store }, { profileId }) => {
    readableProfile(store, profileId)
    const visits = await store.readHistory(profileId)
    return [visits.length, visits[0]?.id ?? null, visits[0]?.ts ?? null]
  },
  run: async ({ store }, { profileId }, context) => {
    readableProfile(store, profileId, context)
    await store.clearHistory(profileId)
    return { value: { profileId }, revert: null }
  }
})

const clearBrowserData = command({
  profiles: true,
  parse: profileInput,
  run: async ({ store }, { profileId }) => {
    profileFor(store, profileId)
    await store.clearBrowserData(profileId)
    return { value: { profileId }, revert: null }
  }
})

const readHistory = command({
  profiles: true,
  parse: profileInput,
  run: ({ store }, { profileId }, context) => { readableProfile(store, profileId, context); return store.readHistory(profileId) }
})

interface PageInput extends ProfileInput { kind: 'favorite' | 'reading'; url: string; title?: string }
const pageInput = ({ profileId, kind, url, title = '' }: PageInput): PageInput => ({ profileId: required(profileId, 'profileId'), kind, url: safeUrl(url), title })

const savePage = command({
  profiles: true,
  parse: pageInput,
  revision: async ({ store }, { profileId, kind, url }) => {
    readableProfile(store, profileId)
    await store.ensureProfileLoaded(profileId)
    return store.isSaved(profileId, kind, url)
  },
  run: async ({ store }, { profileId, kind, url, title = '' }, context) => {
    readableProfile(store, profileId, context)
    await store.ensureProfileLoaded(profileId)
    if (kind === 'reading') await store.addToReadingList(profileId, { url, title, ts: Date.now() })
    else if (!store.isFavorite(profileId, url)) await store.toggleFavorite(profileId, { url, title, ts: Date.now() })
    return { value: { profileId, kind, url }, revert: null }
  }
})

const removePage = command({
  profiles: true,
  parse: pageInput,
  run: async ({ store }, { profileId, kind, url }, context) => {
    readableProfile(store, profileId, context)
    await store.ensureProfileLoaded(profileId)
    await store.removeSaved(profileId, kind, url)
    return { value: { profileId, kind, url }, revert: null }
  }
})

const listSavedPages = command({
  profiles: true,
  parse: ({ profileId, cursor, limit = 100 }: ProfileInput & { cursor?: string; limit?: number }) => ({ ...profileInput({ profileId }), cursor, limit }),
  run: ({ api, store }, { profileId, cursor, limit }, context) => { readableProfile(store, profileId, context); return api.data.dataset('saved_pages').query({ where: { profileId }, cursor, limit }) }
})

export const listProfilesCommand = listProfiles.run
export const readProfileSettingsCommand = readProfileSettings.run
export const profileSettingsRevision = readProfileSettings.revision
export const patchProfileSettingsCommand = patchProfileSettings.run
export const createProfileCommand = createProfile.run
export const createProfileRevision = createProfile.revision
export const deleteProfileCommand = deleteProfile.run
export const clearHistoryCommand = clearHistory.run
export const clearHistoryRevision = clearHistory.revision
export const clearBrowserDataCommand = clearBrowserData.run
export const readHistoryCommand = readHistory.run
export const savePageCommand = savePage.run
export const savedPageRevision = savePage.revision
export const removePageCommand = removePage.run
export const listSavedPagesCommand = listSavedPages.run
