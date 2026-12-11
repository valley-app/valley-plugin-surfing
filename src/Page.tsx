import { partitionFor } from './profiles'
import { React, api } from './runtime'
import type { FC, ReactNode } from 'react'
import type { MainWorkspaceViewProps } from '@valley/plugin-sdk'
import { useWeb } from './hooks'
import { clearWebContext, publishWebContext } from './webContext'
import { uiText } from './localization'
import { IncognitoIcon, ProfileMark } from './icons'
import { openPrivateTab, profileMenuItems } from './Panel'
import { switcherProfiles } from './profiles'

/** 16px line icon for the nav buttons — uniform stroke so back/forward/reload align. */
const NavIcon: FC<{ path?: string; children?: ReactNode }> = ({ path, children }) => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {path ? <path d={path} /> : children}
  </svg>
)

export const Page: FC<MainWorkspaceViewProps> = ({ instanceId, navigation }) => {
  const id = instanceId ?? '__single'
  const { store, snap } = useWeb()
  const BrowserGuest = store?.api.ui.BrowserGuest ?? api.ui.BrowserGuest
  const tab = snap.tabs[id]
  const url = tab?.url ?? ''
  const title = tab?.title ?? ''
  const profileId = tab?.profileId ?? snap.activeProfileId
  const target = store?.guestTarget(id)
  const profile = snap.profiles.find((entry) => entry.id === profileId)
  const profileName = profile?.name ?? profileId
  const [draft, setDraft] = React.useState(url)

  React.useEffect(() => {
    setDraft(url)
  }, [url])

  React.useEffect(() => {
    if (!store) return
    navigation.setController({
      canGoBack: store.canGoBack(id),
      canGoForward: store.canGoForward(id),
      goBack: () => { if (store.guestTarget(id) === target) store.goBack(id) },
      goForward: () => { if (store.guestTarget(id) === target) store.goForward(id) }
    })
    return () => navigation.setController(null)
  }, [id, navigation, snap, store, target])

  const [readyGuest, setReadyGuest] = React.useState<ReturnType<NonNullable<typeof store>['bindGuest']> | null>(null)
  const [loadError, setLoadError] = React.useState('')
  React.useEffect(() => {
    let active = true
    if (!store || !target) return
    const binding = store.bindGuest(id, target)
    setLoadError('')
    void binding.prepare().then(() => { if (active) setReadyGuest(binding) }).catch((error) => { if (active) setLoadError(String(error)) })
    return () => { active = false; binding.dispose() }
  }, [id, profileId, store, target])
  React.useEffect(() => store?.mountTab(id), [id, store])

  // Publish this tab as the active website while it's mounted (only the active tab
  // per pane mounts) so the SideNotes panel can attach notes to the page. Clear on
  // unmount (switched to a file/other tab) — `clearWebContext` is order-safe.
  React.useEffect(() => {
    publishWebContext({ instanceId: id, url, title })
    return () => clearWebContext(id)
  }, [id, url, title])

  const profileRef = React.useRef<HTMLButtonElement>(null)
  const openProfiles = (): void => {
    const anchor = profileRef.current
    if (!anchor || !store) return
    void api.ui.openMenu(profileMenuItems({
      profiles: switcherProfiles(snap.profiles),
      shown: profile,
      isPrivate: profile?.private === true,
      onSelect: (next) => { if (next !== profileId) store.restoreTab(id, { url, title, profileId: next }) },
      onPrivate: openPrivateTab
    }), { anchor, align: 'end' })
  }

  const go = (): void => {
    if (draft.trim() && store?.guestTarget(id) === target) store?.navigate(id, draft)
  }

  return (
    <div className="web-page">
      <div className="web-toolbar">
        <div className="web-nav-group">
          <button className="web-nav-btn" title={uiText('auto.cce7155371fc')} aria-label={uiText('auto.cce7155371fc')} onClick={() => { if (store?.guestTarget(id) === target) store?.reload(id) }}>
            <NavIcon>
              <polyline points="23 4 23 10 17 10" />
              <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
            </NavIcon>
          </button>
        </div>
        <input
          className="web-address"
          value={draft}
          placeholder={uiText('auto.ca86a7f049b6')}
          spellCheck={false}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') go()
          }}
        />
        <button
          ref={profileRef}
          className="web-toolbar-profile"
          title={uiText('surfing.profile.current', { p0: profileName })}
          aria-label={uiText('surfing.profile.current', { p0: profileName })}
          aria-haspopup="menu"
          onClick={openProfiles}
        >
          {profile?.private
            ? <IncognitoIcon className="web-profile-mark" />
            : <ProfileMark icon={profile?.icon} name={profileName} className="web-profile-mark web-profile-mark--plain" />}
        </button>
      </div>
      <div className="web-host" data-plugin-widget-layout="fill">{loadError ? <div role="alert">{loadError}</div> : target && readyGuest?.target === target ? <BrowserGuest key={`${id}:${profileId}`} instanceId={id} src={url || snap.settings.homepage || 'https://www.google.com'} partition={partitionFor(profileId)} requestFilter="filter.request" audioManaged onReady={readyGuest.onReady} /> : <api.ui.ContentLoader label={uiText('surfing.embed.loading')} />}</div>
    </div>
  )
}
