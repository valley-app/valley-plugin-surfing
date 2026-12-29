import { uiText } from './localization'
import type { BrowserAutomationService, BrowserActionResult, BrowserTabResult, ValleyPluginApi } from '@valley/plugin-sdk'
import type { DriverResult } from '@valley/plugin-sdk/types'
import type { TextDocumentRead } from '@valley/plugin-sdk/types'
import type { WebStore } from './store'
import { INCOGNITO_PROFILE_ID } from './profiles'
import { formatFetchResult, htmlToMarkdown, type WebFetchInput } from './webFetch'
import { byPerson, command, digest, refused, type Session } from './session'

interface ClipInput {
  instanceId: string
  collision: 'keep-both' | 'overwrite' | 'cancel'
}

type ClipResult = { cancelled: true } | { relPath: string; url: string; title: string }

function safeClipName(title: string): string {
  return title.replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Untitled clipping'
}

function yamlString(value: string): string {
  return JSON.stringify(value)
}

const unavailableTab = (instanceId: string): BrowserActionResult & { code: string; outcome: 'not-applied' } => ({
  ok: false,
  error: uiText('surfing.error.liveTab', { value: instanceId }),
  code: 'TARGET_NOT_FOUND',
  outcome: 'not-applied'
})

export const driverFailure = (result: { error?: string; code?: unknown; outcome?: unknown }, fallback: string): Error => Object.assign(new Error(result.error || fallback), result.outcome === 'not-applied' ? { code: result.code, outcome: 'not-applied', retryable: false } : {})

/** The assistant's browser service: `open` takes an optional profile (id or name) and `profiles` lists the profiles it may use. */
export interface SurfingBrowserService extends BrowserAutomationService {
  open(url: string, profile?: string): Promise<BrowserTabResult>
  profiles(): Promise<DriverResult & { data?: { profiles: Array<{ id: string; name: string; private: boolean }> } }>
}

/**
 * The browser automation service. The assistant's copy (`assistant`, the default) only reaches profiles
 * whose Assistant switch is on and never Incognito; the user's own ⌘P commands use an unrestricted copy.
 */
export function createBrowserAutomationService(
  api: ValleyPluginApi,
  store: WebStore,
  assistant = true
): SurfingBrowserService {
  const refusal = (error: unknown) => ({ ok: false, error: error instanceof Error ? error.message : String(error), code: (error as { code?: string } | null)?.code ?? 'ACTION_UNAVAILABLE', outcome: 'not-applied' as const })
  const reachable = (instanceId: string): BrowserActionResult | null => {
    const tab = store.getTab(instanceId)
    if (!tab || assistant && tab.profileId === INCOGNITO_PROFILE_ID) return unavailableTab(instanceId)
    if (assistant && !store.assistantMay(tab.profileId)) return refusal(new Error(uiText('surfing.error.assistantOff', { p0: store.getSnapshot().profiles.find((profile) => profile.id === tab.profileId)?.name ?? tab.profileId })))
    return null
  }
  return {
    list: () => store.listBrowserTabs(),
    open: async (url, profile) => {
      let profileId: string
      try { profileId = assistant ? store.assistantProfile(profile).id : store.getSnapshot().activeProfileId } catch (error) { return refusal(error) }
      if (store.entered(url).refusedAddress) return refusal(new Error(uiText('surfing.error.url')))
      const instanceId = store.openTab(url, profileId)
      api.workspace.openMainTab({ instanceId, title: store.openingTitle(instanceId, url.trim()), newTab: true })
      const tab = store.getTab(instanceId)
      const opened = { instanceId, url: tab?.url ?? '', title: tab?.title }
      return { ok: true, data: assistant ? { ...opened, profileId, profile: store.getSnapshot().profiles.find((entry) => entry.id === profileId)?.name ?? profileId } : opened }
    },
    profiles: async () => ({ ok: true, data: { profiles: store.assistantProfiles().map((profile) => ({ id: profile.id, name: profile.name, private: profile.private === true })) } }),
    switch: async (instanceId) => {
      const unavailable = reachable(instanceId)
      if (unavailable) return unavailable
      api.workspace.openMainTab({ instanceId })
      return { ok: true, data: { info: `Revealed tab ${instanceId}.` } }
    },
    close: async (instanceId) => {
      const unavailable = reachable(instanceId)
      if (unavailable) return unavailable
      api.workspace.closeMainTab(instanceId)
      store.closeTab(instanceId)
      return { ok: true, data: { info: `Closed tab ${instanceId}.` } }
    },
    snapshot: (instanceId) => store.browserSnapshot(instanceId),
    readText: (instanceId, maxChars) => store.browserReadText(instanceId, maxChars),
    readHtml: (instanceId) => store.browserReadHtml(instanceId),
    screenshot: (instanceId) => store.browserScreenshot(instanceId),
    navigate: (instanceId, url) => store.browserNavigate(instanceId, url),
    back: (instanceId) => store.browserBack(instanceId),
    forward: (instanceId) => store.browserForward(instanceId),
    reload: (instanceId) => store.browserReload(instanceId),
    click: (instanceId, ref) => store.browserClick(instanceId, ref),
    type: (instanceId, ref, text, submit) => store.browserType(instanceId, ref, text, submit),
    select: (instanceId, ref, value) => store.browserSelect(instanceId, ref, value),
    scroll: (instanceId, dx, dy) => store.browserScroll(instanceId, dx, dy),
    pressKey: (instanceId, key) => store.browserPressKey(instanceId, key)
  }
}

