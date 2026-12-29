import * as React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createMockValleyApi, NS } from './mock'
import { initRuntime } from '../src/runtime'
import { isWebUrl, readShortcutUrl, writeShortcutUrl, UrlFileView } from '../src/UrlFileView'
import { FileView, register } from '../src/index'
import { getStore } from '../src/store'
import config from '../config.json'
import type { MountedPluginView } from '@valley/plugin-sdk'

afterEach(cleanup)

const original = '\uFEFF[InternetShortcut]\r\nURL=https://example.test/old?q=a=b#section\r\nIconIndex=0\r\nIconFile=favicon.ico\r\n'
const path = 'Links/Website.url'
const mountedView = (tabId: string): MountedPluginView => ({ mountId: `shortcut-${tabId}`, generation: 1, area: 'main', paneId: `pane-${tabId}`, tabId, filePath: path, pluginId: NS })

function setup(content = original) {
  const mock = createMockValleyApi({ files: { [path]: content } })
  initRuntime(mock.api)
  const view = render(<UrlFileView surfaceId="file" relPath={path} />)
  return { ...mock, ...view }
}

async function address() {
  const input = screen.getByRole('textbox', { name: 'Shortcut URL' })
  await waitFor(() => expect(input).not.toBeDisabled())
  return input
}

