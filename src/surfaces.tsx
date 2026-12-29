/** What Valley knows of Surfing's surfaces: their titles, places, header, saved states and published values. */
import { PLUGIN_SURFACE_V1, placeGone, type MetadataPanelSegmentContext, type PluginHeader, type PluginInspectionSubject, type PluginPlace, type PluginProperty, type PluginSegmentViewProps, type PluginSurfaceProvider, type ValleyPluginApi } from '@valley/plugin-sdk'
import { api, React } from './runtime'
import { isWebAddress, type WebPageMetadata, type WebStore, type WebTabState } from './store'
import { formatHistoryTimestamp, hostOf, isIncognito, normalProfiles, type WebProfile } from './profiles'
import { EyeglassesIcon, GlobeIcon, HEADER_ICONS, profileHeaderIcon, StarIcon } from './icons'
import { faviconFor, faviconUrl, subscribeFavicons } from './favicons'
import { subscribeSurfingIcons } from './profileIcons'
import { uiText } from './localization'
import { useWeb } from './hooks'
import { openPrivateTab, profileMenuItems } from './Panel'
import { publisher } from './published'
import { profileFor, safeUrl } from './profileCommands'
import { DETAIL_TEXT, footerItems, readSurfingFileBookmark, subscribeSurfingFileBookmarks, updateSurfingFileBookmark, type SurfingFileBookmarkState } from './workspaceDetails'

const PLUGIN_ID = 'valley-app.surfing'
const SINGLE_TAB = '__single'
/** Valley gives a page two seconds to show a place. */
const PLACE_WAIT_MS = 1_500

const tabSubject = (instanceId: string | undefined): PluginInspectionSubject => ({ pluginId: PLUGIN_ID, surface: 'main_workspace', ...(instanceId ? { instanceId } : {}), view: {} })
const subjectOf = ({ subject, tab }: MetadataPanelSegmentContext): PluginInspectionSubject => subject ?? tabSubject(tab?.instanceId)

function websiteTarget(store: WebStore, subject: PluginInspectionSubject) {
  const directId = subject.instanceId ?? SINGLE_TAB
  const direct = store.getTab(directId)
  if (direct) return { id: directId, tab: direct }
  const url = subject.item?.state.url
  const profileId = subject.item?.state.profileId ?? subject.view.profileId
  if (typeof url !== 'string' && typeof profileId !== 'string') return null
  const match = Object.entries(store.getSnapshot().tabs).find(([, tab]) =>
    (typeof url !== 'string' || tab.url === url) && (typeof profileId !== 'string' || tab.profileId === profileId)
  )
  return match ? { id: match[0], tab: match[1] } : null
}

function inspectProfile(store: WebStore, subject: PluginInspectionSubject): PluginProperty[] {
  const profileId = subject.item?.state.profileId ?? subject.view.profileId ?? websiteTarget(store, subject)?.tab.profileId ?? store.getSnapshot().activeProfileId
  const profile = profileFor(store, String(profileId))
  return [
    { id: 'profileId', label: uiText('surfing.surface.profile'), value: profile.id, readOnly: true },
    { id: 'private', label: uiText('surfing.surface.private'), value: profile.private === true, readOnly: true },
    { id: 'assistant', label: uiText('surfing.surface.assistant'), value: profile.assistant, readOnly: true }
  ]
}

function inspectWebsite(store: WebStore, subject: PluginInspectionSubject): PluginProperty[] {
  const tab = websiteTarget(store, subject)?.tab
  if (!tab) throw new Error(uiText('surfing.error.closedTab'))
  const metadata = tab.metadata ?? {}
  const security = uiText(`details.connection.${tab.connection?.status ?? 'unavailable'}`)
  const optional = (id: string, key: string, value: string | undefined): PluginProperty[] => value ? [{ id, label: uiText(`surfing.surface.${key}`), value, readOnly: true }] : []
  return [
    { id: 'icon', label: uiText('surfing.surface.icon'), value: faviconUrl(tab.url, metadata) ?? '', readOnly: true },
    { id: 'title', label: uiText('surfing.surface.title'), value: tab.title, readOnly: true },
    ...optional('description', 'description', metadata.description),
    ...optional('siteName', 'siteName', metadata.siteName),
    { id: 'url', label: uiText('surfing.surface.url'), value: tab.url, readOnly: true },
    ...optional('canonical', 'canonical', metadata.canonical !== tab.url ? metadata.canonical : undefined),
    { id: 'security', label: uiText('surfing.surface.security'), value: security, readOnly: true },
    ...optional('type', 'type', metadata.type),
    ...optional('section', 'section', metadata.section),
    ...optional('keywords', 'keywords', metadata.keywords),
    ...optional('author', 'author', metadata.author),
    ...optional('publisher', 'publisher', metadata.publisher),
    ...optional('published', 'published', formatMetaDate(metadata.published)),
    ...optional('modified', 'modified', formatMetaDate(metadata.modified)),
    ...optional('language', 'language', metadata.language),
    ...optional('iconUrl', 'websiteIcon', metadata.icon),
    ...optional('image', 'image', metadata.image)
  ]
}