async function clippingPath(
  api: ValleyPluginApi,
  title: string,
  collision: ClipInput['collision'],
  assertActive: () => void
): Promise<{ relPath: string; previous: TextDocumentRead | null } | null> {
  const stem = safeClipName(title)
  const initial = `Clippings/${stem}.md`
  const exists = await api.realm.stat(initial)
  assertActive()
  if (!exists) return { relPath: initial, previous: null }
  if (collision === 'cancel') return null
  if (collision === 'overwrite') {
    const previous = await api.realm.readTextDocument(initial)
    assertActive()
    if (!previous) throw refused('TARGET_NOT_FOUND', uiText('surfing.error.readPage'))
    return { relPath: initial, previous }
  }
  for (let index = 2; index < 10_000; index++) {
    const relPath = `Clippings/${stem} (${index}).md`
    const occupied = await api.realm.stat(relPath)
    assertActive()
    if (!occupied) return { relPath, previous: null }
  }
  throw refused('ACTION_UNAVAILABLE', uiText('surfing.error.clipName'))
}

const tabInput = (usage: string) => (input: { instanceId: string }): { instanceId: string } => {
  const instanceId = input.instanceId.trim()
  if (!instanceId) throw new Error(uiText('surfing.error.usage', { value: usage }))
  return { instanceId }
}

/** The tab as it is now, without its address in the clear: Valley may keep a revision with an approval. */
const tabState = async ({ store }: Session, { instanceId }: { instanceId: string }): Promise<string | null> => {
  const tab = store.getTab(instanceId)
  return tab ? digest(JSON.stringify(tab)) : null
}

const open = command({
  revision: ({ store }, _input: { url?: string }) => store.getSnapshot().activeProfileId,
  run: async ({ browser }, { url = '' }) => {
    const result = await browser.open(url)
    if (!result.ok || !result.data) throw new Error(result.error || uiText('surfing.error.openTab'))
    return { value: result.data, revert: null }
  },
  text: (value) => `Opened ${value.url || 'a new tab'} (${value.instanceId}).`
})

const list = command({
  run: ({ store }, _input: object, context) => ({
    tabs: Object.entries(store.getSnapshot().tabs)
      .filter(([, { profileId }]) => byPerson(context) || store.assistantMay(profileId) && !store.isPrivate(profileId))
      .map(([instanceId, tab]) => ({ instanceId, url: tab.url, title: tab.title, profileId: tab.profileId }))
  }),
  text: ({ tabs }) => tabs.length ? tabs.map((tab) => `- ${tab.title || tab.url || 'New tab'} (${tab.instanceId}) — ${tab.url}`).join('\n') : 'No web tabs open.'
})

const reveal = command({
  parse: tabInput('surfing switch <instanceId>'),
  revision: tabState,
  run: async ({ browser }, { instanceId }) => {
    const result = await browser.switch(instanceId)
    if (!result.ok) throw driverFailure(result, uiText('surfing.error.liveTab', { value: instanceId }))
    return { instanceId }
  },
  text: ({ instanceId }) => `Revealed tab ${instanceId}.`
})

const close = command({
  parse: tabInput('surfing close <instanceId>'),
  revision: tabState,
  run: async ({ browser }, { instanceId }) => {
    const result = await browser.close(instanceId)
    if (!result.ok) throw driverFailure(result, uiText('surfing.error.closeTab'))
    return { value: { instanceId }, revert: null }
  },
  text: ({ instanceId }) => `Closed tab ${instanceId}.`
})

/** What a tab shows, or the driver's own reason why it cannot be read. */
async function readPage(store: WebStore, instanceId: string, messageKey: string) {
  const page = await store.browserReadHtml(instanceId)
  if (page.ok && page.data?.html) return page.data
  const { code } = page as { code?: unknown }
  throw refused(typeof code === 'string' ? code : 'ACTION_UNAVAILABLE', page.error || uiText(messageKey))
}

