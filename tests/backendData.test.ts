import { describe, expect, it, vi } from 'vitest'
import type { PluginBackendApi } from '@valley/plugin-sdk'
import * as backend from '../src/backend'
import { createDataOwner, type ProfilesSnapshot, type PagesSnapshot, type SavedSnapshot } from '../src/backend/data'
import { startHostBackend } from './hostCalls'
import { assertCommandOutput, COMMANDS, createMockValleyApi, inputOf } from './mock'

/** The backend started on a mock API, its commands called as Valley calls them: with the API of the call, which is all they have. */
function fixture() {
  const mock = createMockValleyApi()
  const emit = vi.fn(), controller = new AbortController()
  const network = { fetch: vi.fn(async () => ({ status: 200, headers: { 'content-type': 'text/plain' }, bodyBase64: btoa('Moss') })), cancel: async () => true }
  const { run, revision: observed } = startHostBackend(backend, COMMANDS, { ...mock.api, services: { emit: () => {} }, rpc: { emit: () => {} } } as unknown as PluginBackendApi)
  const context = { data: mock.api.data, network, rpc: { emit } } as unknown as PluginBackendApi
  const call = async <T = ProfilesSnapshot>(id: string, input: unknown): Promise<T> => assertCommandOutput(id, await run(id, input, context, controller.signal)) as T
  const revision = (id: string, input: unknown): Promise<unknown> => observed(id, input, context)
  return { ...mock, call, revision, controller, emit }
}

