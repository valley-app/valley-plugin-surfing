import * as React from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { MountedPluginView, PluginViewCommandContext } from '@valley/plugin-sdk'
import { assertCommandOutput, command, createMockValleyApi, guardedFiles, inputOf, NS, revisionOf, runCommand } from './mock'
import { register } from '../src/index'
import { UrlFileView } from '../src/UrlFileView'
import { HarFileView, MhtmlFileView } from '../src/ArchiveFileViews'

const disposals: Array<() => Promise<void>> = []
afterEach(async () => { cleanup(); for (const dispose of disposals.splice(0).reverse()) await dispose(); vi.restoreAllMocks() })
const targetFor = (path: string, mountId = 'surfing-file'): MountedPluginView => ({ mountId, generation: 1, area: 'main', paneId: 'pane', tabId: mountId, filePath: path, pluginId: NS })
const named = ({ mountId, generation, filePath }: MountedPluginView) => ({ mountId, generation, path: filePath })
type Observation = { revision: string; view: Record<string, unknown> }
function setup(files: Record<string, string>, path: string) {
  const mock = createMockValleyApi({ files }), target = targetFor(path)
  disposals.push(register(mock.api))
  vi.spyOn(mock.api.drivers.browser, 'execute')
  vi.mocked(mock.api.backend.callOperation).mockImplementation(async (method, input) => { if (method !== 'archive.readChunk') throw new Error('Unexpected archive operation'); const bytes = new TextEncoder().encode(files[(input as { relPath: string }).relPath]); return { base64: Buffer.from(bytes).toString('base64'), nextOffset: bytes.length, done: true, size: bytes.length, mtimeMs: 1 } as never })
  const accepted = (id: string, input: unknown) => { expect(inputOf(id)(input), `${id}: ${JSON.stringify(inputOf(id).errors)}`).toBe(true); return input }
  const inspect = async (exact = target): Promise<Observation> => {
    const input = accepted('file-view-inspect', { target: named(exact) })
    return assertCommandOutput('file-view-inspect', await runCommand('file-view-inspect', input)) as Observation
  }
  const invoke = async (action: unknown, route = 'control', context: Partial<PluginViewCommandContext> = {}, expectedRevision?: string) => {
    const current = await inspect(), id = `file-view-${route}`
    const input = accepted(id, { target: named(target), expectedRevision: expectedRevision ?? current.revision, action })
    let failure: unknown
    await act(async () => { try { assertCommandOutput(id, (await runCommand(id, input, context) as { value: unknown }).value) } catch (cause) { failure = cause } })
    if (failure) throw failure
  }
  return { mock, target, inspect, invoke }
}