describe('Internet shortcut files', () => {
  it('keeps two mounted shortcut drafts independent and saves only when the other copy is clean', async () => {
    const mock = createMockValleyApi({ files: { [path]: original } })
    initRuntime(mock.api)
    const first = mountedView('first'), second = mountedView('second')
    const view = render(<><UrlFileView surfaceId="file" relPath={path} tab={{ id: first.tabId, folderPath: path }} mountedView={first} /><UrlFileView surfaceId="file" relPath={path} tab={{ id: second.tabId, folderPath: path }} mountedView={second} /></>)
    const inputs = screen.getAllByRole('textbox', { name: 'Shortcut URL' })
    await waitFor(() => inputs.forEach(input => expect(input).not.toBeDisabled()))
    fireEvent.change(inputs[0], { target: { value: 'https://first.test/fern' } })
    fireEvent.change(inputs[1], { target: { value: 'https://second.test/moss' } })
    await expect(mock.editFile(path, 'External overwrite')).rejects.toMatchObject({ code: 'DIRTY_EDITOR' })
    fireEvent.click(screen.getAllByRole('button', { name: 'Save URL' })[0])
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not save')
    expect(await mock.api.realm.readFile(path)).toBe(original)
    expect(inputs[0]).toHaveValue('https://first.test/fern')
    expect(inputs[1]).toHaveValue('https://second.test/moss')
    fireEvent.click(screen.getAllByRole('button', { name: 'Reload file' })[1])
    await waitFor(() => expect(inputs[1]).toHaveValue(readShortcutUrl(original)))
    fireEvent.click(screen.getAllByRole('button', { name: 'Save URL' })[0])
    await waitFor(() => expect(inputs[0]).not.toBeDisabled())
    await waitFor(async () => expect(await mock.api.realm.readFile(path)).toBe(original.replace(readShortcutUrl(original), 'https://first.test/fern')))
    expect(mock.api.realm.editors.save).toHaveBeenLastCalledWith(first, expect.stringContaining('https://first.test/fern'), expect.any(Object), expect.any(String))
    view.rerender(<><UrlFileView surfaceId="file" relPath={path} tab={{ id: first.tabId, folderPath: path }} mountedView={{ ...first }} /><UrlFileView surfaceId="file" relPath={path} tab={{ id: second.tabId, folderPath: path }} mountedView={{ ...second }} /></>)
    expect(mock.api.realm.editors.register).toHaveBeenCalledTimes(2)
  })

  it('freezes native and programmatic shortcut changes until a prepared lease is released', async () => {
    const mock = createMockValleyApi({ files: { [path]: original } })
    initRuntime(mock.api)
    const view = mountedView('frozen')
    render(<UrlFileView surfaceId="file" relPath={path} tab={{ id: view.tabId, folderPath: path }} mountedView={view} />)
    const input = await address()
    let lease!: Awaited<ReturnType<typeof mock.prepareFileEditors>>
    await act(async () => { lease = await mock.prepareFileEditors(path) })
    expect(input).toHaveAttribute('readonly')
    expect(screen.getByRole('button', { name: 'Save URL' })).toBeDisabled()
    fireEvent.change(input, { target: { value: 'https://blocked.test' } })
    expect(input).toHaveValue(readShortcutUrl(original))
    await lease.validate()
    await act(async () => { await lease.release() })
    fireEvent.change(input, { target: { value: 'https://released.test' } })
    expect(input).toHaveValue('https://released.test')
    await expect(mock.editFile(path, 'Overwrite')).rejects.toMatchObject({ code: 'DIRTY_EDITOR' })
    expect(await mock.api.realm.readFile(path)).toBe(original)
  })

  it('uses managed audio and closes its guest when the file surface unmounts', async () => {
    const mock = createMockValleyApi({ files: { [path]: original } })
    const close = vi.spyOn(mock.api.drivers.browser, 'close')
    let props: React.ComponentProps<typeof mock.api.ui.BrowserGuest> | undefined
    mock.api.ui.BrowserGuest = value => { props = value; return <div /> }
    initRuntime(mock.api)
    const view = render(<UrlFileView surfaceId="file" relPath={path} />)
    await waitFor(() => expect(props?.audioManaged).toBe(true))
    act(() => props?.onEvent?.({ type: 'ready', guestId: 'shortcut-guest', url: readShortcutUrl(original) }))
    view.unmount()
    await waitFor(() => expect(close).toHaveBeenCalledWith('shortcut-guest'))
    expect(mock.api.drivers.browser.setAudioMuted).toHaveBeenCalledWith('shortcut-guest', true)
  })

  it('reads only the shortcut section, tolerating BOM, case, whitespace and line endings', () => {
    expect(readShortcutUrl(original)).toBe('https://example.test/old?q=a=b#section')
    expect(readShortcutUrl('[Other]\nURL=https://wrong.test\n [internetshortcut] \n url = https://example.test/über?q=1=2 \n')).toBe('https://example.test/über?q=1=2')
    expect(readShortcutUrl('[InternetShortcut]\rIconIndex=0\r[Other]\rURL=https://wrong.test')).toBe('')
  })

  it('preserves metadata, BOM and exact line endings when editing the URL', () => {
    expect(writeShortcutUrl(original, 'https://new.test/path?x=1&y=2#top')).toBe(original.replace('https://example.test/old?q=a=b#section', 'https://new.test/path?x=1&y=2#top'))
    const content = '[Other]\nURL=untouched\n[internetshortcut]\n url = https://old.test  \nURL=https://duplicate.test\n'
    expect(writeShortcutUrl(content, 'https://new.test')).toBe('[Other]\nURL=untouched\n[internetshortcut]\n url = https://new.test  \nURL=https://new.test\n')
  })

  it('repairs empty shortcuts and missing URL fields without deleting existing fields', () => {
    expect(writeShortcutUrl('', 'https://example.test')).toBe('[InternetShortcut]\r\nURL=https://example.test\r\n')
    expect(writeShortcutUrl('[InternetShortcut]\nIconIndex=0\n[Other]\nURL=other', 'https://example.test')).toBe('[InternetShortcut]\nURL=https://example.test\nIconIndex=0\n[Other]\nURL=other')
    expect(writeShortcutUrl('[InternetShortcut]', 'https://example.test')).toBe('[InternetShortcut]\r\nURL=https://example.test\r\n')
  })

  it.each(['javascript:alert(1)', 'file:///tmp/site.html', 'data:text/html,hello', 'https://', 'https://site.test\nURL=https://other.test', 'https://site.test\\path', 'search words'])('does not load or save a non-web address: %s', value => {
    expect(isWebUrl(value)).toBe(false)
    expect(() => writeShortcutUrl(original, value)).toThrow()
  })

  it('declares an editable .url file view, which the one file view shows with its status bar values', async () => {
    const mock = createMockValleyApi({ files: { [path]: original } })
    const dispose = register(mock.api)
    try {
      expect(config.fileViews['.url']).toMatchObject({ view: 'valley-app.surfing/file', editable: true })
      expect(config.ui.views.file).toEqual({ export: 'FileView' })
      await getStore()!.loadConfig()
      render(<FileView surfaceId="file" relPath={path} />)
      expect(await address()).toHaveValue(readShortcutUrl(original))
      await waitFor(() => expect(mock.readPublished('footer', 'file')).toMatchObject({ items: { hostname: { text: 'example.test' }, profile: { text: 'Default' } } }))
      expect(mock.readPublished('file', 'file')).toMatchObject({ path })
    } finally { cleanup(); await dispose() }
  })

  it('renders the saved page and persists explicit edits before changing the preview', async () => {
    const mock = setup()
    const input = await address()
    await waitFor(() => expect(mock.container.querySelector('[data-src]')?.getAttribute('data-src')).toBe(readShortcutUrl(original)))
    expect(mock.api.backend.call).toHaveBeenCalledWith('filter.prepare', { partition: 'persist:web-default' })
    fireEvent.change(input, { target: { value: 'https://new.test/über?x=1=2' } })
    expect(mock.container.querySelector('[data-src]')?.getAttribute('data-src')).toBe(readShortcutUrl(original))
    fireEvent.click(screen.getByRole('button', { name: 'Save URL' }))
    await waitFor(() => expect(mock.container.querySelector('[data-src]')?.getAttribute('data-src')).toBe('https://new.test/über?x=1=2'))
    expect(await mock.api.realm.readFile(path)).toBe(original.replace(readShortcutUrl(original), 'https://new.test/über?x=1=2'))
    expect(screen.getByRole('button', { name: 'Save URL' })).toBeDisabled()
  })

  it('allows an invalid shortcut to be repaired without loading its original target', async () => {
    const mock = setup('[InternetShortcut]\nURL=javascript:alert(1)\nIconIndex=0\n')
    const input = await address()
    expect(mock.container.querySelector('[data-src]')).toBeNull()
    fireEvent.change(input, { target: { value: 'https://fixed.test' } })
    fireEvent.submit(input.closest('form')!)
    await waitFor(() => expect(mock.container.querySelector('[data-src]')?.getAttribute('data-src')).toBe('https://fixed.test'))
  })

  it('keeps invalid edits in the input and never writes them', async () => {
    const mock = setup()
    fireEvent.change(await address(), { target: { value: 'file:///tmp/file.html' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save URL' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('valid HTTP or HTTPS URL')
    expect(mock.api.realm.writeFileGuarded).not.toHaveBeenCalled()
    expect(await mock.api.realm.readFile(path)).toBe(original)
  })

  it('preserves unsaved edits and refuses to overwrite an externally changed file', async () => {
    const mock = setup()
    const input = await address()
    fireEvent.change(input, { target: { value: 'https://mine.test' } })
    const external = original.replace(readShortcutUrl(original), 'https://external.test')
    await mock.editFile(path,external)
    act(() => mock.emitRealmChanged({ changes: [{ relPath: path, kind: 'change' }] }))
    expect(input).toHaveValue('https://mine.test')
    fireEvent.click(screen.getByRole('button', { name: 'Save URL' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('changed outside this view')
    expect(await mock.api.realm.readFile(path)).toBe(external)
    expect(input).toHaveValue('https://mine.test')
    fireEvent.click(screen.getByRole('button', { name: 'Reload file' }))
    await waitFor(() => expect(input).toHaveValue('https://external.test'))
  })

  it('reloads clean views on relevant external changes', async () => {
    const mock = setup()
    const input = await address()
    await mock.editFile(path,'[InternetShortcut]\nURL=https://external.test')
    act(() => mock.emitRealmChanged({ changes: [{ relPath: 'Unrelated.url', kind: 'change' }] }))
    expect(input).toHaveValue(readShortcutUrl(original))
    act(() => mock.emitRealmChanged({ full: true }))
    await waitFor(() => expect(input).toHaveValue('https://external.test'))
  })

  it('retains the draft and old preview when saving fails, then permits retry', async () => {
    const mock = setup()
    const input = await address()
    vi.mocked(mock.api.realm.writeFileGuarded).mockRejectedValueOnce(new Error('disk full'))
    fireEvent.change(input, { target: { value: 'https://mine.test' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save URL' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not save')
    expect(input).toHaveValue('https://mine.test')
    expect(mock.container.querySelector('[data-src]')?.getAttribute('data-src')).toBe(readShortcutUrl(original))
    fireEvent.click(screen.getByRole('button', { name: 'Save URL' }))
    await waitFor(() => expect(mock.container.querySelector('[data-src]')?.getAttribute('data-src')).toBe('https://mine.test'))
  })

  it('ignores a late read after switching files', async () => {
    const mock = createMockValleyApi({ files: { 'Next.url': '[InternetShortcut]\nURL=https://next.test' } })
    initRuntime(mock.api)
    let resolve!: (file: Awaited<ReturnType<typeof mock.api.realm.readFileBaseline>>) => void
    vi.spyOn(mock.api.realm, 'readFileBaseline').mockImplementationOnce(() => new Promise(done => { resolve = done }))
    const view = render(<UrlFileView surfaceId="file" relPath={path} />)
    view.rerender(<UrlFileView surfaceId="file" relPath="Next.url" />)
    const input = await address()
    expect(input).toHaveValue('https://next.test')
    await act(async () => resolve({ content: original, baseline: null } as never))
    expect(input).toHaveValue('https://next.test')
  })
})