describe('owned background browser data', () => {
  it('names what each write would change, and another value after the change', async () => {
    const { call, revision } = fixture(), initial = await call('profiles.list', {})
    const page = { url: 'https://forest.example', title: 'Forest', ts: 1 }, saved = { profileId: 'default', kind: 'favorite' }
    const writes: Record<string, unknown> = {
      'profiles.set': { profiles: initial.profiles, expected: initial.revisions }, 'profiles.create': { name: 'New', expected: initial.revisions },
      'profiles.patch': { id: 'default', patch: { name: 'New' }, expected: initial.revisions }, 'profiles.delete': { id: 'default', expected: initial.revisions },
      'saved.set': { ...saved, pages: [page], expectedRevision: 0 }, 'history.clear': { profileId: 'default', expectedRevision: 0 },
      'history.append': { profileId: 'default', page, id: 'visit-1' }, 'history.delete': { profileId: 'default', ids: ['visit-1'] }, 'history.retitle': { profileId: 'default', id: 'visit-1', title: 'Moss' }
    }
    const read = async (): Promise<Record<string, unknown>> => Object.fromEntries(await Promise.all(Object.entries(writes).map(async ([id, input]) => {
      expect(inputOf(id)(input), `${id}: ${JSON.stringify(inputOf(id).errors)}`).toBe(true)
      const value = await revision(id, input)
      expect(JSON.stringify(value).length, id).toBeLessThan(8_192)
      return [id, value]
    })))
    const before = await read()
    expect(await read()).toEqual(before)
    await call('history.append', writes['history.append'])
    await call('saved.set', writes['saved.set'])
    await call('profiles.patch', writes['profiles.patch'])
    const after = await read()
    for (const id of Object.keys(writes)) expect(after[id], id).not.toEqual(before[id])
  })

  it('fetches a page for the command that asks, through the API of that call', async () => {
    const { call } = fixture()
    expect(await call('fetch.url', { url: 'https://forest.example/moss' })).toEqual({ url: 'https://forest.example/moss', status: 200, contentType: 'text/plain', bytes: 4, bodyBase64: btoa('Moss') })
  })

  it('validates all ten real operation results and shares UI persistence', async () => {
    const { call, api } = fixture()
    const initial = await call('profiles.list', {})
    const seeded = await call('profiles.set', { profiles: initial.profiles, expected: initial.revisions })
    const created = await call('profiles.create', { name: 'Research', expected: seeded.revisions })
    const id = created.profiles.find(value => value.name === 'Research')!.id
    const patched = await call('profiles.patch', { id, patch: { name: 'Articles', adblockEnabled: false }, expected: created.revisions })
    expect(patched.profiles.find(value => value.id === id)).toMatchObject({ name: 'Articles', adblockEnabled: false })
    const saved = await call<PagesSnapshot>('saved.list', { profileId: id, kind: 'favorite' })
    const page = { url: 'https://forest.example', title: 'Forest', ts: 1 }
    await call('saved.set', { profileId: id, kind: 'favorite', pages: [page], expectedRevision: saved.revision })
    await expect(api.backend.call('data.saved.list', { profileId: id, kind: 'favorite' })).resolves.toMatchObject({ pages: [page] })
    await call('history.append', { profileId: id, page, id: 'visit-1' })
    const history = await call<PagesSnapshot>('history.list', { profileId: id })
    expect(history.pages).toEqual([{ ...page, id: 'visit-1' }])
    await call('history.clear', { profileId: id, expectedRevision: history.revision })
    const deleted = await call('profiles.delete', { id, expected: patched.revisions })
    expect(deleted.browserCleanupDeferred).toEqual([id])
    expect((await api.data.dataset('saved_pages').query({})).rows).toEqual([])
  })

  it('allows exactly one of ten concurrent writes with the same observed revisions', async () => {
    const { call } = fixture(), initial = await call('profiles.list', {})
    const results = await Promise.allSettled(Array.from({ length: 10 }, (_, index) => call('profiles.patch', { id: 'default', patch: { name: `Profile ${index}` }, expected: initial.revisions })))
    expect(results.filter(value => value.status === 'fulfilled')).toHaveLength(1)
    expect(results.filter(value => value.status === 'rejected')).toHaveLength(9)
  })

  it('rejects stale history clearing and stale list replacement without discarding new entries', async () => {
    const { call } = fixture(), saved = await call<PagesSnapshot>('saved.list', { profileId: 'default', kind: 'favorite' })
    const page = { url: 'https://forest.example', title: 'Forest', ts: 1 }
    await call('saved.set', { profileId: 'default', kind: 'favorite', pages: [page], expectedRevision: saved.revision })
    await expect(call('saved.set', { profileId: 'default', kind: 'favorite', pages: [], expectedRevision: saved.revision })).rejects.toMatchObject({ code: 'REVISION_CONFLICT' })
    const history = await call<PagesSnapshot>('history.list', { profileId: 'default' })
    await call('history.append', { profileId: 'default', page, id: 'visit-1' })
    await expect(call('history.clear', { profileId: 'default', expectedRevision: history.revision })).rejects.toMatchObject({ code: 'REVISION_CONFLICT' })
    expect((await call<PagesSnapshot>('history.list', { profileId: 'default' })).pages).toEqual([{ ...page, id: 'visit-1' }])
  })

  it('preserves private profile identity and never persists its browsing data', async () => {
    const { call, api } = fixture(), initial = await call('profiles.list', {})
    await expect(call('profiles.patch', { id: 'incognito', patch: { name: 'Public' }, expected: initial.revisions })).rejects.toThrow('Private')
    await expect(call('profiles.set', { profiles: initial.profiles.map(value => value.id === 'incognito' ? { ...value, name: 'Public' } : value), expected: initial.revisions })).rejects.toThrow('Private')
    const saving = { profileId: 'incognito', kind: 'favorite', pages: [], expectedRevision: 0 }, visiting = { profileId: 'incognito', page: { url: 'https://forest.example', title: 'Forest', ts: 1 }, id: 'visit-1' }
    // By Surfing's own page, and by a command, which Incognito refuses because its Agent switch is always off.
    await expect(api.backend.call('data.saved.set', saving)).rejects.toThrow('session-only')
    expect(await api.backend.call('data.history.append', visiting)).toEqual({ recorded: false })
    for (const [id, input] of [['saved.set', saving], ['history.append', visiting]] as const) await expect(call(id, input), id).rejects.toThrow('may not use the “Incognito” profile')
    expect((await api.data.dataset('visits').query({})).rows).toEqual([])
    await expect(call('profiles.delete', { id: 'default', expected: initial.revisions })).rejects.toThrow('cannot be deleted')
  })

  it('turns a profile private: its Timeline goes in the same write, favorites stay, and it records no new visits', async () => {
    const { call, api, emit } = fixture(), page = { url: 'https://forest.example', title: 'Forest', ts: 1 }
    const created = await call('profiles.create', { name: 'Research', expected: (await call('profiles.list', {})).revisions })
    const id = created.profiles.find(value => value.name === 'Research')!.id
    expect(created.profiles.find(value => value.id === id)).toMatchObject({ assistant: true })
    expect(created.profiles.find(value => value.id === id)!.private).toBeFalsy()
    const saved = await call<PagesSnapshot>('saved.list', { profileId: id, kind: 'favorite' })
    await call('saved.set', { profileId: id, kind: 'favorite', pages: [page], expectedRevision: saved.revision })
    await call('history.append', { profileId: id, page, id: 'visit-1' })
    await call('history.append', { profileId: 'default', page, id: 'visit-2' })
    const current = await call('profiles.list', {})
    emit.mockClear()
    const privateNow = await call('profiles.set', { profiles: current.profiles.map(value => value.id === id ? { ...value, private: true } : value), expected: current.revisions })
    expect(privateNow.profiles.find(value => value.id === id)).toMatchObject({ private: true, assistant: true })
    expect(emit).toHaveBeenCalledWith('data.changed', { domains: ['profiles', 'history'] })
    expect((await api.data.dataset('visits').query({})).rows.map(row => row.id)).toEqual(['visit-2'])
    expect(await call('history.append', { profileId: id, page, id: 'visit-3' })).toEqual({ recorded: false })
    expect((await call<PagesSnapshot>('history.list', { profileId: id })).pages).toEqual([])
    expect((await call<PagesSnapshot>('saved.list', { profileId: id, kind: 'favorite' })).pages).toEqual([page])
    const patched = await call('profiles.patch', { id, patch: { private: false, assistant: false }, expected: privateNow.revisions })
    expect(patched.profiles.find(value => value.id === id)).toMatchObject({ assistant: false })
    expect(patched.profiles.find(value => value.id === id)!.private).toBeFalsy()
  })

  it('refuses invalid, protected and missing targets as not-applied before any mutation', async () => {
    const { call, api, emit } = fixture(), initial = await call('profiles.list', {}), page = { url: 'https://forest.example', title: 'Forest', ts: 1 }
    await call('history.append', { profileId: 'default', page, id: 'visit-1' })
    const transaction = vi.spyOn(api.data, 'transaction'), refused = (code: string) => ({ code, outcome: 'not-applied', retryable: false })
    await expect(call('profiles.delete', { id: 'missing', expected: initial.revisions })).rejects.toMatchObject(refused('TARGET_NOT_FOUND'))
    await expect(call('profiles.delete', { id: 'default', expected: initial.revisions })).rejects.toMatchObject(refused('ACTION_UNAVAILABLE'))
    await expect(call('profiles.delete', { id: 'incognito', expected: initial.revisions })).rejects.toMatchObject(refused('ACTION_UNAVAILABLE'))
    await expect(call('profiles.set', { profiles: initial.profiles.filter(value => value.id !== 'incognito'), expected: initial.revisions })).rejects.toMatchObject(refused('INVALID_INPUT'))
    await expect(call('profiles.set', { profiles: initial.profiles.map(value => value.id === 'incognito' ? { ...value, assistant: true } : value), expected: initial.revisions })).rejects.toMatchObject(refused('ACTION_UNAVAILABLE'))
    await expect(call('profiles.create', { name: '   ', expected: initial.revisions })).rejects.toMatchObject(refused('INVALID_INPUT'))
    await expect(call('profiles.patch', { id: 'incognito', patch: { assistant: true }, expected: initial.revisions })).rejects.toMatchObject(refused('ACTION_UNAVAILABLE'))
    await expect(call('profiles.patch', { id: 'incognito', patch: { private: false }, expected: initial.revisions })).rejects.toMatchObject(refused('ACTION_UNAVAILABLE'))
    await expect(call('profiles.patch', { id: 'default', patch: { hidden: true }, expected: initial.revisions })).rejects.toMatchObject(refused('INVALID_INPUT'))
    await expect(call('saved.set', { profileId: 'incognito', kind: 'favorite', pages: [], expectedRevision: 0 })).rejects.toMatchObject(refused('ACTION_UNAVAILABLE'))
    await expect(call('saved.set', { profileId: 'default', kind: 'favorite', pages: [page, page], expectedRevision: 0 })).rejects.toMatchObject(refused('INVALID_INPUT'))
    await expect(call('saved.list', { profileId: 'missing', kind: 'favorite' })).rejects.toMatchObject(refused('TARGET_NOT_FOUND'))
    await expect(call('history.append', { profileId: 'default', page: { ...page, url: 'file:///forest' }, id: 'visit-2' })).rejects.toMatchObject(refused('INVALID_INPUT'))
    await expect(call('history.append', { profileId: 'default', page: { ...page, title: 'Duplicate' }, id: 'visit-1' })).rejects.toMatchObject(refused('INVALID_INPUT'))
    expect(transaction).not.toHaveBeenCalled()
    expect(emit).not.toHaveBeenCalled()
    expect((await call<PagesSnapshot>('history.list', { profileId: 'default' })).pages).toEqual([{ ...page, id: 'visit-1' }])
  })

  it('deletes profiles and clears history without the empty record writes the store rejects', async () => {
    const { call, api } = fixture(), transaction = api.data.transaction.bind(api.data)
    vi.spyOn(api.data, 'transaction').mockImplementation(async (operations, options) => {
      if (operations.some(operation => (operation.operation === 'insert' || operation.operation === 'upsert') && Array.isArray(operation.values) && !operation.values.length)) throw Object.assign(new Error('Invalid records'), { code: 'validation-failed', retryable: false, outcomeUnknown: false })
      return transaction(operations, options)
    })
    const page = { url: 'https://forest.example', title: 'Forest', ts: 1 }
    expect(await call<PagesSnapshot>('history.clear', { profileId: 'default', expectedRevision: (await call<PagesSnapshot>('history.list', { profileId: 'default' })).revision })).toMatchObject({ pages: [] })
    await call('history.append', { profileId: 'default', page, id: 'visit-1' })
    const cleared = await call<PagesSnapshot>('history.clear', { profileId: 'default', expectedRevision: (await call<PagesSnapshot>('history.list', { profileId: 'default' })).revision })
    expect(cleared.pages).toEqual([])
    expect((await api.data.dataset('visits').query({})).rows).toEqual([])
    const initial = await call('profiles.list', {}), created = await call('profiles.create', { name: 'Fixture', expected: initial.revisions })
    const id = created.profiles.find(value => value.name === 'Fixture')!.id
    await call('history.append', { profileId: id, page, id: 'visit-2' })
    const deleted = await call('profiles.delete', { id, expected: (await call('profiles.list', {})).revisions })
    expect(deleted.browserCleanupDeferred).toEqual([id])
    expect((await call('profiles.list', {})).profiles.map(value => value.id)).toEqual(initial.profiles.map(value => value.id))
    expect((await api.data.dataset('visits').query({})).rows).toEqual([])
  })

  it('reports store refusals that rolled back as not-applied and keeps unknown store outcomes unknown', async () => {
    const { call, api } = fixture(), initial = await call('profiles.list', {}), transaction = vi.spyOn(api.data, 'transaction')
    transaction.mockRejectedValueOnce(Object.assign(new Error('Dataset revision changed'), { code: 'conflict', retryable: false, outcomeUnknown: false }))
    await expect(call('profiles.patch', { id: 'default', patch: { name: 'Raced' }, expected: initial.revisions })).rejects.toMatchObject({ code: 'REVISION_CONFLICT', outcome: 'not-applied', retryable: false })
    transaction.mockRejectedValueOnce(Object.assign(new Error('Invalid records'), { code: 'validation-failed', retryable: false, outcomeUnknown: false }))
    await expect(call('history.append', { profileId: 'default', page: { url: 'https://forest.example', title: 'Forest', ts: 1 }, id: 'visit-1' })).rejects.toMatchObject({ code: 'validation-failed', outcome: 'not-applied' })
    transaction.mockRejectedValueOnce(Object.assign(new Error('Store closed during commit'), { code: 'store-unavailable', retryable: false, outcomeUnknown: true }))
    const unknown = await call('profiles.patch', { id: 'default', patch: { name: 'Unknown' }, expected: initial.revisions }).catch((error: unknown) => error)
    expect(unknown).toMatchObject({ code: 'store-unavailable', outcomeUnknown: true })
    expect(unknown).not.toHaveProperty('outcome')
  })

  it('appends session history from cached profiles and re-reads them once after another owner changed them', async () => {
    const { api } = createMockValleyApi(), rpc = { emit: vi.fn() }
    const session = createDataOwner({ data: api.data, rpc }, undefined, true), other = createDataOwner({ data: api.data, rpc })
    const page = { url: 'https://forest.example', title: 'Forest', ts: 1 }
    const initial = await session['profiles.list']({})
    const changed = await other['profiles.set']({ profiles: initial.profiles, expected: initial.revisions })
    const reads = vi.spyOn(api.data, 'dataset'), transaction = vi.spyOn(api.data, 'transaction')
    expect(await session['history.append']({ profileId: 'default', page, id: 'visit-1' })).toEqual({ recorded: true })
    expect([reads.mock.calls.length, transaction.mock.calls.length]).toEqual([2, 2])
    expect(await session['history.append']({ profileId: 'default', page: { ...page, ts: 2 }, id: 'visit-2' })).toEqual({ recorded: true })
    expect([reads.mock.calls.length, transaction.mock.calls.length]).toEqual([2, 3])
    const created = await other['profiles.create']({ name: 'Moss', expected: changed.revisions })
    const moss = created.profiles.find(value => value.name === 'Moss')!.id
    await session['history.append']({ profileId: moss, page, id: 'visit-3' })
    await other['profiles.delete']({ id: moss, expected: created.revisions })
    await expect(session['history.append']({ profileId: moss, page: { ...page, ts: 3 }, id: 'visit-4' })).rejects.toMatchObject({ code: 'TARGET_NOT_FOUND' })
    expect((await api.data.dataset('visits').query({})).rows.map(row => row.id)).toEqual(['visit-1', 'visit-2'])
  })

  it('stores nested folders with their pages per list and refuses folders that do not form a tree', async () => {
    const { call, api } = fixture()
    const listed = await call<SavedSnapshot>('saved.list', { profileId: 'default', kind: 'favorite' })
    expect(listed).toMatchObject({ pages: [], folders: [] })
    const folders = [{ id: 'work', name: 'Work' }, { id: 'docs', name: 'Docs', parentId: 'work' }, { id: 'deep', name: 'Deep', parentId: 'docs' }]
    const pages = [{ url: 'https://a.example', title: 'A', ts: 1, folderId: 'deep' }, { url: 'https://b.example', title: 'B', ts: 2 }]
    const saved = await call<SavedSnapshot>('saved.set', { profileId: 'default', kind: 'favorite', pages, folders, expectedRevision: listed.revision })
    expect(await call<SavedSnapshot>('saved.list', { profileId: 'default', kind: 'favorite' })).toEqual({ pages, folders, revision: saved.revision })
    expect(await call<SavedSnapshot>('saved.list', { profileId: 'default', kind: 'reading' })).toMatchObject({ pages: [], folders: [] })
    const broken = [
      { folders: [{ id: 'x', name: 'X', parentId: 'y' }, { id: 'y', name: 'Y', parentId: 'x' }], pages: [] },
      { folders: [{ id: 'x', name: 'X', parentId: 'missing' }], pages: [] },
      { folders: [{ id: 'x', name: 'X' }, { id: 'x', name: 'Again' }], pages: [] },
      { folders: [], pages: [{ url: 'https://a.example', title: 'A', ts: 1, folderId: 'missing' }] }
    ]
    for (const input of broken) await expect(call('saved.set', { profileId: 'default', kind: 'favorite', ...input, expectedRevision: saved.revision })).rejects.toMatchObject({ code: 'INVALID_INPUT', outcome: 'not-applied' })
    const kept = await call<SavedSnapshot>('saved.set', { profileId: 'default', kind: 'favorite', pages: [pages[1]], expectedRevision: saved.revision })
    expect(kept.folders).toEqual(folders)
    expect((await call<SavedSnapshot>('saved.list', { profileId: 'default', kind: 'favorite' })).folders).toEqual(folders)
    const initial = await call('profiles.list', {}), created = await call('profiles.create', { name: 'Fixture', expected: initial.revisions })
    const id = created.profiles.find(value => value.name === 'Fixture')!.id
    const empty = await call<SavedSnapshot>('saved.list', { profileId: id, kind: 'reading' })
    await call('saved.set', { profileId: id, kind: 'reading', pages: [], folders: [{ id: 'later', name: 'Later' }], expectedRevision: empty.revision })
    await call('profiles.delete', { id, expected: (await call('profiles.list', {})).revisions })
    expect((await api.data.dataset('saved_folders').query({})).rows.map(row => row.id).sort()).toEqual(['deep', 'docs', 'work'])
  })

  it('deletes single visits and whole visit groups by record ID', async () => {
    const { call } = fixture(), page = { url: 'https://forest.example', title: 'Forest', ts: 1 }
    for (const [index, id] of ['v1', 'v2', 'v3'].entries()) await call('history.append', { profileId: 'default', page: { ...page, ts: index + 1 }, id })
    expect(await call('history.delete', { profileId: 'default', ids: ['v2'] })).toEqual({ deleted: 1 })
    expect((await call<PagesSnapshot>('history.list', { profileId: 'default' })).pages.map(value => value.id)).toEqual(['v3', 'v1'])
    expect(await call('history.delete', { profileId: 'default', ids: ['v1', 'v3', 'missing'] })).toEqual({ deleted: 2 })
    expect(await call('history.delete', { profileId: 'default', ids: ['gone'] })).toEqual({ deleted: 0 })
    expect((await call<PagesSnapshot>('history.list', { profileId: 'default' })).pages).toEqual([])
    await expect(call('history.delete', { profileId: 'incognito', ids: ['v1'] })).rejects.toMatchObject({ code: 'ACTION_UNAVAILABLE' })
    await expect(call('history.delete', { profileId: 'default', ids: [] })).rejects.toMatchObject({ code: 'INVALID_INPUT' })
  })

  it('cancels after owner reads before a durable mutation', async () => {
    const { call, api, controller, emit } = fixture(), initial = await call('profiles.list', {})
    const dataset = api.data.dataset.bind(api.data), transaction = vi.spyOn(api.data, 'transaction')
    vi.spyOn(api.data, 'dataset').mockImplementation(id => {
      const value = dataset(id)
      return { ...value, query: async input => { const result = await value.query(input); controller.abort(new Error('Cancelled')); return result } }
    })
    await expect(call('profiles.patch', { id: 'default', patch: { name: 'Changed' }, expected: initial.revisions })).rejects.toThrow('Cancelled')
    expect(transaction).not.toHaveBeenCalled()
    expect(emit).not.toHaveBeenCalled()
  })
})
