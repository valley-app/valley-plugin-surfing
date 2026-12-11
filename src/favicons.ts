import { isUiVisualImage, type ValleyPluginApi } from '@valley/plugin-sdk'
import type { WebPageMetadata } from './store'

const SIZE = 32
const LIMIT = 200
const icons = new Map<string, string | null>()
const pending = new Set<string>()
/** Icon URLs fetched once already: an icon evicted from `icons` falls back to its origin's instead of being fetched again. */
const settled = new Set<string>()
const byOrigin = new Map<string, string>()
const listeners = new Set<() => void>()

export function faviconUrl(pageUrl: string, metadata: WebPageMetadata | undefined): string | undefined {
  let page: URL
  try { page = new URL(pageUrl) } catch { return undefined }
  if (page.protocol !== 'https:' && page.protocol !== 'http:') return undefined
  if (metadata?.icon) {
    try {
      const icon = new URL(metadata.icon)
      if (icon.protocol === 'https:' || icon.protocol === 'http:') return icon.href
    } catch { /* Fall back to the site's default icon. */ }
  }
  return metadata ? `${page.origin}/favicon.ico` : undefined
}

function rasterize(source: string): Promise<string | null> {
  return new Promise((resolve) => {
    const image = new Image()
    image.onload = () => {
      try {
        const canvas = document.createElement('canvas')
        canvas.width = SIZE
        canvas.height = SIZE
        const context = canvas.getContext('2d')
        if (!context || !image.naturalWidth || !image.naturalHeight) { resolve(null); return }
        const scale = Math.min(SIZE / image.naturalWidth, SIZE / image.naturalHeight)
        const width = image.naturalWidth * scale, height = image.naturalHeight * scale
        context.drawImage(image, (SIZE - width) / 2, (SIZE - height) / 2, width, height)
        const png = canvas.toDataURL('image/png')
        resolve(isUiVisualImage(png) ? png : null)
      } catch { resolve(null) }
    }
    image.onerror = () => resolve(null)
    image.src = source
  })
}

function remember(url: string, value: string | null): void {
  icons.delete(url)
  icons.set(url, value)
  while (icons.size > LIMIT) icons.delete(icons.keys().next().value!)
}

async function load(api: ValleyPluginApi, url: string, origin: string): Promise<void> {
  pending.add(url)
  let icon: string | null = null
  for (const candidate of url === `${origin}/favicon.ico` ? [url] : [url, `${origin}/favicon.ico`]) {
    try {
      const result = await api.backend.call<{ contentType: string; bodyBase64: string } | null>('favicon.fetch', { url: candidate })
      if (result?.bodyBase64) {
        const type = result.contentType.startsWith('image/') ? result.contentType : /\.svg(?:$|[?#])/i.test(candidate) ? 'image/svg+xml' : 'image/x-icon'
        icon = await rasterize(`data:${type};base64,${result.bodyBase64}`)
      }
    } catch { icon = null }
    if (icon) break
  }
  pending.delete(url)
  settled.add(url)
  remember(url, icon)
  if (icon) byOrigin.set(origin, icon)
  for (const listener of [...listeners]) listener()
}

export function faviconFor(api: ValleyPluginApi, pageUrl: string, metadata: WebPageMetadata | undefined): string | undefined {
  let origin: string
  try { origin = new URL(pageUrl).origin } catch { return undefined }
  const url = faviconUrl(pageUrl, metadata)
  if (!url) return byOrigin.get(origin)
  if (icons.has(url)) return icons.get(url) ?? byOrigin.get(origin)
  if (!pending.has(url) && !settled.has(url)) void load(api, url, origin)
  return byOrigin.get(origin)
}

export function subscribeFavicons(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