describe('exact Surfing file owners', () => {
  it('changes one raw shortcut draft and uses its mounted save while preserving metadata and the other copy', async () => {
    const path = 'Links/Website.url', original = '\uFEFF[InternetShortcut]\r\nURL=https://example.test/old\r\nIconIndex=0\r\n'
    const fixture = setup({ [path]: original }, path), other = targetFor(path, 'other')
    const rendered = render(<><UrlFileView surfaceId="file" relPath={path} mountedView={fixture.target} /><UrlFileView surfaceId="file" relPath={path} mountedView={other} /></>)
    await waitFor(async () => expect((await fixture.inspect()).view.loading).toBe(false))
    const initial = await fixture.inspect()
    await fixture.invoke({ type: 'draft', value: 'https://new.test/über' }); expect(screen.getAllByRole('textbox', { name: 'Shortcut URL' })[0]).toHaveValue('https://new.test/über'); expect((await fixture.inspect(other)).view.draft).toBe('https://example.test/old'); expect(await fixture.mock.api.realm.readFile(path)).toBe(original)
    await expect(fixture.invoke({ type: 'save' }, 'save', {}, initial.revision)).rejects.toMatchObject({ code: 'REVISION_CONFLICT' })
    await fixture.invoke({ type: 'save' }, 'save'); expect(await fixture.mock.api.realm.readFile(path)).toBe(original.replace('https://example.test/old', 'https://new.test/über')); expect(fixture.mock.api.realm.editors.save).toHaveBeenCalledWith(fixture.target, expect.stringContaining('https://new.test/über'), expect.any(Object), expect.any(String))
    await fixture.invoke({ type: 'draft', value: 'https://discard.test' }); await fixture.invoke({ type: 'reload' }); expect((await fixture.inspect()).view.draft).toBe('https://new.test/über')
    rendered.unmount(); await expect(fixture.inspect()).rejects.toMatchObject({ code: 'TARGET_REPLACED' })
  })

  it('retains an unacknowledged shortcut save and refuses cancelled or unsupported writes', async () => {
    const path = 'Links/Website.url', original = '[InternetShortcut]\nURL=https://example.test\n', fixture = setup({ [path]: original }, path)
    render(<UrlFileView surfaceId="file" relPath={path} mountedView={fixture.target} />); await waitFor(async () => expect((await fixture.inspect()).view.loading).toBe(false))
    const cancelled = new AbortController(); cancelled.abort(new Error('Stopped'))
    await expect(fixture.invoke({ type: 'draft', value: 'https://denied.test' }, 'control', { cancellation: cancelled.signal })).rejects.toThrow('Stopped'); expect((await fixture.inspect()).view.draft).toBe('https://example.test')
    await fixture.invoke({ type: 'draft', value: 'file:///tmp/not-web' }); await expect(fixture.invoke({ type: 'save' }, 'save')).rejects.toMatchObject({ outcome: 'not-applied' }); expect(await fixture.mock.api.realm.readFile(path)).toBe(original)
    await fixture.invoke({ type: 'draft', value: 'https://retained.test' }); vi.mocked(fixture.mock.api.realm.editors.save).mockRejectedValueOnce(new Error('Lost acknowledgement'))
    await expect(fixture.invoke({ type: 'save' }, 'save')).rejects.toMatchObject({ code: 'EFFECT_UNVERIFIED', outcome: 'unknown', retryable: false }); expect((await fixture.inspect()).view).toMatchObject({ draft: 'https://retained.test', dirty: true }); expect(await fixture.mock.api.realm.readFile(path)).toBe(original)
  })

  it('searches, pages, selects and reloads read-only HAR requests without replaying them', async () => {
    const path = 'capture.har', entries = Array.from({ length: 101 }, (_, i) => ({ request: { method: 'GET', url: `https://example.test/request${i}` }, response: { status: 200, content: { mimeType: 'text/plain', text: `Body ${i}` } } })), original = JSON.stringify({ log: { entries } }), fixture = setup({ [path]: original }, path)
    render(<HarFileView surfaceId="file" relPath={path} mountedView={fixture.target} />); await waitFor(async () => expect((await fixture.inspect()).view.loading).toBe(false))
    expect((await fixture.inspect()).view.requests).toHaveLength(100)
    await fixture.invoke({ type: 'next' }); expect((await fixture.inspect()).view).toMatchObject({ page: 1, pageCount: 2 }); expect(screen.getByRole('button', { name: 'https://example.test/request100' })).toBeInTheDocument()
    await fixture.invoke({ type: 'previous' }); expect((await fixture.inspect()).view.page).toBe(0)
    await fixture.invoke({ type: 'search', value: 'request100' }); const row = ((await fixture.inspect()).view.requests as { key: string }[])[0]
    await fixture.invoke({ type: 'select', value: row.key }); expect(screen.getByText('Body 100')).toBeInTheDocument(); expect((await fixture.inspect()).view.selected).toBe(row.key)
    const calls = vi.mocked(fixture.mock.api.backend.callOperation).mock.calls.length
    await fixture.invoke({ type: 'reload' }); await waitFor(() => expect(fixture.mock.api.backend.callOperation).toHaveBeenCalledTimes(calls + 1)); await waitFor(async () => expect((await fixture.inspect()).view.loading).toBe(false))
    expect(await fixture.mock.api.realm.readFile(path)).toBe(original); expect(fixture.mock.api.drivers.browser.execute).not.toHaveBeenCalled(); expect(fixture.mock.api.realm.writeFileGuarded).not.toHaveBeenCalled()
  })

  it('scrolls only a loaded offline MHTML anchor and reloads the owning archive', async () => {
    const path = 'capture.mhtml', original = 'Content-Type: text/html; charset=utf-8\r\nContent-Location: https://example.test/\r\n\r\n<html><body><a href="#target">Open</a><h2 id="target">Captured heading</h2></body></html>', fixture = setup({ [path]: original }, path)
    const rendered = render(<MhtmlFileView surfaceId="file" relPath={path} mountedView={fixture.target} />); const frame = await screen.findByTitle('Saved web page') as HTMLIFrameElement
    frame.contentDocument!.body.innerHTML = '<a href="#target">Open</a><h2 id="target">Captured heading</h2>'
    const scroll = vi.fn(); frame.contentDocument!.getElementById('target')!.scrollIntoView = scroll
    fireEvent.load(frame); expect((await fixture.inspect()).view.anchors).toEqual(['target'])
    await fixture.invoke({ type: 'anchor', value: 'target' }); expect(scroll).toHaveBeenCalledOnce(); expect((await fixture.inspect()).view.currentAnchor).toBe('target')
    await expect(fixture.invoke({ type: 'anchor', value: 'https://external.test' })).rejects.toMatchObject({ outcome: 'not-applied' }); expect(scroll).toHaveBeenCalledOnce()
    const calls = vi.mocked(fixture.mock.api.backend.callOperation).mock.calls.length; await fixture.invoke({ type: 'reload' }); await waitFor(() => expect(fixture.mock.api.backend.callOperation).toHaveBeenCalledTimes(calls + 1)); expect(await fixture.mock.api.realm.readFile(path)).toBe(original)
    expect(frame).toHaveAttribute('sandbox', 'allow-same-origin'); rendered.unmount()
  })

  it('declares strict schemas and rejects cross-effect routes or unknown target fields', () => {
    const accepts = inputOf('file-view-control'), input = { target: { mountId: 'surfing-file', generation: 1, path: 'capture.har' }, expectedRevision: 'r' }
    expect(accepts({ ...input, action: { type: 'next' } })).toBe(true)
    for (const action of [{ type: 'save' }, { type: 'search', value: 1 }, { type: 'next', extra: true }]) expect(accepts({ ...input, action }), action.type).toBe(false)
    expect(accepts({ ...input, target: { ...input.target, tabId: 'surfing-file' }, action: { type: 'next' } })).toBe(false)
    expect(accepts({ ...input, target: { mountId: 'surfing-file', generation: 1 }, action: { type: 'next' } })).toBe(false)
    expect(inputOf('file-view-save')({ ...input, action: { type: 'next' } })).toBe(false)
    expect(command('file-view-save')).toMatchObject({ recovery: 'non-replayable', idempotent: false })
  })

  it('names the view it would change in its revision, which moves with the view', async () => {
    const path = 'Links/Website.url', fixture = setup({ [path]: '[InternetShortcut]\nURL=https://example.test\n' }, path)
    render(<UrlFileView surfaceId="file" relPath={path} mountedView={fixture.target} />); await waitFor(async () => expect((await fixture.inspect()).view.loading).toBe(false))
    const input = { target: named(fixture.target) }, before = await revisionOf('file-view-control', input)
    expect(await revisionOf('file-view-save', input)).toEqual(before)
    await fixture.invoke({ type: 'draft', value: 'https://moved.test' })
    expect(await revisionOf('file-view-control', input)).not.toEqual(before)
  })

  it('names its file to the Guards, which refuse a closed folder before anything is read or changed', async () => {
    const path = 'Closed/Website.url', original = '[InternetShortcut]\nURL=https://example.test\n', fixture = setup({ [path]: original }, path)
    render(<UrlFileView surfaceId="file" relPath={path} mountedView={fixture.target} />); await waitFor(async () => expect((await fixture.inspect()).view.loading).toBe(false))
    /** Valley's order: the Guards see the named files first, and a denied one ends the call. */
    const guarded = async (id: string, input: unknown): Promise<unknown> => {
      if (guardedFiles(id, input).some((file) => String(file.path).startsWith('Closed/'))) throw Object.assign(new Error('Denied'), { code: 'PERMISSION_DENIED', outcome: 'not-applied' })
      return await runCommand(id, input)
    }
    const { revision } = await fixture.inspect()
    const calls: [string, Record<string, unknown>, string][] = [
      ['file-view-inspect', {}, 'read'],
      ['file-view-control', { expectedRevision: revision, action: { type: 'draft', value: 'https://denied.test' } }, 'read'],
      ['file-view-save', { expectedRevision: revision, action: { type: 'save' } }, 'write']
    ]
    for (const [id, rest, kind] of calls) {
      expect(guardedFiles(id, { target: named(fixture.target), ...rest }), id).toEqual([{ kind, path }])
      await expect(guarded(id, { target: named(fixture.target), ...rest }), id).rejects.toMatchObject({ code: 'PERMISSION_DENIED', outcome: 'not-applied' })
      // Another file's name gets past the Guards, and must not reach this view.
      const other = { target: { ...named(fixture.target), path: 'Open/Website.url' }, ...rest }
      await expect(guarded(id, other), id).rejects.toMatchObject({ code: 'TARGET_REPLACED', outcome: 'not-applied' })
      if (kind !== 'read' || id !== 'file-view-inspect') await expect(revisionOf(id, other), id).rejects.toMatchObject({ code: 'TARGET_REPLACED' })
    }
    expect((await fixture.inspect()).view.draft).toBe('https://example.test'); expect(await fixture.mock.api.realm.readFile(path)).toBe(original)
  })
})
