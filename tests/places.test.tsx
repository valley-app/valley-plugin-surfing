import * as React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { checkPluginPlaces, pluginHeaderBar } from '@valley/plugin-testkit'
import { PLACE_GONE, PLUGIN_SURFACE_V1, type PluginSurfaceProvider } from '@valley/plugin-sdk'
import { register } from '../src/index'
import config from '../config.json'
import { INCOGNITO_PROFILE_ID, newProfileId, profilePartitions } from '../src/profiles'
import { getStore } from '../src/store'
import { readSurfingFileBookmark } from '../src/workspaceDetails'
import { createMockValleyApi, viewOf } from './mock'

const disposers: Array<() => Promise<void>> = []
afterEach(async () => { cleanup(); for (const dispose of disposers.splice(0)) await dispose(); vi.restoreAllMocks() })

async function setup(options: Parameters<typeof createMockValleyApi>[0] = {}) {
  const mock = createMockValleyApi(options)
  disposers.push(register(mock.api))
  const store = getStore()!
  await store.loadConfig()
  const surface = mock.api.interop.extensions.providers(PLUGIN_SURFACE_V1).find(({ extension }) => extension.surface === 'main_workspace')!.extension as PluginSurfaceProvider
  /** The page a guest of this tab stands on, as the browser driver reports it. */
  const report = (id: string, url: string, type: 'ready' | 'navigate' | 'load' = 'navigate') => {
    const event = { type, guestId: `guest-${id}`, url, audible: false } as const
    if (type === 'ready') store.readyGuest(id, event)
    else store.guestEvent(id, event)
  }
  const visits = async () => (await store.readHistory('default')).map((visit) => visit.url)
  return { ...mock, store, surface, report, visits }
}

describe('a website tab in Valley’s Back and Forward', () => {
  it('is one step, which showPlace shows again without opening a tab or writing a visit', async () => {
    const { api, store, surface } = await setup()
    const id = store.openTab('https://forest.example/', 'default')
    const keys = await checkPluginPlaces(surface, {
      instanceId: id,
      visit: [() => store.navigate(id, 'https://forest.example/moss'), () => store.navigate(id, 'https://forest.example/fern')],
      untouched: () => vi.mocked(api.workspace.openMainTab).mock.calls.length + vi.mocked(api.workspace.openFile).mock.calls.length + store.getSnapshot().history.length
    })
    expect(keys).toEqual(['website', 'website'])
    expect(store.getTab(id)).toMatchObject({ url: 'https://forest.example/moss' })
  })

  it('goes back within the website first', async () => {
    const { store, surface, report } = await setup()
    const id = store.openTab('https://forest.example/', 'default')
    report(id, 'https://forest.example/', 'ready')
    store.guestEvent(id, { type: 'navigate', guestId: `guest-${id}`, url: 'https://forest.example/moss', canGoBack: true, canGoForward: false })
    const back = vi.spyOn(store, 'goBack')
    const { navigation } = surface.getSnapshot(id)
    expect(navigation).toMatchObject({ canGoBack: true, canGoForward: false })
    navigation!.goBack()
    expect(back).toHaveBeenCalledWith(id)
  })

  it('refuses a place that is gone: a deleted or private profile, or an address of another kind', async () => {
    const { store, surface } = await setup()
    const id = store.openTab('https://forest.example/', 'default')
    for (const state of [{ profileId: 'deleted', url: 'https://forest.example/' }, { profileId: INCOGNITO_PROFILE_ID, url: 'https://forest.example/' }, { profileId: 'default', url: 'file:///tmp/page.html' }, { path: 'Capture.har' }]) {
      await expect(surface.showPlace!(state, id)).rejects.toMatchObject({ code: PLACE_GONE })
    }
    expect(store.getTab(id)?.url).toBe('https://forest.example/')
  })

  it('does not call a place gone while the profiles are still loading, so Back can be tried again', async () => {
    const mock = createMockValleyApi()
    const call = mock.api.backend.call
    mock.api.backend.call = ((method: string, input: unknown) => method === 'data.profiles.list' ? new Promise(() => {}) : call(method, input)) as typeof call
    void register(mock.api)
    const surface = mock.api.interop.extensions.providers(PLUGIN_SURFACE_V1).find(({ extension }) => extension.surface === 'main_workspace')!.extension as PluginSurfaceProvider
    const refusal = await surface.showPlace!({ profileId: 'default', url: 'https://forest.example/' }, 'tab').then(() => null, (error: Error & { code?: unknown }) => error)
    expect(refusal).toBeInstanceOf(Error)
    expect(refusal!.code).not.toBe(PLACE_GONE)
  })

  it('leaves the mouse’s Back and Forward to Valley', async () => {
    const { api, store, report } = await setup()
    const id = store.openTab('https://forest.example/', 'default')
    report(id, 'https://forest.example/', 'ready')
    store.guestEvent(id, { type: 'command', guestId: `guest-${id}`, command: 'browser-backward' })
    store.guestEvent(id, { type: 'command', guestId: `guest-${id}`, command: 'browser-forward' })
    expect(api.workspace.goBack).toHaveBeenCalledOnce()
    expect(api.workspace.goForward).toHaveBeenCalledOnce()
  })
})

