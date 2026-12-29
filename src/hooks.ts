import { React, api } from './runtime'
import { getStore, type WebSnapshot, type WebStore } from './store'
import { DEFAULT_PROFILE_ID, DEFAULT_SETTINGS, reconcileProfiles } from './profiles'
import { activeWebContext, onActiveWebContext, type ActiveWebContext } from './webContext'

const EMPTY: WebSnapshot = {
  tabs: {},
  profiles: reconcileProfiles([]),
  activeProfileId: DEFAULT_PROFILE_ID,
  settings: DEFAULT_SETTINGS,
  favorites: [],
  readingList: [],
  favoriteFolders: [],
  readingFolders: [],
  history: [],
  agentActivity: []
}
const noopSubscribe = (): (() => void) => () => {}
const emptySnapshot = (): WebSnapshot => EMPTY

/** Subscribe a view to the plugin session's host-owned runtime store. */
export function useWeb(): { store: WebStore | null; snap: WebSnapshot } {
  const store = getStore()
  const snap = React.useSyncExternalStore(
    store ? store.subscribe : noopSubscribe,
    store ? store.getSnapshot : emptySnapshot
  )
  return { store, snap }
}

/** Subscribe to the currently-focused web page (set by the active `surfing.page`, see `webContext.ts`).
 *  Used by the sidebar to add the current page to the reading list. The value is
 *  replaced only on change, so it's snapshot-stable. */
export function useActiveWebContext(): ActiveWebContext | null {
  return React.useSyncExternalStore(onActiveWebContext, activeWebContext, activeWebContext)
}

const hostDateFormat = (): string => api.getState().dateFormat
const hostTimeFormat = (): '24h' | '12h' => api.getState().timeFormat

/** The host's General-settings date/time format (Preferences), for timestamping
 *  Timeline entries the same way the rest of the app displays dates/times. Other
 *  host state changes do not redraw the caller. */
export function useHostDateFormat(): { dateFormat: string; timeFormat: '24h' | '12h' } {
  const dateFormat = React.useSyncExternalStore(api.subscribe, hostDateFormat, hostDateFormat)
  const timeFormat = React.useSyncExternalStore(api.subscribe, hostTimeFormat, hostTimeFormat)
  return { dateFormat, timeFormat }
}

const language = (): string => api.ui.language()

/** The UI language, so memoized rows redraw their text when it changes. */
export function useLanguage(): string {
  return React.useSyncExternalStore(api.ui.onLanguageChanged, language, language)
}