function formatMetaDate(value: string | undefined): string | undefined {
  if (!value) return undefined
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  const { dateFormat, timeFormat } = api.getState()
  const formatted = formatHistoryTimestamp(date.getTime(), dateFormat, timeFormat)
  return /T\d/.test(value) ? formatted : formatted.split(' · ')[0]
}

/** The site icon as Surfing already rasterized it for the tab, or a globe tile while none can be shown. */
function WebsiteIcon({ url, metadata }: { url: string; metadata?: WebPageMetadata }): React.ReactElement {
  const icon = React.useSyncExternalStore(subscribeFavicons, () => faviconFor(api, url, metadata))
  const [failed, setFailed] = React.useState<string>()
  React.useEffect(() => setFailed(undefined), [icon])
  if (!icon || failed === icon) return <span className="web-metadata-icon web-metadata-icon--placeholder" role="img" aria-label={uiText('surfing.surface.noIcon')}><GlobeIcon /></span>
  return <span className="web-metadata-icon"><img src={icon} alt="" onError={() => setFailed(icon)} /></span>
}

function Properties({ store, subject, kind }: { store: WebStore; subject: PluginInspectionSubject; kind: 'profile' | 'website' }): React.ReactElement {
  const snapshot = React.useSyncExternalStore(store.subscribe, store.getSnapshot)
  const [fields, setFields] = React.useState<PluginProperty[]>([])
  const [error, setError] = React.useState('')
  React.useEffect(() => {
    try { setFields(kind === 'profile' ? inspectProfile(store, subject) : inspectWebsite(store, subject)); setError('') } catch { setFields([]); setError(uiText('surfing.surface.missing')) }
  }, [snapshot, store, subject, kind])
  const readOnlyValue = (field: PluginProperty): React.ReactNode => {
    const value = String(field.value ?? '')
    if (kind === 'website' && field.id === 'icon') {
      const tab = websiteTarget(store, subject)?.tab
      return tab ? <WebsiteIcon url={tab.url} metadata={tab.metadata} /> : null
    }
    if (typeof field.value === 'boolean') return api.ui.t(field.value ? 'common.yes' : 'common.no')
    return value
  }
  return <div className="right-panel-body props-info">{error && <p role="alert">{error}</p>}<dl className="props-info-table">{fields.map((field) => <div className="props-info-row" key={field.id}>
    <dt className="props-info-key">{field.label}</dt><dd className="props-info-value">
    {readOnlyValue(field)}
    </dd>
  </div>)}</dl></div>
}

function Segment({ context, kind }: { context: MetadataPanelSegmentContext; kind: 'profile' | 'website' }): React.ReactElement | null {
  const { store } = useWeb()
  const subject = React.useMemo(() => subjectOf(context), [context.subject, context.tab?.instanceId])
  return store ? <Properties store={store} subject={subject} kind={kind} /> : null
}

export const WebsitePropertiesView = ({ subject }: PluginSegmentViewProps): React.ReactElement => <Segment context={subject} kind="website" />
export const ProfilePropertiesView = ({ subject }: PluginSegmentViewProps): React.ReactElement => <Segment context={subject} kind="profile" />

const isFilePath = (value: unknown): value is string => typeof value === 'string' && /\.(?:url|mht(?:ml)?|har)$/i.test(value)

/** A website tab's one step of Back and Forward; the pages inside it are the website's own history. Nothing of a private page is kept. */
function tabPlace(tab: WebTabState, profile: WebProfile): PluginPlace {
  if (profile.private) return { key: 'website', state: { profileId: profile.id }, title: uiText('surfing.private.tabTitle'), saved: false }
  return { key: 'website', state: { profileId: profile.id, ...(tab.url ? { url: tab.url } : {}) }, title: tab.title || hostOf(tab.url) || uiText('auto.6f23a36f0aa1') }
}

