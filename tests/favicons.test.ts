import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMockValleyApi } from '@valley/plugin-testkit'
import { faviconFor, faviconUrl, subscribeFavicons } from '../src/favicons'

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='

describe('website favicons', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

  it('picks the page icon, falls back to /favicon.ico once metadata is known, and skips non-web pages', () => {
    expect(faviconUrl('https://forest.example/moss', { icon: 'https://cdn.forest.example/i.svg' })).toBe('https://cdn.forest.example/i.svg')
    expect(faviconUrl('https://forest.example/moss', {})).toBe('https://forest.example/favicon.ico')
    expect(faviconUrl('https://forest.example/moss', { icon: 'javascript:alert(1)' })).toBe('https://forest.example/favicon.ico')
    expect(faviconUrl('https://forest.example/moss', undefined)).toBeUndefined()
    expect(faviconUrl('file:///tmp/a.html', {})).toBeUndefined()
  })

  it('fetches through the backend, redraws as a small PNG, caches it per icon and notifies the tab', async () => {
    class LoadedImage { onload?: () => void; onerror?: () => void; naturalWidth = 64; naturalHeight = 32; set src(_value: string) { queueMicrotask(() => this.onload?.()) } }
    vi.stubGlobal('Image', LoadedImage)
    const drawImage = vi.fn()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D)
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(PNG)
    const { api } = createMockValleyApi({ manifest: { id: 'surfing' } })
    vi.mocked(api.backend.call).mockImplementation((async (method: string) => method === 'favicon.fetch' ? { contentType: 'image/x-icon', bodyBase64: 'AAABAA==' } : null) as never)
    const changed = new Promise<void>((resolve) => { const off = subscribeFavicons(() => { off(); resolve() }) })
    expect(faviconFor(api, 'https://meadow.example/a', { icon: 'https://meadow.example/icon.ico' })).toBeUndefined()
    await changed
    expect(api.backend.call).toHaveBeenCalledWith('favicon.fetch', { url: 'https://meadow.example/icon.ico' })
    expect(drawImage).toHaveBeenCalledWith(expect.any(LoadedImage), 0, 8, 32, 16)
    expect(faviconFor(api, 'https://meadow.example/a', { icon: 'https://meadow.example/icon.ico' })).toBe(PNG)
    expect(faviconFor(api, 'https://meadow.example/b', undefined)).toBe(PNG)
    expect(api.backend.call).toHaveBeenCalledTimes(1)
  })

  it('tries /favicon.ico when the declared icon fails and keeps the manifest icon when both fail', async () => {
    const { api } = createMockValleyApi({ manifest: { id: 'surfing' } })
    vi.mocked(api.backend.call).mockResolvedValue(null as never)
    const changed = new Promise<void>((resolve) => { const off = subscribeFavicons(() => { off(); resolve() }) })
    expect(faviconFor(api, 'https://glade.example/', { icon: 'https://glade.example/missing.png' })).toBeUndefined()
    await changed
    expect(vi.mocked(api.backend.call).mock.calls.map(([, input]) => input)).toEqual([{ url: 'https://glade.example/missing.png' }, { url: 'https://glade.example/favicon.ico' }])
    expect(faviconFor(api, 'https://glade.example/', { icon: 'https://glade.example/missing.png' })).toBeUndefined()
  })

  it('fetches each icon once even when more sites are shown than the cache holds', async () => {
    const { api } = createMockValleyApi({ manifest: { id: 'surfing' } })
    vi.mocked(api.backend.call).mockResolvedValue(null as never)
    const pages = Array.from({ length: 250 }, (_, i) => `https://site${i}.thicket.example/`)
    let settled = 0
    const all = new Promise<void>((resolve) => { const off = subscribeFavicons(() => { if (++settled === pages.length) { off(); resolve() } }) })
    for (const page of pages) faviconFor(api, page, {})
    await all
    for (let pass = 0; pass < 3; pass++) for (const page of pages) expect(faviconFor(api, page, {})).toBeUndefined()
    expect(api.backend.call).toHaveBeenCalledTimes(pages.length)
  })
})