describe('the Timeline', () => {
  it('takes no visit from a tab Valley puts back, with its redirects, and the next page again', async () => {
    const { store, surface, report, visits } = await setup()
    await surface.restore({ profileId: 'default', url: 'https://forest.example', title: 'Forest' }, 'put-back', { background: true })
    report('put-back', 'https://forest.example/', 'ready')
    report('put-back', 'https://forest.example/en/', 'navigate')
    report('put-back', 'https://forest.example/en/', 'load')
    expect(await visits()).toEqual([])
    report('put-back', 'https://forest.example/en/moss')
    expect(await visits()).toEqual(['https://forest.example/en/moss'])
    await surface.showPlace!({ profileId: 'default', url: 'https://meadow.example/' }, 'put-back')
    report('put-back', 'https://meadow.example/start')
    expect(await visits()).toEqual(['https://forest.example/en/moss'])
    expect(store.getTab('put-back')?.url).toBe('https://meadow.example/start')
  })

  it('takes a visit from a bookmark a person opens', async () => {
    const { surface, report, visits } = await setup()
    await surface.restore({ profileId: 'default', url: 'https://forest.example', title: 'Forest' }, 'bookmark')
    report('bookmark', 'https://forest.example/en/', 'ready')
    expect(await visits()).toEqual(['https://forest.example/en/'])
  })

  it('takes an address a person enters or opens once, also when the website shows exactly that one', async () => {
    const { store, surface, report, visits } = await setup()
    const titles = async () => (await store.readHistory('default')).map(({ url, title }) => [url, title])
    const id = store.openTab('https://forest.example/', 'default')
    report(id, 'https://forest.example/', 'ready')
    store.setTitle(id, 'Forest')
    report(id, 'https://forest.example/', 'load')
    expect(await titles()).toEqual([['https://forest.example/', 'Forest']])
    store.navigate(id, 'https://forest.example/moss')
    report(id, 'https://forest.example/moss')
    store.setTitle(id, 'Moss')
    store.reload(id)
    report(id, 'https://forest.example/moss')
    report(id, 'https://forest.example/moss', 'load')
    expect(await titles()).toEqual([['https://forest.example/moss', 'Moss'], ['https://forest.example/', 'Forest']])
    await surface.restore({ profileId: 'default', url: 'https://meadow.example/', title: 'Meadow' }, 'bookmark')
    report('bookmark', 'https://meadow.example/', 'ready')
    expect((await titles())[0]).toEqual(['https://meadow.example/', 'Meadow'])
    await surface.restore({ profileId: 'default', url: 'https://river.example/', title: 'River' }, 'put-back', { background: true })
    report('put-back', 'https://river.example/', 'ready')
    report('put-back', 'https://river.example/', 'load')
    report('put-back', 'https://river.example/', 'navigate')
    expect(await visits()).toHaveLength(3)
  })
})

describe('the session of a profile', () => {
  it('keeps the name it had before the plugin’s id changed, so its logins stay', () => {
    const prefixes = config.permissions.browser.legacyPartitionPrefixes
    for (const id of ['default', INCOGNITO_PROFILE_ID, newProfileId()]) for (const partition of profilePartitions(id)) {
      expect(prefixes.some((prefix) => partition.replace('persist:', '').startsWith(prefix)), partition).toBe(true)
    }
  })
})