const clip = command({
  parse: (input: { instanceId: string; collision?: ClipInput['collision'] }): ClipInput => ({ ...tabInput('surfing clip <instanceId>')(input), collision: input.collision ?? 'keep-both' }),
  revision: async ({ store }, { instanceId }) => {
    const { url, title, html } = await readPage(store, instanceId, 'surfing.error.closedTab')
    return digest(JSON.stringify([url, title, html]))
  },
  run: ({ api, store, accept, assertCurrent }, { instanceId, collision }) => accept(async (): Promise<{ value: ClipResult; revert: { label: string; run(): Promise<void>; reapply(): Promise<void> } | null }> => {
    const assertActive = (): void => assertCurrent('surfing.error.saveClip')
    const page = await readPage(store, instanceId, 'surfing.error.readPage')
    assertActive()
    const article = htmlToMarkdown(page.html, page.url)
    if (!article.article || !article.markdown) throw refused('ACTION_UNAVAILABLE', uiText('surfing.error.noArticle'))
    const title = article.title || page.title.trim() || 'Untitled clipping'
    const target = await clippingPath(api, title, collision, assertActive)
    if (!target) return { value: { cancelled: true }, revert: null }
    const content = [
      '---',
      `title: ${yamlString(title)}`,
      `source: ${yamlString(page.url)}`,
      `clippedAt: ${yamlString(new Date().toISOString())}`,
      '---',
      '',
      `# ${title}`,
      '',
      article.markdown,
      ''
    ].join('\n')
    assertActive()
    const written = target.previous
      ? await api.realm.writeTextDocumentGuarded(target.relPath, content, target.previous.revisionToken)
      : await api.realm.createTextDocumentGuarded(target.relPath, content)
    // A guarded realm refusal ('stale'/'conflict') wrote nothing; only 'error' leaves the effect unverified.
    const guardedFailure = (reason: string, message: string): Error => reason === 'error'
      ? Object.assign(new Error(message), { code: 'EFFECT_UNVERIFIED', outcome: 'unknown', retryable: false })
      : refused('REVISION_CONFLICT', message)
    if (!written.ok) throw guardedFailure(written.reason, uiText('surfing.error.saveClip'))
    let receipt = 'revisionToken' in written ? written.revisionToken : null
    let state: 'applied' | 'reverted' | 'pending' = 'applied'
    const replay = (direction: 'undo' | 'redo'): Promise<void> => accept(async () => {
      const expected = direction === 'undo' ? 'applied' : 'reverted'
      const key = direction === 'undo' ? 'surfing.error.restorePrevious' : 'surfing.error.restoreClip'
      if (state !== expected || ((direction === 'undo' || target.previous) && !receipt)) throw refused('ACTION_UNAVAILABLE', uiText(key))
      state = 'pending'
      if (target.previous) {
        const token = receipt!
        receipt = null
        const result = await api.realm.writeTextDocumentGuarded(target.relPath, direction === 'undo' ? target.previous.content : content, token)
        if (!result.ok) throw guardedFailure(result.reason, uiText(key))
        receipt = result.revisionToken
      } else if (direction === 'undo') {
        const token = receipt!
        receipt = null
        const removed = await api.realm.trashTextDocumentGuarded(target.relPath, token)
        if (!removed.ok) throw guardedFailure(removed.reason, uiText('surfing.error.deleteClip'))
        if (removed.editorConflict || !removed.recoverySaved) throw new Error(uiText(removed.recoverySaved ? 'surfing.error.deletedWithDraft' : 'surfing.error.deletedRecoveryFailed'), { cause: removed })
      } else {
        const created = await api.realm.createTextDocumentGuarded(target.relPath, content)
        if (!created.ok) throw guardedFailure(created.reason, uiText(key))
        receipt = created.revisionToken
      }
      state = direction === 'undo' ? 'reverted' : 'applied'
    }, 'surfing.error.realmChanged')
    return {
      value: { relPath: target.relPath, url: page.url, title },
      revert: { label: `Clip ${title}`, run: () => replay('undo'), reapply: () => replay('redo') }
    }
  }, 'surfing.error.saveClip'),
  text: (value) => 'cancelled' in value ? 'Clipping cancelled.' : `Clipped page to ${value.relPath}.`
})

export const clipPreview = ({ instanceId, collision = 'keep-both' }: Partial<ClipInput>) => ({ action: 'clip-web-page', instanceId, targetFolder: 'Clippings', collision })

function parseFetchInput(input: WebFetchInput): WebFetchInput {
  const url = input.url.trim()
  if (!url) throw new Error(uiText('surfing.error.required', { value: 'url' }))
  return { ...input, url }
}

const fetch = command({
  parse: parseFetchInput,
  run: ({ fetcher }, input, { cancellation }) => fetcher.fetch(input, cancellation),
  text: formatFetchResult
})

const fetchRendered = command({
  parse: parseFetchInput,
  revision: ({ store }) => store.assistantProfile().id,
  run: async ({ fetcher }, input, { cancellation }) => ({ value: await fetcher.fetchRendered(input, cancellation), revert: null })
})

export const openCommand = open.run
export const openRevision = open.revision
export const openText = open.text
export const listCommand = list.run
export const listText = list.text
export const switchCommand = reveal.run
export const switchText = reveal.text
export const closeCommand = close.run
export const closeText = close.text
export const tabRevision = close.revision
export const clipCommand = clip.run
export const clipRevision = clip.revision
export const clipText = clip.text
export const fetchCommand = fetch.run
export const fetchText = fetch.text
export const fetchRenderedCommand = fetchRendered.run
export const fetchRenderedRevision = fetchRendered.revision
