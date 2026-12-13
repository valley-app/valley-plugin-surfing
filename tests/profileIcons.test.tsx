import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import * as React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ComponentType } from 'react'
import type { PluginBackendApi, UiMenuItem } from '@valley/plugin-sdk'
import { createMockValleyApi } from './mock'
import { register } from '../src/index'
import { getStore } from '../src/store'
import { initRuntime } from '../src/runtime'
import { registerProfileIcons } from '../src/backend/icons'
import { DEFAULT_PROFILE_ICONS } from '../src/profileIconDefaults'
import { refreshSurfingIcons, sanitizeProfileSvg, surfingIconIds, surfingIconSvg } from '../src/profileIcons'
import { ProfileMark } from '../src/icons'
import config from '../config.json'

afterEach(cleanup)

const fern = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><path d="M4 4L40 40" stroke="currentColor"/></svg>'
const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

function backend(files: Map<string, string>) {
  const handlers = new Map<string, (payload: unknown) => unknown>()
  const storage = {
    open: vi.fn(async () => ({ handle: 'icons' })), close: vi.fn(async () => {}), mkdir: vi.fn(async () => {}),
    stat: vi.fn(async ({ path }: { path: string }) => files.has(path) ? { kind: 'file' } : null),
    write: vi.fn(async ({ path }: { path: string }, svg: string) => { files.set(path, svg) }),
    read: vi.fn(async ({ path }: { path: string }) => files.get(path)),
    remove: vi.fn(async () => {}),
    list: vi.fn(async () => [...files].map(([name, svg]) => ({ name, kind: 'file', size: svg.length })))
  }
  const rpc = { handle: vi.fn((method: string, handler: (payload: unknown) => unknown) => { handlers.set(method, handler); return () => handlers.delete(method) }) }
  const dispose = registerProfileIcons({ storage, rpc } as unknown as Pick<PluginBackendApi, 'storage' | 'rpc'>)
  return { storage, handlers, dispose }
}

function withIcons(mock: ReturnType<typeof createMockValleyApi>, catalog: () => { icons: Record<string, string>; failed: string[] }) {
  const call = vi.mocked(mock.api.backend.call)
  const original = call.getMockImplementation()!
  call.mockImplementation(async (method, ...rest) => method === 'profileIcons' ? catalog() as never : original(method, ...rest))
  return call
}

