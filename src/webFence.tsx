/**
 * Websites in notes: a ```surfing fence whose body is a web address, and every ![[https://…]] embed (the host hands
 * those to this renderer through `urlEmbeds`). A plain website, never a site-specific player or provider.
 *
 *   ```surfing
 *   https://example.com
 *   height: 480
 *   ```
 */
import { parseFenceParams, fenceInt } from '@valley/plugin-sdk/fenceParams'
import type { PluginCodeBlockViewProps, ValleyPluginApi } from '@valley/plugin-sdk'
import { React, api } from './runtime'
import { useWeb } from './hooks'
import { partitionFor } from './profiles'
import { uiText } from './localization'
import { ShortcutGuest, isWebUrl, readShortcutUrl } from './UrlFileView'

export const WEB_FENCE_LANGUAGE = 'surfing'
export const DEFAULT_FENCE_HEIGHT = 420
const MIN_FENCE_HEIGHT = 120
const MAX_FENCE_HEIGHT = 2000

const WEB_FENCE_EXAMPLES = [
  { id: 'website', label: 'Website', code: 'https://example.com' },
  { id: 'height', label: 'Website with height', code: 'https://en.wikipedia.org/wiki/Zurich\nheight: 520' }
]

/** The address and height a fence body (or a `![[https://…]]` target) names; the address is the first web URL in it. */
export function readWebFence(code: string): { url: string; height: number } {
  const params = parseFenceParams(code)
  const candidates = [params.values.url, params.bare, ...code.split(/\r?\n/)].map(value => value?.trim() ?? '')
  const height = fenceInt(params, 'height', MAX_FENCE_HEIGHT)
  return { url: candidates.find(isWebUrl) ?? '', height: Math.max(MIN_FENCE_HEIGHT, height ?? DEFAULT_FENCE_HEIGHT) }
}

function ReloadIcon(): React.ReactElement {
  return <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="23 4 23 10 17 10" /><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" /></svg>
}

/** A website inside a note: the address bar with "Open in tab" and reload, then the page once it scrolls into view. Without `height` it fills its container. */
function WebFrame({ url, height }: { url: string; height?: number }): React.ReactElement {
  const { store, snap } = useWeb()
  const host = React.useRef<HTMLDivElement>(null)
  const guest = React.useRef<string | undefined>(undefined)
  const [visible, setVisible] = React.useState(false)
  const [ready, setReady] = React.useState(false)
  const [error, setError] = React.useState('')
  const [generation, setGeneration] = React.useState(0)
  const profile = snap.profiles.find(entry => entry.id === snap.activeProfileId) ?? { id: snap.activeProfileId }
  const [partition] = React.useState(() => partitionFor(profile))
  React.useEffect(() => {
    const element = host.current
    if (!element || visible || !url) return
    if (typeof IntersectionObserver !== 'function') { setVisible(true); return }
    const observer = new IntersectionObserver(records => { if (records.some(record => record.isIntersecting)) { observer.disconnect(); setVisible(true) } }, { rootMargin: '200px' })
    observer.observe(element)
    return () => observer.disconnect()
  }, [visible, url])
  React.useEffect(() => {
    if (!visible || !url) return
    let active = true
    void api.backend.call('filter.prepare', { partition }).then(() => { if (active) setReady(true) })
      .catch(() => { if (active) setError(uiText('surfing.shortcut.browserError')) })
    return () => { active = false }
  }, [visible, url, partition])
  const open = (): void => {
    if (!store) return
    const instanceId = store.openTab(url)
    api.workspace.openMainTab({ instanceId, title: store.openingTitle(instanceId, url), newTab: true })
  }
  const reload = (): void => {
    const guestId = guest.current
    if (!guestId) { setGeneration(value => value + 1); return }
    void api.drivers.browser.reload(guestId).then(result => { if (!result.ok) setGeneration(value => value + 1) }, () => setGeneration(value => value + 1))
  }
  return <div className="web-fence" style={height ? { height } : undefined} data-fill={height ? undefined : 'true'}>
    <div className="web-fence-bar">
      <span className="web-fence-url" title={url}>{url || uiText('surfing.fence.invalid')}</span>
      {url && <button type="button" className="web-link-btn" onClick={open} title={uiText('surfing.fence.open')} aria-label={uiText('surfing.fence.open')}>{uiText('surfing.fence.open')}</button>}
      {url && <button type="button" className="web-icon-btn web-fence-reload" onClick={reload} disabled={!visible || !ready} title={uiText('surfing.fence.reload')} aria-label={uiText('surfing.fence.reload')}><ReloadIcon /></button>}
    </div>
    <div ref={host} className="web-host" data-plugin-widget-layout="fill">
      {!url ? <div className="web-shortcut-message" role="status">{uiText('surfing.fence.invalid')}</div>
        : error ? <div className="web-shortcut-message" role="alert">{error}</div>
        : visible && ready ? <ShortcutGuest key={generation} src={url} partition={partition} onEvent={event => { if (event.guestId) guest.current = event.guestId }} />
        : <api.ui.ContentLoader label={uiText('surfing.embed.loading')} />}
    </div>
  </div>
}

/** A `![[file.url]]` embed: the same website frame as a fence, with the address the shortcut file holds. */
export function EmbeddedShortcut({ relPath }: { relPath: string }): React.ReactElement {
  const [url, setUrl] = React.useState<string | null>(null)
  React.useEffect(() => {
    let active = true
    const load = (): void => {
      void api.realm.readFileBaseline(relPath).then(file => { if (active) setUrl(file ? readShortcutUrl(file.content) : '') }, () => { if (active) setUrl('') })
    }
    load()
    const off = api.realm.onChanged(info => { if (info.full || info.changes.some(change => change.relPath === relPath)) load() })
    return () => { active = false; off() }
  }, [relPath])
  if (url === null) return <api.ui.ContentLoader label={uiText('surfing.embed.loading')} />
  return <WebFrame key={url} url={isWebUrl(url) ? url : ''} />
}

/** The declared `surfing` block: what Valley draws, and wakes Surfing for, until the renderer below is registered. */
export function WebsiteBlockView({ code }: PluginCodeBlockViewProps): React.ReactElement {
  const { url, height } = readWebFence(code)
  return <WebFrame key={url} url={url} height={height} />
}

/** The same block registered by code, because only a registration takes `![[https://…]]` embeds. */
export function registerWebFence(pluginApi: ValleyPluginApi): () => void {
  return pluginApi.markdown.registerCodeBlockRenderer(WEB_FENCE_LANGUAGE, (code, el) => {
    const { url, height } = readWebFence(code)
    return pluginApi.ui.renderReact(el, <WebFrame key={url} url={url} height={height} />)
  }, { examples: WEB_FENCE_EXAMPLES, urlEmbeds: true })
}
