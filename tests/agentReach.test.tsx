import * as React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { WEB_ACTIVE_CONTEXT_V1, type PluginBackendApi } from '@valley/plugin-sdk'
import * as backend from '../src/backend'
import * as ui from '../src/index'
import { useActiveWebContext } from '../src/hooks'
import { INCOGNITO_PROFILE_ID } from '../src/profiles'
import { getStore } from '../src/store'
import { startHostBackend } from './hostCalls'
import { assertCommandOutput, COMMANDS, createMockValleyApi, revisionOf, runCommand, viewOf } from './mock'

const disposers: Array<() => Promise<void>> = []
afterEach(async () => { cleanup(); for (const dispose of disposers.splice(0)) await dispose(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

const PERSON = ['palette', 'hotkey'] as const, OTHERS = ['agent', 'channel', 'plugin'] as const

/** Four profiles: Default, Incognito, one with Agent off and a private one with Agent on. */
async function setup() {
  const mock = createMockValleyApi()
  disposers.push(ui.register(mock.api))
  const store = getStore()!
  await store.loadConfig()
  const closed = store.addProfile('Closed'), quiet = store.addProfile('Quiet')
  await store.flushProfiles()
  await store.patchProfileSettings(closed, { assistant: false })
  await store.patchProfileSettings(quiet, { private: true })
  return { ...mock, store, closed, quiet }
}

describe('what an agent sees without a question', () => {
  it('lists no Incognito, private or Agent-off tab unless a person asks', async () => {
    const { store, closed, quiet } = await setup()
    const open = store.openTab('https://open.example/', 'default')
    const hidden = [store.openTab('https://incognito.example/', INCOGNITO_PROFILE_ID), store.openTab('https://closed.example/', closed), store.openTab('https://quiet.example/', quiet)]
    const listed = async (caller: 'agent' | 'channel' | 'plugin' | 'palette' | 'hotkey') => (await runCommand('list', {}, { caller }) as { tabs: { instanceId: string }[] }).tabs.map(({ instanceId }) => instanceId)
    for (const caller of OTHERS) expect(await listed(caller), caller).toEqual([open])
    for (const caller of PERSON) expect((await listed(caller)).sort(), caller).toEqual([open, ...hidden].sort())
  })

  it('reads the Timeline and the saved pages of no profile whose Agent switch is off', async () => {
    const { api, store, closed } = await setup()
    const url = 'https://closed.example/secret'
    await store.addToReadingList(closed, { url, title: 'Secret', ts: 1 })
    for (const id of ['read-history', 'list-saved-pages']) {
      for (const caller of OTHERS) await expect(runCommand(id, { profileId: closed }, { caller }), `${id} ${caller}`).rejects.toMatchObject({ code: 'ACTION_UNAVAILABLE', outcome: 'not-applied', message: expect.stringContaining('“Closed”') })
      for (const caller of PERSON) assertCommandOutput(id, await runCommand(id, { profileId: closed }, { caller }))
      assertCommandOutput(id, await runCommand(id, { profileId: 'default' }))
    }
    expect(JSON.stringify(await runCommand('list-saved-pages', { profileId: closed }, { caller: 'palette' }))).toContain(url)

    // A backend command is not told who calls it, so it refuses everybody.
    const { run } = startHostBackend(backend, COMMANDS, { ...api, services: { emit: () => {} }, rpc: { emit: () => {} } } as unknown as PluginBackendApi)
    for (const [id, input] of [['history.list', {}], ['saved.list', { kind: 'reading' }]] as const) {
      await expect(run(id, { profileId: closed, ...input }), id).rejects.toMatchObject({ code: 'ACTION_UNAVAILABLE', outcome: 'not-applied' })
      assertCommandOutput(id, await run(id, { profileId: 'default', ...input }))
    }
    // Surfing's own sidebar still reads them.
    await expect(api.backend.call('data.saved.list', { profileId: closed, kind: 'reading' })).resolves.toMatchObject({ pages: [{ url }] })
  })

  it('shows nothing of such a profile in the preview of a change either', async () => {
    const { api, closed } = await setup()
    const page = { url: 'https://closed.example/secret', title: 'Secret title', ts: 1 }, refusal = { code: 'ACTION_UNAVAILABLE', outcome: 'not-applied' }
    const { revision } = startHostBackend(backend, COMMANDS, { ...api, services: { emit: () => {} }, rpc: { emit: () => {} } } as unknown as PluginBackendApi)
    for (const profileId of [closed, 'default']) await api.backend.call('data.history.append', { profileId, page, id: `visit-${profileId}` })
    const visit = (profileId: string) => ({ profileId, id: `visit-${profileId}` })
    const backendChanges = [['history.retitle', (profileId: string) => ({ ...visit(profileId), title: 'New' })], ['history.delete', (profileId: string) => ({ profileId, ids: [visit(profileId).id] })], ['history.append', (profileId: string) => ({ ...visit(profileId), page })]] as const
    for (const [id, input] of backendChanges) {
      await expect(revision(id, input(closed)), id).rejects.toMatchObject(refusal)
      expect(await revision(id, input('default')), id).toEqual([['visit-default', 'Secret title']])
    }
    const saved = { kind: 'reading', url: page.url }
    for (const [id, input] of [['clear-history', {}], ['save-page', saved], ['remove-page', saved]] as const) {
      await expect(revisionOf(id, { profileId: closed, ...input }), id).rejects.toMatchObject({ ...refusal, message: expect.stringContaining('“Closed”') })
      await expect(revisionOf(id, { profileId: 'default', ...input }), id).resolves.toBeDefined()
    }
  })

  it('changes no page of such a profile, also where Valley runs a change without asking first', async () => {
    const { api, store, closed } = await setup()
    const url = 'https://closed.example/secret', page = { url, title: 'Secret title', ts: 1 }, refusal = { code: 'ACTION_UNAVAILABLE', outcome: 'not-applied' }
    const { run, revision } = startHostBackend(backend, COMMANDS, { ...api, services: { emit: () => {} }, rpc: { emit: () => {} } } as unknown as PluginBackendApi)
    const kept = async (profileId: string) => ({
      visits: await api.backend.call<{ revision: number; pages: unknown[] }>('data.history.list', { profileId }),
      saved: await api.backend.call<{ revision: number; pages: unknown[] }>('data.saved.list', { profileId, kind: 'reading' })
    })
    for (const profileId of [closed, 'default']) {
      await store.addToReadingList(profileId, page)
      await api.backend.call('data.history.append', { profileId, page, id: `visit-${profileId}` })
      await store.readHistory(profileId)
    }
    const before = await kept(closed)
    expect([before.visits.pages.length, before.saved.pages.length]).toEqual([1, 1])
    const answers: Record<string, unknown> = {}
    const answer = async (name: string, call: Promise<unknown>) => { answers[name] = await call.then(() => 'done', ({ code, outcome }: typeof refusal) => ({ code, outcome })) }
    const changes = [
      ['history.retitle', (profileId: string) => ({ profileId, id: `visit-${profileId}`, title: 'New' })],
      ['history.append', (profileId: string) => ({ profileId, id: `added-${profileId}`, page })],
      ['history.delete', (profileId: string) => ({ profileId, ids: [`visit-${profileId}`] })],
      ['history.clear', (profileId: string, { visits }: typeof before) => ({ profileId, expectedRevision: visits.revision })],
      ['saved.set', (profileId: string, { saved }: typeof before) => ({ profileId, kind: 'reading', pages: [], expectedRevision: saved.revision })]
    ] as const
    for (const [id, input] of changes) await answer(`${id}, preview`, revision(id, input(closed, before)))
    const saving = { kind: 'reading', url: 'https://closed.example/added' }, removing = { kind: 'reading', url }
    for (const [id, input] of [['save-page', saving], ['remove-page', removing], ['clear-history', {}]] as const) {
      for (const caller of OTHERS) await answer(`${id}, ${caller}`, runCommand(id, { profileId: closed, ...input }, { caller }))
    }
    for (const [id, input] of changes) await answer(id, run(id, input(closed, await kept(closed))))
    expect(answers).toEqual(Object.fromEntries(Object.keys(answers).map((name) => [name, refusal])))
    expect(await kept(closed)).toEqual(before)
    // The same changes go through where Agent is on.
    for (const [id, input] of changes) await run(id, input('default', await kept('default')))
    expect(await kept('default')).toMatchObject({ visits: { pages: [] }, saved: { pages: [] } })
  })
})

describe('a private profile that is the active one', () => {
  it('opens its tabs without their address in the title, which Valley writes to disk', async () => {
    const { api, store, quiet } = await setup()
    const url = 'https://hidden.example/secret', calls = vi.mocked(api.workspace.openMainTab).mock.calls
    await store.toggleFavorite(quiet, { url, title: 'Secret title', ts: 1 })
    store.setActiveProfile(quiet)
    calls.length = 0
    await runCommand('open', { url })
    await runCommand('browser-open-tab', { url, profile: quiet })
    await ui.openWebsite({ args: [{ url, title: 'Secret title', newTab: true }] })
    await vi.mocked(api.links.register).mock.calls.find(([entry]) => entry.id === 'browse')![0].open({ category: 'website', value: url })
    store.openAgentTab(url)
    store.openUrl(url, 'Secret title')
    vi.stubGlobal('IntersectionObserver', class { observe(): void {} disconnect(): void {} })
    const block = render(<ui.WebsiteBlockView surfaceId="block" code={url} context={null} />)
    fireEvent.click(screen.getByRole('button', { name: 'Open in tab' }))
    block.unmount()
    expect(calls.length).toBe(7)
    render(React.createElement(viewOf('panel')))
    fireEvent.click((await screen.findAllByRole('button')).find((button) => button.classList.contains('web-list-open'))!)
    expect(calls.length).toBe(8)
    expect(JSON.stringify(calls)).not.toMatch(/hidden\.example|secret/i)
    expect(calls.map(([options]) => options?.title)).toEqual(Array(8).fill('Private tab'))
  })

  it('tells other plugins of no page, and still its own sidebar', async () => {
    const { api, store, quiet } = await setup()
    const seen: unknown[] = [], own: unknown[] = []
    disposers.push(async () => off())
    const off = api.interop.state.subscribe(WEB_ACTIVE_CONTEXT_V1, () => seen.push(api.interop.state.get(WEB_ACTIVE_CONTEXT_V1)))
    const Own = () => { own.push(useActiveWebContext()?.instanceId ?? null); return null }
    render(<Own />)
    const open = store.openTab('https://open.example/', 'default')
    const shown = render(React.createElement(viewOf('page'), { instanceId: open }))
    expect(api.interop.state.get(WEB_ACTIVE_CONTEXT_V1)).toMatchObject({ url: 'https://open.example/' })
    shown.unmount()
    for (const profileId of [INCOGNITO_PROFILE_ID, quiet]) {
      const id = store.openTab('https://hidden.example/secret', profileId)
      store.setTitle(id, 'Secret title')
      const page = render(React.createElement(viewOf('page'), { instanceId: id }))
      expect(api.interop.state.get(WEB_ACTIVE_CONTEXT_V1)).toBeNull()
      expect(own.at(-1)).toBe(id)
      page.unmount()
      expect(own.at(-1)).toBeNull()
    }
    expect(JSON.stringify(seen)).not.toMatch(/hidden\.example|secret/i)
  })
})