describe('realm profile icons', () => {
  it('seeds only missing built-in icons on start, in the declared metadata folder, and never overwrites or deletes', async () => {
    const custom = '<svg>edited home</svg>'
    const files = new Map([['home.svg', custom], ['fern.svg', fern]])
    const { storage, handlers, dispose } = backend(files)
    await flush()
    expect(storage.open).toHaveBeenCalledWith({ area: 'metadata', path: 'assets/icons/surfing-icon', kind: 'directory', mode: 'write' })
    expect(files.get('home.svg')).toBe(custom)
    expect(files.size).toBe(Object.keys(DEFAULT_PROFILE_ICONS).length + 1)
    expect(storage.write).not.toHaveBeenCalledWith({ handle: 'icons', path: 'home.svg' }, expect.anything())
    expect(storage.remove).not.toHaveBeenCalled()
    expect(storage.close).toHaveBeenCalledWith('icons')

    storage.write.mockClear()
    const result = await handlers.get('profileIcons')!({}) as { icons: Record<string, string>; failed: string[] }
    expect(storage.write).not.toHaveBeenCalled()
    expect(result.failed).toEqual([])
    expect(result.icons).toMatchObject({ home: custom, fern, person: DEFAULT_PROFILE_ICONS.person })
    dispose()
    expect(handlers.has('profileIcons')).toBe(false)
  })

  it('declares the icon folder as metadata storage and lists it with the Profiles settings', () => {
    expect(config.permissions.storage.metadata).toContain('assets/icons/surfing-icon')
    expect(config.settingsSections.find((section) => section.id === 'profiles')?.storage).toContain('.valley/assets/icons/surfing-icon/')
    expect(Object.keys(DEFAULT_PROFILE_ICONS)).toEqual(['person', 'home', 'work', 'school', 'globe', 'star', 'shield', 'flask', 'cart', 'heart'])
  })

  it('discovers added files, follows edited artwork and falls back to the built-in glyph or the letter', async () => {
    const mock = createMockValleyApi()
    initRuntime(mock.api)
    let svg = fern
    const call = withIcons(mock, () => ({ icons: { ...DEFAULT_PROFILE_ICONS, home: '<svg>broken', fern: svg }, failed: ['huge.svg'] }))
    await refreshSurfingIcons(mock.api)
    expect(call).toHaveBeenCalledWith('profileIcons', {})
    expect(surfingIconIds(mock.api)).toEqual([...Object.keys(DEFAULT_PROFILE_ICONS), 'fern'])
    expect(surfingIconSvg('fern', mock.api)).toContain('viewBox="0 0 48 48"')
    // An invalid file keeps the built-in artwork; an unknown id draws nothing.
    expect(surfingIconSvg('home', mock.api)).toBe(DEFAULT_PROFILE_ICONS.home)
    expect(surfingIconSvg('gone', mock.api)).toBeUndefined()

    render(<><ProfileMark icon="fern" name="Forest" /><ProfileMark icon="gone" name="river" /></>)
    const [withIcon, letter] = [...document.querySelectorAll('.web-profile-mark')]
    expect(withIcon.innerHTML).toContain('M4 4L40 40')
    expect(letter.textContent).toBe('R')

    // Only the folder watcher (started by `register`) picks up the edit here.
    const dispose = register(mock.api)
    try {
      await act(flush)
      call.mockClear()
      svg = fern.replace('M4 4L40 40', 'M8 8L32 32')
      act(() => mock.emitRealmChanged({ changes: [{ relPath: 'notes/other.md', kind: 'modified' }] } as never))
      await act(() => new Promise((resolve) => setTimeout(resolve, 200)))
      expect(call).not.toHaveBeenCalledWith('profileIcons', {})
      expect(withIcon.innerHTML).toContain('M4 4L40 40')
      act(() => mock.emitRealmChanged({ changes: [{ relPath: '.valley/assets/icons/surfing-icon/fern.svg', kind: 'modified' }] } as never))
      await waitFor(() => expect(withIcon.innerHTML).toContain('M8 8L32 32'))
    } finally { await dispose() }
  })

  it('removes executable SVG content and rejects malformed or empty files', () => {
    const svg = sanitizeProfileSvg(fern.replace('<path', '<script>alert(1)</script><image href="https://example.com/a"/><path onclick="alert(1)" style="fill:red"'))
    expect(svg).not.toMatch(/script|image|href|onclick|style=/)
    expect(svg).toContain('width="24"')
    expect(() => sanitizeProfileSvg('<svg/>')).toThrow()
    expect(() => sanitizeProfileSvg(fern.replace('0 0 48 48', '0 0 0 48'))).toThrow()
    expect(() => sanitizeProfileSvg('<!DOCTYPE svg>' + fern)).toThrow()
    expect(() => sanitizeProfileSvg(fern.replace('stroke="currentColor"', 'fill="url(#x)"'))).not.toThrow()
    expect(sanitizeProfileSvg(fern.replace('stroke="currentColor"', 'fill="url(#x)"'))).not.toContain('url(')
    for (const builtIn of Object.values(DEFAULT_PROFILE_ICONS)) expect(() => sanitizeProfileSvg(builtIn)).not.toThrow()
  })

  it('lists a user-added icon in the Settings picker and saves its file name as the profile icon', async () => {
    const mock = createMockValleyApi({ manifest: { id: 'surfing', drivers: ['browser', 'notes'] } })
    withIcons(mock, () => ({ icons: { ...DEFAULT_PROFILE_ICONS, fern }, failed: [] }))
    const dispose = register(mock.api)
    try {
      const view = (mock.api.registerView as unknown as { mock: { calls: [string, ComponentType<{ section?: string }>][] } })
        .mock.calls.find(([id]) => id === 'surfing.settings')![1]
      await act(flush)
      render(React.createElement(view, { section: 'profiles' }))
      await waitFor(() => expect(document.querySelectorAll('.settings-list-row')).toHaveLength(2))
      fireEvent.click(document.querySelectorAll<HTMLElement>('.settings-list-row')[0])
      fireEvent.click(screen.getByRole('button', { name: 'Choose an icon' }))
      await waitFor(() => expect(mock.menus).toHaveLength(1))
      const items = mock.menus[0] as Array<UiMenuItem & { id?: string; label?: string; onSelect?: () => void }>
      const added = items.find((item) => item.id === 'icon:fern')!
      expect(added.label).toBe('fern')
      expect(items.find((item) => item.id === 'icon:home')?.label).toBe('Home')
      expect(items.find((item) => item.id === 'icon-folder')?.label).toBe('Open icon folder')
      act(() => added.onSelect!())
      await waitFor(() => expect(getStore()!.getSnapshot().profiles[0].icon).toBe('fern'))
      expect(document.querySelector('.settings-list-glyph')?.innerHTML).toContain('M4 4L40 40')
      items.find((item) => item.id === 'icon-folder')!.onSelect!()
      expect(mock.osFileActions).toContainEqual({ action: 'reveal', relPath: '.valley/assets/icons/surfing-icon' })
    } finally { dispose() }
  })
})
