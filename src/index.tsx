/**
 * Surfing: website tabs with isolated profiles, web file views, and assistant browsing and URL fetch tools.
 *
 * config.json names the exports of this module: the views (`PanelView` in the left sidebar, `PageView` in the main
 * workspace, `FileView` for `.url`, `.mhtml` and `.har` files, Settings and the two Properties segments) and the
 * handlers of the view commands.
 */
import {
  BROWSER_AUTOMATION_V1,
  type PluginFileViewProps,
  type PluginPageViewProps,
  type PluginPanelViewProps,
  type ValleyPluginApi,
  type ValleyPluginModule,
  type WebNavigator
} from '@valley/plugin-sdk'
import { initRuntime } from './runtime'
import { injectStyles } from './styles'
import { createStore, disposeStore } from './store'
import { createBrowserAutomationService } from './commands'
import { Page } from './Page'
import { UrlFileView } from './UrlFileView'
import { MhtmlFileView, HarFileView } from './ArchiveFileViews'
import { Panel } from './Panel'
import { initLocalization, uiText } from './localization'
import { createWebFetcher } from './webFetch'
import { openSession, runningSession } from './session'
import { registerSurfingSurfaces, usePublishedFile, usePublishedPage, usePublishedPanel } from './surfaces'
import { clearSurfingFileCommands } from './fileCommands'
import { initializeSurfingIcons } from './profileIcons'
import { registerWebFence } from './webFence'

export {
  openCommand, openRevision, openText, listCommand, listText, switchCommand, switchText, closeCommand, closeText, tabRevision,
  clipCommand, clipRevision, clipText, clipPreview, fetchCommand, fetchText, fetchRenderedCommand, fetchRenderedRevision
} from './commands'
export {
  listProfilesCommand, readProfileSettingsCommand, profileSettingsRevision, patchProfileSettingsCommand, createProfileCommand, createProfileRevision,
  deleteProfileCommand, clearHistoryCommand, clearHistoryRevision, clearBrowserDataCommand, readHistoryCommand,
  savePageCommand, savedPageRevision, removePageCommand, listSavedPagesCommand
} from './profileCommands'
export { browserCommand, browserTabRevision, browserOpenTabRevision } from './agentTools'
export { fileViewInspectCommand, fileViewRevision, fileViewControlCommand } from './fileCommands'
export { ProfilePropertiesView, WebsitePropertiesView } from './surfaces'
export { Settings as SettingsView } from './Settings'
export { WebsiteBlockView } from './webFence'

/** `web.navigator` 1.0.0 `open`: another plugin shows a website, also while Surfing slept until now. */
export async function openWebsite({ args: [{ url, title, newTab }] }: { args: Parameters<WebNavigator['open']> }): Promise<void> {
  const { api, store } = await runningSession()
  const instanceId = store.openTab(url)
  api.workspace.openMainTab({ instanceId, title: store.openingTitle(instanceId, title ?? url.trim()), newTab })
}

export function PanelView({ surfaceId }: PluginPanelViewProps) {
  usePublishedPanel(surfaceId)
  return <Panel />
}

export function PageView({ surfaceId, instanceId }: PluginPageViewProps) {
  usePublishedPage(surfaceId, instanceId)
  return <Page instanceId={instanceId} />
}

export function FileView(props: PluginFileViewProps) {
  usePublishedFile(props.surfaceId, props.relPath, props.embedded === true)
  const View = /\.url$/i.test(props.relPath) ? UrlFileView : /\.har$/i.test(props.relPath) ? HarFileView : MhtmlFileView
  return <View {...props} />
}

export function register(api: ValleyPluginApi): () => Promise<void> {
  initLocalization(api)
  initRuntime(api)
  const disposeStyles = injectStyles()
  const disposeIcons = initializeSurfingIcons(api)
  const store = createStore(api)
  let active = true
  store.startOverlay()
  const ready = store.loadConfig()
  const offSurfaces = registerSurfingSurfaces(api, store, ready)
  const assistant = createBrowserAutomationService(api, store)
  const closeSession = openSession({ api, store, ready, assistant, fetcher: createWebFetcher(api, store), browser: createBrowserAutomationService(api, store, false) })
  const offLinkHandler = api.links.register({
    id: 'browse', label: api.ui.t('manifest.name'), version: '1.0.0', categories: ['website'],
    open: ({ value }, options) => {
      const instanceId = store.openTab(value)
      api.workspace.openMainTab({ instanceId, title: store.openingTitle(instanceId, value), ...(options?.newTab ? { newTab: true } : {}) })
      return { status: 'opened' }
    }
  })
  const offBrowserAutomation = api.interop.services.provide(BROWSER_AUTOMATION_V1, assistant)
  let disposal: Promise<void> | undefined
  let offNewTab: (() => void) | null = null
  const syncNewTabHandler = (): void => {
    if (!active) return
    if (store.settings.openWebsiteOnNewTab && !offNewTab) {
      offNewTab = api.workspace.registerNewTabHandler(({ paneId }) => {
        const instanceId = store.openTab('')
        api.workspace.openMainTab({
          instanceId,
          title: uiText('auto.6f23a36f0aa1'),
          newTab: true,
          paneId
        })
      })
    } else if (!store.settings.openWebsiteOnNewTab && offNewTab) {
      offNewTab()
      offNewTab = null
    }
  }
  const offNewTabSetting = store.subscribe(syncNewTabHandler)
  void ready.then(syncNewTabHandler)
  const offWebFence = registerWebFence(api)

  return () => {
    if (disposal) return disposal
    active = false
    offNewTabSetting()
    offWebFence()
    offNewTab?.()
    offLinkHandler()
    offBrowserAutomation()
    offSurfaces()
    clearSurfingFileCommands(api)
    const commandsDrained = closeSession()
    const drained = disposeStore(api, store)
    disposeIcons()
    disposeStyles()
    return disposal = Promise.allSettled([drained, commandsDrained]).then(results => {
      const failed = results.find(result => result.status === 'rejected')
      if (failed?.status === 'rejected') throw failed.reason
    })
  }
}

const plugin: ValleyPluginModule = { register }
export default plugin
