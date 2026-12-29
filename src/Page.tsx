import { React, api } from './runtime'
import type { FC } from 'react'
import { useWeb } from './hooks'
import { homeUrl } from './store'
import { clearWebContext, publishWebContext } from './webContext'
import { uiText } from './localization'

/** A website tab: the page itself. Its address, Reload and profile switch stand in the header Valley draws (`surfaces.tsx`). */
export const Page: FC<{ instanceId?: string }> = ({ instanceId }) => {
  const id = instanceId ?? '__single'
  const { store, snap } = useWeb()
  const BrowserGuest = store?.api.ui.BrowserGuest ?? api.ui.BrowserGuest
  const tab = snap.tabs[id]
  const url = tab?.url ?? ''
  const title = tab?.title ?? ''
  const profileId = tab?.profileId ?? snap.activeProfileId
  const target = store?.guestTarget(id)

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
  // unmount (switched to a file/other tab) — `clearWebContext` is order-safe. A
  // private page is shown to nobody else.
  const isPrivate = store?.isPrivate(profileId) ?? false
  React.useEffect(() => {
    publishWebContext({ instanceId: id, url, title }, isPrivate)
    return () => clearWebContext(id)
  }, [id, url, title, isPrivate])

  return (
    <div className="web-page">
      {tab?.refusedAddress && <div className="web-shortcut-message" role="alert">{uiText('surfing.error.url')}</div>}
      <div className="web-host" data-plugin-widget-layout="fill">{loadError ? <div role="alert">{loadError}</div> : target && readyGuest?.target === target ? <BrowserGuest key={`${id}:${profileId}:${target.partition}`} instanceId={id} src={url || homeUrl(snap.settings)} partition={target.partition} requestFilter="filter.request" audioManaged onReady={readyGuest.onReady} /> : <api.ui.ContentLoader label={uiText('surfing.embed.loading')} />}</div>
    </div>
  )
}