function tabHeader(owner: ValleyPluginApi, tab: WebTabState, profile: WebProfile): PluginHeader {
  return {
    address: { value: tab.refusedAddress ?? tab.url, placeholder: uiText('auto.ca86a7f049b6') },
    actions: [
      { id: 'reload', label: uiText('auto.cce7155371fc'), icon: HEADER_ICONS.reload },
      { id: 'profile', label: uiText('surfing.profile.current', { p0: profile.name }), icon: isIncognito(profile) ? HEADER_ICONS.incognito : profileHeaderIcon(profile.icon, owner), menu: true }
    ]
  }
}

export function registerSurfingSurfaces(owner: ValleyPluginApi, store: WebStore, ready: Promise<void>): () => void {
  const showProfile = (id: string): WebProfile => profileFor(store, id)
  const main: PluginSurfaceProvider = {
    id: 'surfing.main_workspace', surface: 'main_workspace',
    subscribe: (listener) => { const offs = [store.subscribe(listener), subscribeSurfingFileBookmarks(owner, listener), subscribeFavicons(listener), subscribeSurfingIcons(listener, owner)]; return () => { offs.forEach((off) => off()) } },
    getSnapshot: (instanceId) => {
      if (isFilePath(instanceId)) {
        const state = readSurfingFileBookmark(owner, instanceId)
        const title = instanceId.split('/').pop()!
        return { title, view: { ...state, selected: null }, filePath: instanceId, ...(state.selected ? { item: { id: state.selected, title, state: { ...state } } } : {}) }
      }
      const id = instanceId ?? SINGLE_TAB, tab = store.getTab(id)
      const profile = showProfile(tab?.profileId ?? store.getSnapshot().activeProfileId)
      const view = { profileId: profile.id }
      if (!tab) return { title: profile.name, view, actions: [] }
      const page = { url: tab.url, title: tab.title }
      const favorite = store.isFavorite(profile.id, tab.url)
      const favicon = tab.url && !profile.private ? faviconFor(owner, tab.url, tab.metadata) : undefined
      return {
        title: profile.private ? profile.name : tab.title || tab.url || profile.name, view,
        ...(favicon ? { visual: { kind: 'icon' as const, src: favicon } } : {}),
        ...(tab.url && !profile.private ? { item: { id: JSON.stringify([profile.id, tab.url]), title: tab.title || tab.url, state: { ...view, ...page } } } : {}),
        actions: [...(tab.url ? [{
          id: 'favorite',
          label: uiText(favorite ? 'auto.a0831985eb91' : 'auto.5dfbd9ba8ed9'),
          icon: <StarIcon filled={favorite} />,
          onSelect: async () => {
            await store.ensureProfileLoaded(profile.id)
            await store.toggleFavorite(profile.id, { ...page, ts: Date.now() })
          }
        }] : []), ...(tab.url && !isIncognito(profile) ? [{
          id: 'reading-list',
          label: uiText('surfing.readingList.add'),
          icon: <EyeglassesIcon />,
          onSelect: async () => {
            await store.ensureProfileLoaded(profile.id)
            await store.addToReadingList(profile.id, { ...page, ts: Date.now() })
          }
        }] : [])],
        place: tabPlace(tab, profile),
        header: tabHeader(owner, tab, profile),
        navigation: { canGoBack: store.canGoBack(id), canGoForward: store.canGoForward(id), goBack: () => store.goBack(id), goForward: () => store.goForward(id) }
      }
    },
    showPlace: async (state, instanceId) => {
      let timer: ReturnType<typeof setTimeout> | undefined
      const late = new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error(uiText('surfing.error.loading'))), PLACE_WAIT_MS) })
      try { await Promise.race([ready, late]) } finally { clearTimeout(timer) }
      const id = instanceId ?? SINGLE_TAB, url = state.url ?? ''
      const profile = store.getSnapshot().profiles.find((entry) => entry.id === state.profileId)
      if (!profile || profile.private || typeof url !== 'string' || url && !isWebAddress(url)) throw placeGone()
      const shown = store.getTab(id)
      store.restoreTab(id, shown?.profileId === profile.id && shown.url === url ? shown : { url, title: '', profileId: profile.id }, true)
    },
    restore: async (state, instanceId, options) => {
      await ready
      if (isFilePath(state.path)) {
        if (!await owner.realm.fileInfo(state.path)) throw new Error(uiText('surfing.shortcut.readError'))
        updateSurfingFileBookmark(owner, state.path, state as unknown as SurfingFileBookmarkState)
        // Valley opens the file itself, or only puts the view's state back without showing the file.
        if (!options?.background && instanceId !== state.path) await owner.workspace.openFile(state.path)
        return
      }
      // A website link that woke Surfing (route `website`) names no profile.
      const profile = showProfile(state.profileId === undefined ? store.getSnapshot().activeProfileId : String(state.profileId))
      const { url, title } = state.profileId !== undefined && profile.private ? {} : state
      store.restoreTab(instanceId ?? SINGLE_TAB, { url: url === undefined ? '' : safeUrl(String(url)), title: typeof title === 'string' ? title : '', profileId: profile.id }, options?.background)
    },
    onHeader: (event, instanceId) => {
      const id = instanceId ?? SINGLE_TAB, tab = store.getTab(id)
      if (!tab) return
      if (event.part === 'address' && event.value?.trim()) store.navigate(id, event.value)
      if (event.part !== 'action') return
      if (event.id === 'reload') store.reload(id)
      if (event.id !== 'profile') return
      const { profiles } = store.getSnapshot(), shown = profiles.find((profile) => profile.id === tab.profileId)
      void owner.ui.openMenu(profileMenuItems({
        profiles: normalProfiles(profiles),
        shown,
        isPrivate: isIncognito(shown),
        onSelect: (profileId) => {
          const current = store.getTab(id)
          if (current && current.profileId !== profileId) store.restoreTab(id, { url: current.url, title: current.title, profileId })
        },
        onPrivate: openPrivateTab
      }), event.anchor ?? { x: 0, y: 0 })
    }
  }
  const panel: PluginSurfaceProvider = {
    id: 'surfing.left_sidebar', surface: 'left_sidebar', subscribe: store.subscribe,
    getSnapshot: () => {
      const { id, name } = showProfile(store.getSnapshot().activeProfileId)
      return { title: name, view: { profileId: id }, item: { id, title: name, state: { profileId: id } } }
    },
    restore: async (state) => { await ready; store.setActiveProfile(showProfile(String(state.profileId)).id) }
  }
  const offs = [main, panel].map((provider) => owner.interop.extensions.provide(PLUGIN_SURFACE_V1, provider))
  return () => { offs.forEach((off) => off()) }
}