describe('a saved file view', () => {
  it.each(['Links/Forest.url', 'Archive/Forest.mhtml', 'Archive/Forest.mht', 'Archive/Forest.har'])('puts the state of %s back without opening it, and opens it for a person', async (path) => {
    const { api, surface } = await setup({ files: { [path]: '' } })
    vi.spyOn(api.realm, 'fileInfo').mockResolvedValue({} as never)
    const selected = JSON.stringify(['2026-09-30T12:00:00Z', 'GET', 'https://example.test/canopy'])
    const state = { path, search: 'canopy', page: 2, selected }
    await surface.restore(state, path, { background: true })
    await surface.restore(state, undefined, { background: true })
    expect(api.workspace.openFile).not.toHaveBeenCalled()
    expect(api.workspace.openMainTab).not.toHaveBeenCalled()
    expect(readSurfingFileBookmark(api, path)).toMatchObject({ search: 'canopy', page: 2, selected })
    expect(surface.getSnapshot(path)).toMatchObject({ filePath: path, item: { id: selected, state } })
    await surface.restore(state)
    expect(vi.mocked(api.workspace.openFile).mock.calls).toEqual([[path]])
  })

  it('refuses a file that is gone', async () => {
    const { api, surface } = await setup()
    vi.spyOn(api.realm, 'fileInfo').mockResolvedValue(null as never)
    await expect(surface.restore({ path: 'Gone.har', search: '', page: 0, selected: null }, undefined, { background: true })).rejects.toThrow()
  })
})

describe('a private page', () => {
  it('leaves nothing of its address where Valley keeps or shares it', async () => {
    const { api, store, surface, readPublished } = await setup()
    const work = store.addProfile('Quiet')
    await store.flushProfiles()
    await store.patchProfileSettings(work, { private: true })
    for (const profileId of [INCOGNITO_PROFILE_ID, work]) {
      const id = store.openTab('https://hidden.example/secret', profileId)
      store.setTitle(id, 'Secret title')
      const page = render(React.createElement(viewOf('page'), { instanceId: id }))
      await waitFor(() => expect(readPublished('footer', 'page')).toMatchObject({ items: { connection: expect.anything() } }))
      const { title, view, item, place } = surface.getSnapshot(id)
      expect(place).toMatchObject({ key: 'website', saved: false, state: { profileId } })
      expect(item).toBeUndefined()
      const kept = JSON.stringify([title, view, place, ...['page', 'footer', 'website', 'profile'].map((value) => readPublished(value, 'page'))])
      expect(kept).not.toMatch(/hidden\.example|secret/i)
      page.unmount()
    }
    expect(JSON.stringify(vi.mocked(api.workspace.setMainTabTitle).mock.calls)).not.toMatch(/hidden\.example|secret/i)
  })
})

describe('an address of another kind', () => {
  it.each(['default', INCOGNITO_PROFILE_ID])('keeps the page of a tab in %s, says why, and hands the browser nothing of it', async (profileId) => {
    const mock = await setup(), { api, store, surface } = mock
    const sources: string[] = []
    api.ui.BrowserGuest = ({ src }: { src: string }) => {
      if (!/^https?:\/\//.test(src)) throw new Error('Browser guest URLs must use HTTP or HTTPS')
      sources.push(src)
      return <div>guest</div>
    }
    const id = store.openTab('https://forest.example/', profileId)
    render(React.createElement(viewOf('page'), { instanceId: id }))
    await screen.findByText('guest')
    const bar = pluginHeaderBar(surface, id)
    await act(async () => { await bar.enter('file:///tmp/page.html') })
    expect(screen.getByRole('alert')).toHaveTextContent('Use an http or https website URL.')
    expect(bar.read().address?.value).toBe('file:///tmp/page.html')
    expect(store.getTab(id)?.url).toBe('https://forest.example/')
    await act(async () => { await bar.enter('forest.example/moss') })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(bar.read().address?.value).toBe('https://forest.example/moss')
    let fresh = ''
    act(() => { fresh = store.openTab('file:///tmp/page.html', profileId) })
    cleanup()
    render(React.createElement(viewOf('page'), { instanceId: fresh }))
    await screen.findByText('guest')
    expect(sources.every((src) => src.startsWith('https://'))).toBe(true)
  })
})
