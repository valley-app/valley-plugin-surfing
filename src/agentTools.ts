/** The seventeen `browser-*` commands an agent works a page with. They reach only the profiles whose Agent switch is on. */
import type { PluginViewCommandContext } from '@valley/plugin-sdk'
import { uiText } from './localization'
import { driverFailure, type SurfingBrowserService } from './commands'
import { isIncognito } from './profiles'
import { command, digest, refused, type Session } from './session'
import type { WebTabState } from './store'

interface BrowserInput {
  instanceId?: string
  url?: string
  profile?: string
  ref?: number
  text?: string
  submit?: boolean
  value?: string
  dx?: number
  dy?: number
  key?: string
}
type Result = Promise<{ ok: boolean; error?: string; data?: unknown }>
type Action = (service: SurfingBrowserService, id: string, input: BrowserInput) => Result

const READS: Record<string, Action> = {
  'browser-list-tabs': (service) => service.list(),
  'browser-list-profiles': (service) => service.profiles(),
  'browser-snapshot': (service, id) => service.snapshot(id),
  'browser-read-page': (service, id) => service.readText(id),
  'browser-screenshot': (service, id) => service.screenshot(id)
}
const WRITES: Record<string, Action> = {
  'browser-open-tab': (service, _id, { url = '', profile }) => service.open(url, profile),
  'browser-switch-tab': (service, id) => service.switch(id),
  'browser-close-tab': (service, id) => service.close(id),
  'browser-navigate': (service, id, { url = '' }) => service.navigate(id, url),
  'browser-back': (service, id) => service.back(id),
  'browser-forward': (service, id) => service.forward(id),
  'browser-reload': (service, id) => service.reload(id),
  'browser-click': (service, id, { ref }) => service.click(id, ref!),
  'browser-type': (service, id, { ref, text = '', submit = false }) => service.type(id, ref!, text, submit),
  'browser-select': (service, id, { ref, value = '' }) => service.select(id, ref!, value),
  'browser-scroll': (service, id, { dx = 0, dy = 600 }) => service.scroll(id, dx, dy),
  'browser-press-key': (service, id, { key = '' }) => service.pressKey(id, key)
}

/** The declared id of the command that runs, without the plugin's name in front. */
const localId = ({ commandId }: PluginViewCommandContext): string => commandId.slice(commandId.lastIndexOf(':') + 1)

/** Refuses a tab the agent cannot reach, and tells it what to use instead. An Incognito tab is not mentioned as one. */
async function reachableTab({ assistant, store }: Session, instanceId: string): Promise<WebTabState> {
  const tab = store.getTab(instanceId)
  if (tab && store.assistantMay(tab.profileId)) return tab
  const profile = tab && store.getSnapshot().profiles.find((entry) => entry.id === tab.profileId)
  if (profile && !isIncognito(profile)) throw refused('ACTION_UNAVAILABLE', uiText('surfing.error.assistantOff', { p0: profile.name }))
  const listed = await assistant.list(), open = listed.data?.tabs.map((entry) => entry.instanceId) ?? []
  throw refused('TARGET_NOT_FOUND', `${uiText('surfing.error.liveTab', { value: instanceId })} ${open.length ? `Open tabs: ${open.join(', ')}. Use browser_list_tabs or browser_open_tab.` : 'No tabs are open. Use browser_open_tab first.'}`)
}

const browser = command({
  run: async (owner, input: BrowserInput, context) => {
    const id = localId(context), writes = Object.hasOwn(WRITES, id), instanceId = input.instanceId?.trim() ?? ''
    if (input.instanceId !== undefined) await reachableTab(owner, instanceId)
    const result = await (writes ? WRITES : READS)[id](owner.assistant, instanceId, input)
    if (!result.ok) throw driverFailure(result, uiText('surfing.error.action'))
    const value = result.data ?? { done: true }
    return writes ? { value, revert: null } : value
  }
})

/** The page an action would reach; its address stays out of what Valley keeps with an approval. */
const target = command({
  run: () => null,
  revision: async (owner, { instanceId = '' }: BrowserInput) => {
    const { url, profileId } = await reachableTab(owner, instanceId.trim())
    return digest(JSON.stringify([instanceId.trim(), profileId, url]))
  }
})

const newTab = command({
  run: () => null,
  revision: ({ store }, { profile }: BrowserInput) => store.assistantProfile(profile).id
})

export const browserCommand = browser.run
export const browserTabRevision = target.revision
export const browserOpenTabRevision = newTab.revision