const facts = (read: () => PluginProperty[]) => {
  try { return read().map(({ id, label, value }) => ({ id, label, value: typeof value === 'string' ? value.slice(0, DETAIL_TEXT) : value, readOnly: true })) } catch { return [] }
}

/** What a bookmark, the status bar and Properties read of a website tab. Nothing of a private page's address is in it. */
export function usePublishedPage(surfaceId: string, instanceId: string | undefined): void {
  const { store } = useWeb()
  React.useEffect(() => {
    if (!store) return
    const set = publisher(api, surfaceId), subject = tabSubject(instanceId)
    const publish = (): void => {
      const tab = store.getTab(instanceId ?? SINGLE_TAB)
      const profile = store.getSnapshot().profiles.find((entry) => entry.id === tab?.profileId)
      if (!tab || !profile) return
      set('page', profile.private || !tab.url ? { title: profile.name, profileId: profile.id }
        : { title: tab.title || tab.url, itemId: JSON.stringify([profile.id, tab.url]), profileId: profile.id, url: tab.url })
      set('footer', { items: footerItems(store, tab) })
      set('website', profile.private ? [] : facts(() => inspectWebsite(store, subject)))
      set('profile', facts(() => inspectProfile(store, subject)))
    }
    publish()
    const offs = [store.subscribe(publish), api.ui.onLanguageChanged(publish)]
    return () => { offs.forEach((off) => off()) }
  }, [store, surfaceId, instanceId])
}

export function usePublishedPanel(surfaceId: string): void {
  const { store } = useWeb()
  React.useEffect(() => {
    if (!store) return
    const set = publisher(api, surfaceId)
    const publish = (): void => {
      const { profiles, activeProfileId } = store.getSnapshot(), profile = profiles.find((entry) => entry.id === activeProfileId)
      if (profile) set('panel', { title: profile.name, itemId: profile.id, profileId: profile.id })
    }
    publish()
    return store.subscribe(publish)
  }, [store, surfaceId])
}

/** The state a bookmark of a file view keeps. */
export function usePublishedFile(surfaceId: string, relPath: string, embedded: boolean): void {
  React.useEffect(() => {
    if (embedded) return
    const owner = api, set = publisher(owner, surfaceId)
    const publish = (): void => {
      const state = readSurfingFileBookmark(owner, relPath)
      set('file', { ...(state.selected ? { itemId: state.selected } : {}), ...state })
    }
    publish()
    return subscribeSurfingFileBookmarks(owner, publish)
  }, [surfaceId, relPath, embedded])
}
