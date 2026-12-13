import { afterEach, describe, expect, it, vi } from 'vitest'
import * as React from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMockValleyApi } from './mock'
import { register } from '../src/index'
import { registerWebCommands } from '../src/commands'
import { createWebFetcher } from '../src/webFetch'
import { initRuntime } from '../src/runtime'
import { createStore, disposeStore, getStore, toUrl, WebStore } from '../src/store'
import { clearWebContext, publishWebContext, requestWebNoteFromSelection } from '../src/webContext'
import {
  TEXT_SELECTION_ACTION_V1,
  METADATA_PANEL_SEGMENT_V1,
  PLUGIN_SURFACE_V1,
  WEB_ACTIVE_CONTEXT_V1,
  WEB_NAVIGATOR_V1,
  type MainWorkspaceViewProps
} from '@valley/plugin-sdk'
import {
  DEFAULT_SETTINGS,
  INCOGNITO_PROFILE_ID,
  normalizeProfile,
  normalizeSavedPage,
  normalizeSettings,
  partitionFor,
  searchUrl
} from '../src/profiles'

const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

describe('toUrl (address-bar URL vs query)', () => {
  it('passes a full URL through unchanged', () => {
    expect(toUrl('https://example.com/path?q=1')).toBe('https://example.com/path?q=1')
    expect(toUrl('  http://localhost:3000/x ')).toBe('http://localhost:3000/x')
  })

  it('https-prefixes a bare domain', () => {
    expect(toUrl('example.com')).toBe('https://example.com')
    expect(toUrl('sub.example.co.uk/page')).toBe('https://sub.example.co.uk/page')
  })

  it('sends a plain query to the configured search engine', () => {
    expect(toUrl('fox habitat')).toBe(searchUrl('google', 'fox habitat'))
    expect(toUrl('fox habitat', 'duckduckgo')).toBe(searchUrl('duckduckgo', 'fox habitat'))
    expect(toUrl('fox habitat')).toMatch(/^https:\/\//)
  })

  it('returns empty for blank input', () => {
    expect(toUrl('   ')).toBe('')
  })
})

describe('web plugin', () => {
  it('renders fixed browser profile facts as Markdown rows, without disabled inputs', async () => {
    const { api } = createMockValleyApi({ manifest: { id: 'surfing' } })
    const dispose = register(api)
    try {
      const segment = api.interop.extensions.providers(METADATA_PANEL_SEGMENT_V1)
        .find((provider) => provider.extension.id === 'surfing.profileProperties')!.extension
      const subject = { pluginId: 'surfing', surface: 'main_workspace' as const, view: { profileId: INCOGNITO_PROFILE_ID } }
      const { container } = render(React.createElement(React.Fragment, null, segment.render({ relPath: '', kind: 'unsupported', subject })))
      expect(await screen.findByText(INCOGNITO_PROFILE_ID, { selector: 'dd' })).toHaveClass('props-info-value')
      expect([...container.querySelectorAll('.props-info-key')].map((element) => element.textContent)).toEqual(['Profile', 'Private', 'Agent'])
      expect([...container.querySelectorAll('.props-info-value')].map((element) => element.textContent)).toEqual([INCOGNITO_PROFILE_ID, 'common.yes', 'common.no'])
      expect(container.querySelectorAll('.props-info-row')).toHaveLength(3)
      expect(container.querySelector('input, button, select')).not.toBeInTheDocument()
    } finally { cleanup(); dispose() }
  })

  it('labels a Surfing tab opened without an instance id (New Tab) with its page title', async () => {
    const { api } = createMockValleyApi({ manifest: { id: 'surfing' } })
    const dispose = register(api)
    try {
      const surface = api.interop.extensions.providers(PLUGIN_SURFACE_V1).find((provider) => provider.extension.surface === 'main_workspace')!.extension
      await surface.restore({ profileId: 'default', url: 'https://example.test/meadow', title: 'Meadow' }, undefined, { background: true })
      expect(api.workspace.setMainTabTitle).toHaveBeenLastCalledWith('Meadow')
      await surface.restore({ profileId: 'default', url: 'https://example.test/forest', title: 'Forest' }, 'saved-tab', { background: true })
      expect(api.workspace.setMainTabTitle).toHaveBeenLastCalledWith('Forest', 'saved-tab')
    } finally { dispose() }
  })

  it('restores explicit page and profile targets without focus, preserves private URLs, and returns structured browser results', async () => {
    const { api } = createMockValleyApi({ manifest: { id: 'surfing' } })
    const dispose = register(api)
    const store = getStore()!
    const surface = api.interop.extensions.providers(PLUGIN_SURFACE_V1).find((provider) => provider.extension.surface === 'main_workspace')!.extension
    await surface.restore({ profileId: 'default', url: 'https://example.test/forest', title: 'Forest' }, 'saved-tab', { background: true })
    expect(store.getTab('saved-tab')).toMatchObject({ profileId: 'default', url: 'https://example.test/forest', title: 'Forest' })
    expect(api.workspace.openMainTab).not.toHaveBeenCalled()
    const snapshot = surface.getSnapshot('saved-tab')
    expect(snapshot?.item?.state).toMatchObject({ url: 'https://example.test/forest', profileId: 'default' })
    expect(snapshot?.bookmark).toMatchObject({ itemId: snapshot.item?.id, state: { url: 'https://example.test/forest', profileId: 'default' } })
    expect(snapshot?.actions?.map((action) => [action.id, action.label])).toEqual([['favorite', 'Add to Favorites'], ['reading-list', 'Add page to Reading list']])
    await snapshot?.actions?.[1].onSelect?.({ newTab: false })
    expect(store.getSnapshot().readingList.map((page) => page.url)).toContain('https://example.test/forest')
    await snapshot?.actions?.[0].onSelect?.({ newTab: false })
    expect(store.isFavorite('default', 'https://example.test/forest')).toBe(true)
    expect(surface.getSnapshot('saved-tab')?.actions?.[0]).toMatchObject({ id: 'favorite', label: 'Remove from Favorites' })
    await expect(surface.restore({ profileId: 'deleted', url: 'https://example.test/forest' }, 'saved-tab')).rejects.toThrow('no longer exists')
    expect(store.getTab('saved-tab')?.profileId).toBe('default')
    await surface.restore({ profileId: INCOGNITO_PROFILE_ID, url: 'https://private.example.test/' }, 'private-tab', { background: true })
    store.navigate('private-tab', 'https://private.example.test/')
    expect(surface.getSnapshot('private-tab')?.item).toBeUndefined()
    const opened = await api.commands.executeOwn('browser-open-tab', { url: 'https://example.test/meadow' })
    expect(opened).toMatchObject({ ok: true, value: { instanceId: expect.any(String), url: 'https://example.test/meadow' } })
    expect(await api.commands.executeOwn('browser-list-tabs')).toMatchObject({ ok: true, value: { tabs: expect.any(Array) } })
    expect(await api.commands.executeOwn('browser-close-tab', { instanceId: 'deleted-tab' })).toMatchObject({ ok: false })
    expect(await api.commands.executeOwn('clip', {})).toMatchObject({ ok: false, error: { message: expect.stringContaining('instanceId is required') } })
    dispose()
  })

  it('registers its workspace + panel views via register(api)', () => {
    const { api } = createMockValleyApi()
    const dispose = register(api)
    const keys = (api.registerView as unknown as { mock: { calls: [string, unknown][] } }).mock.calls.map(
      (c) => c[0]
    )
    expect(keys).toContain('surfing.page')
    expect(keys).toContain('surfing.panel')
    dispose()
  })

  it('disposing register clears the session runtime store', () => {
    const { api } = createMockValleyApi()
    const dispose = register(api)
    expect(getStore()).not.toBeNull()
    dispose()
    expect(getStore()).toBeNull()
  })

  it('registers a host new-tab handler that creates a web tab', async () => {
    const { api, newTabHandlers } = createMockValleyApi()
    const dispose = register(api)
    await waitFor(() => expect(newTabHandlers).toHaveLength(1))
    await newTabHandlers[0]!({ paneId: 'pane-right' })
    expect(Object.keys(getStore()!.getSnapshot().tabs)).toHaveLength(1)
    expect(api.workspace.openMainTab).toHaveBeenCalledWith(expect.objectContaining({
      paneId: 'pane-right',
      newTab: true
    }))
    dispose()
    expect(newTabHandlers).toHaveLength(0)
  })

  it('unregisters the website new-tab handler when the General setting is off', async () => {
    const { api, newTabHandlers } = createMockValleyApi()
    const dispose = register(api)
    await waitFor(() => expect(newTabHandlers).toHaveLength(1))
    act(() => getStore()!.setSetting('openWebsiteOnNewTab', false))
    expect(newTabHandlers).toHaveLength(0)
    act(() => getStore()!.setSetting('openWebsiteOnNewTab', true))
    expect(newTabHandlers).toHaveLength(1)
    dispose()
  })

  it('orders Reload, address and a round profile switch that moves the tab to another profile', async () => {
    const { api } = createMockValleyApi()
    const dispose = register(api)
    await tick()
    const store = getStore()!
    store.renameProfile('default', 'Canopy')
    store.setProfileIcon('default', 'leaf')
    const instanceId = store.openTab('example.com', 'default')
    const call = (api.registerView as unknown as { mock: { calls: [string, React.ComponentType<MainWorkspaceViewProps>][] } }).mock.calls
      .find(([id]) => id === 'surfing.page')
    render(React.createElement(call![1], { instanceId, navigation: { setController: vi.fn() } }))
    const profile = screen.getByRole('button', { name: 'Profile: Canopy' })
    expect(profile).toHaveAttribute('aria-haspopup', 'menu')
    const toolbar = profile.closest('.web-toolbar')!
    expect(toolbar.children).toHaveLength(3)
    expect(toolbar.children[0]).toHaveClass('web-nav-group')
    expect(toolbar.children[1]).toHaveClass('web-address')
    expect(toolbar.children[2]).toBe(profile)
    expect(toolbar.querySelector('.web-star')).toBeNull()
    let second = ''
    await act(async () => { second = await store.createProfile('Meadow') })
    const openMenu = vi.spyOn(api.ui, 'openMenu').mockResolvedValue(null)
    fireEvent.click(profile)
    const items = openMenu.mock.calls.at(-1)![0]
    expect(items.map((item) => item.id ?? item.type)).toEqual(['default', second, 'separator', 'edit-profile', 'private'])
    await act(async () => { items.find((item) => item.id === second)!.onSelect!({ newTab: false }) })
    expect(store.getTab(instanceId)).toMatchObject({ profileId: second, url: 'https://example.com' })
    cleanup()
    dispose()
  })

  it('centres the page loader in a fill host on the right-sidebar content background', async () => {
    const { api } = createMockValleyApi()
    const dispose = register(api)
    await tick()
    const instanceId = getStore()!.openTab('example.com', 'default')
    const call = (api.registerView as unknown as { mock: { calls: [string, React.ComponentType<MainWorkspaceViewProps>][] } }).mock.calls
      .find(([id]) => id === 'surfing.page')
    render(React.createElement(call![1], { instanceId, navigation: { setController: vi.fn() } }))
    const loader = screen.getByRole('status', { name: 'Loads when visible…' })
    expect(loader.parentElement).toHaveClass('web-host')
    expect(loader.parentElement).toHaveAttribute('data-plugin-widget-layout', 'fill')
    const css = document.getElementById('notes-web-styles')?.textContent ?? ''
    expect(css).toMatch(/\.web-page \{[^}]*background:var\(--inspector-bg, var\(--container-color-alt\)\);/)
    expect(css).toMatch(/\.web-archive-frame \{[^}]*background:var\(--inspector-bg, var\(--container-color-alt\)\);/)
    cleanup()
    dispose()
  })

  it('uses eyeglasses for the Reading list tab', async () => {
    const { api } = createMockValleyApi()
    const dispose = register(api)
    await tick()
    const call = (api.registerView as unknown as { mock: { calls: [string, React.ComponentType][] } }).mock.calls
      .find(([id]) => id === 'surfing.panel')
    render(React.createElement(call![1]))
    const reading = screen.getByTitle('Reading list')
    expect(reading.querySelectorAll('circle')).toHaveLength(2)
    cleanup()
    dispose()
  })

  it('requires Cancel or Clear confirmation before clearing History', async () => {
    const { api, confirmations } = createMockValleyApi()
    const dispose = register(api)
    await tick()
    const store = getStore()!
    const tab = store.openTab('')
    store.reportUrl(tab, 'https://history.example/')
    await waitFor(() => expect(store.getSnapshot().history).toHaveLength(1))
    const call = (api.registerView as unknown as { mock: { calls: [string, React.ComponentType][] } }).mock.calls
      .find(([id]) => id === 'surfing.panel')
    render(React.createElement(call![1]))
    fireEvent.click(screen.getByTitle('Timeline'))
    const clear = await screen.findByRole('button', { name: 'Clear history' })

    fireEvent.click(clear)
    await waitFor(() => expect(confirmations).toHaveLength(1))
    expect(confirmations[0]).toMatchObject({
      title: 'Clear history?',
      actions: [
        { label: 'Cancel', value: 'cancel', variant: 'ghost' },
        { label: 'Clear', value: 'clear', variant: 'danger' }
      ]
    })
    expect(store.getSnapshot().history).toHaveLength(1)

    ;(api.ui.confirm as ReturnType<typeof vi.fn>).mockResolvedValueOnce('clear')
    fireEvent.click(clear)
    await waitFor(() => expect(store.getSnapshot().history).toHaveLength(0))
    cleanup()
    dispose()
  })

  it('provides separate Profile and Website metadata tabs', async () => {
    const { api } = createMockValleyApi({ manifest: { id: 'surfing' } })
    const dispose = register(api)
    await tick()
    const store = getStore()!
    const instanceId = store.openTab('example.com', 'default')
    store.restoreTab(instanceId, {
      url: 'https://example.com/',
      title: 'Example',
      profileId: 'default',
      metadata: {
        description: 'A useful example page.',
        image: 'https://example.com/share.jpg',
        siteName: 'Example site',
        icon: 'https://example.com/favicon.ico',
        canonical: 'https://example.com/canonical',
        language: 'en-CH',
        keywords: 'notes, examples',
        published: '2024-03-05'
      }
    })
    const subject = {
      pluginId: 'surfing',
      surface: 'main_workspace' as const,
      instanceId: 'stale-instance',
      view: { profileId: 'default' },
      item: { id: 'page', title: 'Example', state: { profileId: 'default', url: 'https://example.com/' } }
    }
    const segments = api.interop.extensions.providers(METADATA_PANEL_SEGMENT_V1).map((provider) => provider.extension)
    expect(segments.map((segment) => ({ id: segment.id, icon: segment.icon }))).toEqual([
      { id: 'surfing.websiteProperties', icon: 'globe' },
      { id: 'surfing.profileProperties', icon: 'user' }
    ])
    expect(await segments[1].inspect!({ relPath: '', kind: 'unsupported', subject })).toEqual([
      expect.objectContaining({ id: 'profileId', value: 'default', readOnly: true }),
      expect.objectContaining({ id: 'private', value: false, readOnly: true }),
      expect.objectContaining({ id: 'assistant', value: true, readOnly: true })
    ])
    expect((await segments[0].inspect!({ relPath: '', kind: 'unsupported', subject })).map((field) => field.id)).toEqual([
      'icon', 'title', 'description', 'siteName', 'url', 'canonical', 'security', 'keywords', 'published', 'language', 'iconUrl', 'image'
    ])
    const websiteFields = await segments[0].inspect!({ relPath: '', kind: 'unsupported', subject })
    expect(websiteFields.every((field) => field.readOnly === true)).toBe(true)
    expect(websiteFields.find((field) => field.id === 'security')).toMatchObject({ value: 'Unavailable' })
    const { container } = render(React.createElement(React.Fragment, null, segments[0].render({ relPath: '', kind: 'unsupported', subject })))
    expect(await screen.findByText('Example')).toBeTruthy()
    expect(screen.getByText('https://example.com/')).toBeTruthy()
    expect(screen.getByText('Unavailable')).toBeTruthy()
    expect(screen.getByText('https://example.com/favicon.ico')).toBeTruthy()
    expect(screen.getByText('en-CH')).toBeTruthy()
    expect(screen.getByText('A useful example page.')).toBeTruthy()
    expect(screen.getByText('Example site')).toBeTruthy()
    expect(screen.getByText('notes, examples')).toBeTruthy()
    expect(websiteFields.find((field) => field.id === 'published')?.value).toMatch(/2024/)
    expect(container.querySelector('.props-info-row .web-metadata-icon')).toBeTruthy()
    expect(container.querySelector('.web-metadata-icon--placeholder')).toHaveAttribute('aria-label', 'No website icon')
    expect(container.querySelector('input, button, select')).not.toBeInTheDocument()
    cleanup()
    dispose()
  })

  it('opens a new website tab in the selected profile without changing the open page', async () => {
    const { api, menus } = createMockValleyApi()
    const dispose = register(api)
    await tick()
    const store = getStore()!
    const original = store.openTab('example.com', 'default')
    const profileId = store.addProfile('Fungi')
    publishWebContext({ instanceId: original, url: 'https://example.com', title: 'Example' })
    const call = (api.registerView as unknown as { mock: { calls: [string, React.ComponentType][] } }).mock.calls
      .find(([id]) => id === 'surfing.panel')
    render(React.createElement(call![1]))
    fireEvent.click(document.querySelector('.web-profile-btn')!)
    const item = menus.at(-1)?.find((entry) => entry.id === profileId)
    await act(async () => {
      item?.onSelect?.({ newTab: false })
      await tick()
    })

    expect(store.getSnapshot().activeProfileId).toBe(profileId)
    expect(store.getTab(original)?.profileId).toBe('default')
    const created = Object.entries(store.getSnapshot().tabs).find(([id]) => id !== original)
    expect(created?.[1].profileId).toBe(profileId)
    expect(api.workspace.openMainTab).toHaveBeenLastCalledWith(expect.objectContaining({
      instanceId: created?.[0],
      newTab: true
    }))
    act(() => clearWebContext(original))
    cleanup()
    dispose()
  })

  it('ends the profile menu with Edit profile, which opens that profile in Settings, above an undescribed private tab', async () => {
    const { api, menus } = createMockValleyApi()
    const dispose = register(api)
    await tick()
    const call = (api.registerView as unknown as { mock: { calls: [string, React.ComponentType<{ section?: string }>][] } }).mock.calls
    render(React.createElement(call.find(([id]) => id === 'surfing.panel')![1]))
    fireEvent.click(document.querySelector('.web-profile-btn')!)
    const menu = menus.at(-1)!
    expect(menu.slice(-2).map((entry) => [entry.id, entry.label, entry.description])).toEqual([['edit-profile', 'Edit profile', undefined], ['private', 'New private tab', undefined]])
    act(() => { menu.at(-2)!.onSelect?.({ newTab: false }) })
    expect(api.workspace.openOwnSettings).toHaveBeenCalledWith('profiles')
    cleanup()
    render(React.createElement(call.find(([id]) => id === 'surfing.settings')![1], { section: 'profiles' }))
    expect(screen.getByRole('button', { name: 'Back to Profiles' })).toBeTruthy()
    cleanup()
    dispose()
  })

  it('keeps nothing from a private tab: no Timeline while it has focus, a fixed tab title, and a cleared session once the last one closes', async () => {
    const { api } = createMockValleyApi({ manifest: { id: 'surfing' } })
    vi.spyOn(api.drivers.browser, 'bindPartition').mockResolvedValue({ ok: true })
    const clear = vi.spyOn(api.drivers.browser, 'clearData').mockResolvedValue({ ok: true })
    const dispose = register(api)
    await tick()
    await waitFor(() => expect(clear).toHaveBeenCalledWith('web-incognito'))
    clear.mockClear()
    const store = getStore()!
    const call = (api.registerView as unknown as { mock: { calls: [string, React.ComponentType][] } }).mock.calls
    render(React.createElement(call.find(([id]) => id === 'surfing.panel')![1]))
    fireEvent.click(screen.getByRole('button', { name: 'Timeline' }))
    expect(document.body.textContent).not.toContain('Private tabs keep nothing')
    let first = '', second = ''
    act(() => { first = store.openTab('', INCOGNITO_PROFILE_ID); second = store.openTab('', INCOGNITO_PROFILE_ID) })
    act(() => { publishWebContext({ instanceId: first, url: 'https://private.example.test/', title: 'Secret' }) })
    expect(document.body.textContent).toContain('Private tabs keep nothing: no history, cookies or site data.')
    act(() => { store.setTitle(first, 'Secret search') })
    expect(api.workspace.setMainTabTitle).toHaveBeenLastCalledWith('Private tab', first)
    act(() => { clearWebContext(first); store.closeTab(first) })
    await act(tick)
    expect(clear).not.toHaveBeenCalled()
    act(() => { store.closeTab(second) })
    await waitFor(() => expect(clear).toHaveBeenCalledWith('web-incognito'))
    cleanup()
    dispose()
  })

  it('never shows the previous profile’s lists while the next profile loads', async () => {
    const { api } = createMockValleyApi()
    const store = createStore(api)
    await store.loadConfig()
    await store.toggleFavorite('default', { url: 'https://forest.example.test/', title: 'Forest', ts: 1 })
    const fungi = store.addProfile('Fungi')
    await store.flushProfiles()
    expect(store.getSnapshot().favorites.map((page) => page.title)).toEqual(['Forest'])
    const original = api.backend.call.bind(api.backend)
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    vi.spyOn(api.backend, 'call').mockImplementation(async (method: string, payload?: unknown) => {
      if (method === 'data.saved.list') await gate
      return original(method, payload as never)
    })
    store.setActiveProfile(fungi)
    expect(store.getSnapshot().favorites).toEqual([])
    release()
    await waitFor(() => expect(store.getSnapshot().activeProfileId).toBe(fungi))
    store.setActiveProfile('default')
    expect(store.getSnapshot().favorites.map((page) => page.title)).toEqual(['Forest'])
    await store.dispose()
  })

  it('applies a Settings profile edit made while the profiles reload instead of throwing it away', async () => {
    const { api } = createMockValleyApi()
    const store = createStore(api)
    await store.loadConfig()
    const reloading = store.loadConfig()
    expect(() => store.setProfileAdblockSetting('default', 'adblockFrequency', 30)).not.toThrow()
    expect(() => store.renameProfile('default', 'Personal')).not.toThrow()
    await reloading
    await waitFor(() => expect(store.getSnapshot().profiles[0]).toMatchObject({ name: 'Personal', adblockFrequency: 30 }))
    expect(store.getSnapshot().profileError).toBeUndefined()
    await store.dispose()
  })

  it('forwards web-navigator new-tab intent to workspace placement', async () => {
    const { api } = createMockValleyApi()
    const dispose = register(api)
    const [navigator] = api.interop.services.providers(WEB_NAVIGATOR_V1)

    expect(
      await navigator.invoke('open', [
        { url: 'https://example.com/docs', title: 'Docs', newTab: true }
      ])
    ).toMatchObject({ ok: true })
    expect(api.workspace.openMainTab).toHaveBeenCalledWith({
      instanceId: expect.any(String),
      title: 'Docs',
      newTab: true
    })
    dispose()
  })

  it('registers the web:open/switch/close command bus and opens a tab on web:open', async () => {
    const { api } = createMockValleyApi({ manifest: { id: 'surfing' } })
    const dispose = register(api)
    const ids = api.commands.list().map((c) => c.id)
    expect(ids).toEqual(expect.arrayContaining(['surfing:open', 'surfing:switch', 'surfing:close']))
    const res = await api.commands.execute('surfing:open', { url: 'example.com' })
    expect(res.ok).toBe(true)
    expect(Object.keys(getStore()!.getSnapshot().tabs)).toHaveLength(1)
    dispose()
  })

  it('opens surfing:open in a new workspace tab instead of replacing the active one', async () => {
    const { api } = createMockValleyApi({ manifest: { id: 'surfing' } })
    const dispose = register(api)
    const res = await api.commands.execute('surfing:open', { url: 'example.com' })
    expect(res.ok).toBe(true)
    expect(api.workspace.openMainTab).toHaveBeenLastCalledWith({ instanceId: expect.any(String), title: 'example.com', newTab: true })
    dispose()
  })

  it('reveals tabs as an execute effect and refuses unknown tabs as not-applied before dispatch', async () => {
    const mock = createMockValleyApi({ manifest: { id: 'surfing' } })
    const dispose = register(mock.api)
    try {
      const command = (id: string) => mock.commands.find(entry => entry.id === id || entry.id.endsWith(`:${id}`))!
      const run = (id: string, input: unknown) => command(id).run(command(id).input!.parse(input), { caller: 'agent' })
      expect(command('switch')).toMatchObject({ sideEffect: 'execute', recovery: 'non-replayable' })
      const opened = vi.mocked(mock.api.workspace.openMainTab).mock.calls.length, closed = vi.mocked(mock.api.workspace.closeMainTab).mock.calls.length
      for (const [id, input] of [['switch', { instanceId: 'missing' }], ['close', { instanceId: 'missing' }], ['browser-close-tab', { instanceId: 'missing' }], ['browser-click', { instanceId: 'missing', ref: 0 }], ['browser-navigate', { instanceId: 'missing', url: 'https://example.test' }]] as const) {
        await expect(run(id, input), id).rejects.toMatchObject({ code: 'TARGET_NOT_FOUND', outcome: 'not-applied', retryable: false })
      }
      expect(mock.api.workspace.openMainTab).toHaveBeenCalledTimes(opened)
      expect(mock.api.workspace.closeMainTab).toHaveBeenCalledTimes(closed)
      const result = await mock.api.commands.executeOwn('open', { url: 'example.com' })
      if (!result.ok) throw new Error(result.error.message)
      const { instanceId } = result.value as { instanceId: string }
      expect(await mock.api.commands.executeOwn('switch', { instanceId })).toEqual({ ok: true, value: { instanceId } })
      expect(mock.api.workspace.openMainTab).toHaveBeenLastCalledWith({ instanceId })
    } finally { dispose() }
  })

  it('refuses tab and profile writes after a realm switch as not-applied before any effect', async () => {
    const mock = createMockValleyApi({ manifest: { id: 'surfing' }, realm: { path: '/mock/forest', name: 'forest', displayName: 'forest' } })
    const dispose = register(mock.api)
    try {
      const command = (id: string) => mock.commands.find(entry => entry.id === id || entry.id.endsWith(`:${id}`))!
      const run = (id: string, input: unknown) => command(id).run(command(id).input!.parse(input), { caller: 'agent' })
      const opened = await mock.api.commands.executeOwn('open', { url: 'example.com' })
      if (!opened.ok) throw new Error(opened.error.message)
      const { instanceId } = opened.value as { instanceId: string }
      await mock.api.commands.executeOwn('list-profiles', {})
      const store = getStore()!, effects = [vi.spyOn(store, 'deleteProfile'), vi.spyOn(store, 'clearHistory'), vi.spyOn(store, 'closeTab')]
      mock.emitState({ realm: { path: '/mock/other', name: 'other', displayName: 'other' } })
      const refusal = { code: 'OWNER_CHANGED', outcome: 'not-applied', retryable: false }
      await expect(run('close', { instanceId }), 'close').rejects.toMatchObject(refusal)
      await expect(run('delete-profile', { profileId: 'default' }), 'delete-profile').rejects.toMatchObject(refusal)
      await expect(run('clear-history', { profileId: 'default' }), 'clear-history').rejects.toMatchObject(refusal)
      for (const effect of effects) expect(effect).not.toHaveBeenCalled()
    } finally { dispose() }
  })

  it('refuses stale, protected and missing profile writes as not-applied before any effect', async () => {
    const mock = createMockValleyApi({ manifest: { id: 'surfing' } })
    const dispose = register(mock.api)
    try {
      const command = (id: string) => mock.commands.find(entry => entry.id === id || entry.id.endsWith(`:${id}`))!
      const run = (id: string, input: unknown) => command(id).run(command(id).input!.parse(input), { caller: 'agent' })
      const refused = (code: string) => ({ code, outcome: 'not-applied', retryable: false })
      const read = await mock.api.commands.executeOwn('read-profile-settings', { profileId: 'incognito' })
      if (!read.ok) throw new Error(read.error.message)
      const store = getStore()!, before = structuredClone(store.getSnapshot().profiles)
      const effects = [vi.spyOn(store, 'patchProfileSettings'), vi.spyOn(store, 'deleteProfile'), vi.spyOn(store, 'clearHistory')]
      await expect(run('patch-profile-settings', { profileId: 'default', expectedRevision: '0'.repeat(64), patch: { name: 'Stale' } })).rejects.toMatchObject(refused('REVISION_CONFLICT'))
      await expect(run('patch-profile-settings', { profileId: 'incognito', expectedRevision: (read.value as { revision: string }).revision, patch: { name: 'Public' } })).rejects.toMatchObject(refused('ACTION_UNAVAILABLE'))
      await expect(run('patch-profile-settings', { profileId: 'missing', expectedRevision: '0'.repeat(64), patch: { name: 'Missing' } })).rejects.toMatchObject(refused('TARGET_NOT_FOUND'))
      await expect(run('delete-profile', { profileId: 'incognito' })).rejects.toMatchObject(refused('ACTION_UNAVAILABLE'))
      await expect(run('delete-profile', { profileId: 'default' })).rejects.toMatchObject(refused('ACTION_UNAVAILABLE'))
      await expect(run('delete-profile', { profileId: 'missing' })).rejects.toMatchObject(refused('TARGET_NOT_FOUND'))
      await expect(run('clear-history', { profileId: 'missing' })).rejects.toMatchObject(refused('TARGET_NOT_FOUND'))
      for (const effect of effects) expect(effect).not.toHaveBeenCalled()
      expect(store.getSnapshot().profiles).toEqual(before)
    } finally { dispose() }
  })

  it('refuses saved-page and history writes whose pre-effect observation fails as not-applied', async () => {
    const mock = createMockValleyApi({ manifest: { id: 'surfing' } })
    const dispose = register(mock.api)
    try {
      const command = (id: string) => mock.commands.find(entry => entry.id === id || entry.id.endsWith(`:${id}`))!
      const run = (id: string, input: unknown) => command(id).run(command(id).input!.parse(input), { caller: 'agent' })
      const refused = (code: string) => ({ code, outcome: 'not-applied', retryable: false })
      await mock.api.commands.executeOwn('list-profiles', {})
      const store = getStore()!, internals = store as unknown as { listLoads: Map<string, unknown>; listRevisions: Map<string, number> }
      const page = { profileId: 'default', kind: 'favorite', url: 'https://forest.example/' }
      const backend = vi.mocked(mock.api.backend.call), real = backend.getMockImplementation()!
      const writes = () => backend.mock.calls.filter(([method]) => method === 'data.saved.set' || method === 'data.history.clear')
      await store.ensureProfileLoaded('default')
      internals.listRevisions.delete('saved:default:favorite')
      await expect(run('save-page', page)).rejects.toMatchObject(refused('REVISION_CONFLICT'))
      backend.mockImplementation(async (method, input, options) => {
        if (method === 'data.saved.list' || method === 'data.history.list') throw new Error('Backend unavailable')
        return real(method, input, options)
      })
      internals.listLoads.clear()
      await expect(run('save-page', page)).rejects.toMatchObject({ ...refused('ACTION_UNAVAILABLE'), message: 'Backend unavailable' })
      await expect(run('remove-page', { ...page, kind: 'reading' })).rejects.toMatchObject(refused('ACTION_UNAVAILABLE'))
      store.reportUrl(store.openTab(''), 'https://forest.example/visit')
      await expect(run('clear-history', { profileId: 'default' })).rejects.toMatchObject(refused('ACTION_UNAVAILABLE'))
      expect(writes()).toEqual([])
      expect(store.isFavorite('default', page.url)).toBe(false)
    } finally { dispose() }
  })

  it('edits every profile setting through its typed owner command and rejects stale revisions', async () => {
    const { api } = createMockValleyApi({ manifest: { id: 'surfing' } })
    const dispose = register(api)
    try {
      const read = await api.commands.executeOwn('read-profile-settings', { profileId: 'default' })
      expect(read.ok).toBe(true)
      if (!read.ok) throw new Error(read.error.message)
      const revision = (read.value as { revision: string }).revision
      const patch = { name: 'Canopy', icon: 'leaf', assistant: false, adblockEnabled: false, adblockRules: 'https://example.test/rules.txt', adblockFrequency: 14 }
      const updated = await api.commands.executeOwn('patch-profile-settings', { profileId: 'default', expectedRevision: revision, patch })
      expect(updated, JSON.stringify(updated)).toMatchObject({ ok: true, value: { profile: patch } })
      expect(getStore()!.getSnapshot().profiles.find(profile => profile.id === 'default')).toMatchObject(patch)
      expect(getStore()!.getSnapshot().profiles.find(profile => profile.id === 'default')!.private).not.toBe(true)
      expect(await api.commands.executeOwn('patch-profile-settings', { profileId: 'default', expectedRevision: revision, patch: { name: 'Stale' } })).toMatchObject({ ok: false, error: { message: expect.stringContaining('profile changed') } })
      expect(getStore()!.getSnapshot().profiles.find(profile => profile.id === 'default')!.name).toBe('Canopy')
      expect(await api.commands.executeOwn('patch-profile-settings', { profileId: 'default', expectedRevision: revision, patch: { adblockFrequency: -1 } })).toMatchObject({ ok: false })
    } finally { dispose() }
  })

  it('commits profile and ad-block settings atomically across independent owners without retrying stale edits', async () => {
    const mock = createMockValleyApi()
    initRuntime(mock.api)
    const first = new WebStore(mock.api)
    const second = new WebStore(mock.api)
    try {
      await first.loadConfig()
      await second.loadConfig()
      const results = await Promise.allSettled([
        first.patchProfileSettings('default', { name: 'Forest', adblockEnabled: false }),
        second.patchProfileSettings('default', { name: 'Lake', adblockEnabled: true })
      ])
      expect(results.map(result => result.status).sort()).toEqual(['fulfilled', 'rejected'])
      expect(await mock.api.data.dataset('profiles').get({ id: 'default' })).toMatchObject({ name: 'Forest' })
      expect(await mock.api.data.dataset('profile_adblock').get({ profileId: 'default' })).toMatchObject({ adblockEnabled: false })
      expect(await mock.api.data.dataset('profiles').get({ id: 'default' })).toMatchObject({ name: 'Forest' })
      await second.flushProfiles()
      expect(second.getSnapshot().profileError).toBeUndefined()
      expect(second.getSnapshot().profiles.find(profile => profile.id === 'default')).toMatchObject({ name: 'Forest', adblockEnabled: false })
      await second.patchProfileSettings('default', { name: 'Reviewed' })
      expect(await mock.api.data.dataset('profiles').get({ id: 'default' })).toMatchObject({ name: 'Reviewed' })
    } finally { await first.dispose(); await second.dispose() }
  })

  it('recovers profile commands after one failed profile write and refuses without effect while the state is unknown', async () => {
    const mock = createMockValleyApi({ manifest: { id: 'surfing' } })
    const dispose = register(mock.api)
    try {
      await getStore()!.loadConfig()
      const call = vi.mocked(mock.api.backend.call), real = call.getMockImplementation()!
      call.mockImplementationOnce(async (method, input, options) => {
        if (method !== 'data.profiles.set') return real(method, input, options)
        throw new Error('Store briefly unavailable')
      })
      expect(await mock.api.commands.executeOwn('create-profile', { name: 'Lost' })).toMatchObject({ ok: false, error: { message: 'Store briefly unavailable' } })
      await getStore()!.flushProfiles()
      expect(getStore()!.getSnapshot().profileError).toBeUndefined()
      expect(getStore()!.getSnapshot().profiles.map(profile => profile.name)).not.toContain('Lost')
      const created = await mock.api.commands.executeOwn('create-profile', { name: 'Fungi' })
      expect(created, JSON.stringify(created)).toMatchObject({ ok: true, value: { name: 'Fungi' } })

      call.mockImplementation(async (method, input, options) => {
        if (method === 'data.profiles.set' || method === 'data.profiles.list') throw new Error('Store unavailable')
        return real(method, input, options)
      })
      expect(await mock.api.commands.executeOwn('create-profile', { name: 'Lost again' })).toMatchObject({ ok: false })
      await getStore()!.flushProfiles()
      expect(getStore()!.getSnapshot().profileError).toContain('profile changed')
      const writes = call.mock.calls.filter(([method]) => method === 'data.profiles.set').length
      const createProfile = mock.commands.find(entry => entry.id === 'create-profile' || entry.id.endsWith(':create-profile'))!
      await expect(createProfile.run(createProfile.input!.parse({ name: 'Refused' }), { caller: 'agent' })).rejects.toMatchObject({ code: 'REVISION_CONFLICT', outcome: 'not-applied' })
      expect(call.mock.calls.filter(([method]) => method === 'data.profiles.set')).toHaveLength(writes)
      call.mockImplementation(real)
      await getStore()!.loadConfig()
      expect(await mock.api.commands.executeOwn('create-profile', { name: 'Back' })).toMatchObject({ ok: true })
    } finally { dispose() }
  })

  it('refuses profile and browser-data commands before any effect as not-applied and keeps later failures unknown', async () => {
    const mock = createMockValleyApi({ manifest: { id: 'surfing' } })
    const dispose = register(mock.api)
    const command = (id: string) => mock.commands.find(entry => entry.id === id || entry.id.endsWith(`:${id}`))!
    const run = (id: string, input: unknown): Promise<unknown> => { const entry = command(id); return Promise.resolve(entry.run(entry.input!.parse(input), { caller: 'agent' })) }
    try {
      await getStore()!.loadConfig()
      const call = vi.mocked(mock.api.backend.call)
      const writes = () => call.mock.calls.filter(([method]) => method === 'data.profiles.set').length
      const before = writes()
      await expect(run('create-profile', { name: 'x'.repeat(501) })).rejects.toMatchObject({ code: 'INVALID_INPUT', outcome: 'not-applied', retryable: false })
      expect(writes()).toBe(before)
      expect(getStore()!.getSnapshot().profiles.some(profile => profile.name.startsWith('xxx'))).toBe(false)

      const bind = vi.spyOn(mock.api.drivers.browser, 'bindPartition').mockResolvedValueOnce({ ok: false, error: 'Partition unavailable' })
      const clear = vi.spyOn(mock.api.drivers.browser, 'clearData')
      await expect(run('clear-browser-data', { profileId: 'default' })).rejects.toMatchObject({ code: 'ACTION_UNAVAILABLE', outcome: 'not-applied', message: 'Partition unavailable' })
      expect(clear).not.toHaveBeenCalled()
      bind.mockResolvedValue({ ok: true })
      clear.mockResolvedValueOnce({ ok: false, error: 'Clear failed' })
      const unverified = await run('clear-browser-data', { profileId: 'default' }).catch((error: unknown) => error)
      expect(unverified).toMatchObject({ message: 'Clear failed' })
      expect((unverified as { outcome?: unknown }).outcome).toBeUndefined()
      clear.mockResolvedValueOnce({ ok: false, error: 'Partition busy', code: 'ACTION_UNAVAILABLE', outcome: 'not-applied' } as never)
      await expect(run('clear-browser-data', { profileId: 'default' })).rejects.toMatchObject({ code: 'ACTION_UNAVAILABLE', outcome: 'not-applied' })

      const created = await mock.api.commands.executeOwn('create-profile', { name: 'Fungi' }) as { ok: true; value: { id: string } }
      expect(created.ok).toBe(true)
      clear.mockResolvedValueOnce({ ok: false, error: 'Partition busy', code: 'ACTION_UNAVAILABLE', outcome: 'not-applied' } as never)
      await expect(run('delete-profile', { profileId: created.value.id })).rejects.toMatchObject({ code: 'EFFECT_UNVERIFIED', outcome: 'unknown' })
      expect(getStore()!.getSnapshot().profiles.some(profile => profile.id === created.value.id)).toBe(false)
    } finally { dispose() }
  })

  it('enforces the normal-profile invariant through the plugin command API', async () => {
    const { api } = createMockValleyApi({ manifest: { id: 'surfing' } })
    const dispose = register(api)
    const created = await api.commands.executeOwn('create-profile', { name: 'Fungi' })
    expect(created).toMatchObject({ ok: true, value: { name: 'Fungi' } })
    const fungi = getStore()!.getSnapshot().profiles.find((profile) => profile.name === 'Fungi')!

    expect(await api.commands.executeOwn('delete-profile', { profileId: 'default' })).toMatchObject({ ok: true })
    expect(await api.commands.executeOwn('delete-profile', { profileId: fungi.id })).toMatchObject({
      ok: false,
      error: { message: 'At least one normal browser profile must remain.' }
    })

    dispose()
  })
})

describe('web store (one site per tab)', () => {
  it('keeps a stale hot-reload disposer from tearing down the replacement store', () => {
    const { api } = createMockValleyApi()
    initRuntime(api)
    const first = createStore(api)
    const second = createStore(api)
    disposeStore(api, first)
    expect(getStore()).toBe(second)
    disposeStore(api, second)
    expect(getStore()).toBeNull()
  })

  it('openTab creates a distinct per-instance tab with a normalized url', () => {
    const { api } = createMockValleyApi()
    const store = createStore(api)
    const a = store.openTab('example.com')
    const b = store.openTab('other.com')
    expect(a).not.toBe(b)
    expect(store.getTab(a)?.url).toBe('https://example.com')
    expect(Object.keys(store.getSnapshot().tabs)).toHaveLength(2)
  })

  it('navigate/setTitle mutate only the addressed tab', () => {
    const { api } = createMockValleyApi()
    const store = createStore(api)
    const a = store.openTab('a.com')
    const b = store.openTab('b.com')
    store.setTitle(a, 'Alpha')
    store.navigate(b, 'b.org')
    expect(store.getTab(a)?.title).toBe('Alpha')
    expect(store.getTab(a)?.url).toBe('https://a.com')
    expect(store.getTab(b)?.title).toBe('')
    expect(store.getTab(b)?.url).toBe('https://b.org')
  })

  it('closeTab removes a single tab', () => {
    const { api } = createMockValleyApi()
    const store = createStore(api)
    const a = store.openTab('a.com')
    const b = store.openTab('b.com')
    store.closeTab(a)
    expect(store.getTab(a)).toBeUndefined()
    expect(store.getTab(b)).toBeDefined()
  })
})

describe('web store (open-tab persistence across reload)', () => {
  it('loadConfig restores the page each persisted tab was showing', async () => {
    const { api } = createMockValleyApi({
      datasets: {
        'surfing.tabs': [
          { id: 'web-1', url: 'https://news.example', title: 'News', profileId: 'default' },
          { id: 'web-2', url: 'https://docs.example', title: 'Docs', profileId: 'gone' }
        ]
      }
    })
    vi.spyOn(api.workspace, 'getOpenMainTabs').mockReturnValue(['web-1', 'web-2'])
    const store = createStore(api)
    await store.loadConfig()
    expect(store.getTab('web-1')?.url).toBe('https://news.example')
    expect(store.getTab('web-1')?.title).toBe('News')
    // A tab whose profile no longer exists falls back to the default profile.
    expect(store.getTab('web-2')?.url).toBe('https://docs.example')
    expect(store.getTab('web-2')?.profileId).toBe('default')
  })

  it('a tab the user already navigated is not clobbered by the saved page', async () => {
    const { api } = createMockValleyApi({
      datasets: { 'surfing.tabs': [{ id: 'web-1', url: 'https://old.example', title: '', profileId: 'default' }] }
    })
    const store = createStore(api)
    // Page mounted + user navigated before the async restore landed.
    store.ensureTab('web-1')
    store.navigate('web-1', 'fresh.example')
    await store.loadConfig()
    expect(store.getTab('web-1')?.url).toBe('https://fresh.example')
  })

  it('persists open tabs to disk so a reload can reopen them', async () => {
    vi.useFakeTimers()
    try {
      const { api, datasets } = createMockValleyApi()
      const store = createStore(api)
      await store.loadConfig() // arms persistence
      const a = store.openTab('example.com')
      store.reportUrl(a, 'https://example.com/article')
      await vi.advanceTimersByTimeAsync(500) // flush the debounced write
      const saved = datasets.get('surfing.tabs') ?? []
      expect(saved).toEqual([{ id: a, url: 'https://example.com/article', title: '', profileId: 'default' }])
    } finally {
      vi.useRealTimers()
    }
  })

  it('records five link navigations in one tab with at most ten dataset operations', async () => {
    vi.useFakeTimers()
    try {
      const { api, datasets } = createMockValleyApi()
      const store = createStore(api)
      await store.loadConfig()
      const id = store.openTab('https://forest.example/p/0')
      await vi.advanceTimersByTimeAsync(500)
      const counts = { read: 0, write: 0 }
      const reads = new Set(['get', 'read', 'query', 'count', 'aggregate'])
      const dataset = api.data.dataset.bind(api.data), transaction = api.data.transaction.bind(api.data), snapshot = api.data.snapshot.bind(api.data)
      vi.spyOn(api.data, 'dataset').mockImplementation(globalId => {
        const value = dataset(globalId)
        return Object.fromEntries(Object.entries(value).map(([name, method]) => [name, name === 'subscribe' ? method : (...args: unknown[]) => { counts[reads.has(name) ? 'read' : 'write']++; return (method as (...input: unknown[]) => unknown)(...args) }])) as typeof value
      })
      vi.spyOn(api.data, 'transaction').mockImplementation((...args) => { counts.write++; return transaction(...args) })
      vi.spyOn(api.data, 'snapshot').mockImplementation((...args) => { counts.read++; return snapshot(...args) })
      for (let page = 1; page <= 5; page++) {
        store.reportUrl(id, `https://forest.example/p/${page}`)
        store.setTitle(id, `Page ${page}`)
        await vi.advanceTimersByTimeAsync(500)
      }
      expect(counts.read + counts.write).toBeLessThanOrEqual(10)
      expect(counts.read).toBe(0)
      expect((datasets.get('surfing.visits') ?? []).map(row => row.url)).toEqual([1, 2, 3, 4, 5].map(page => `https://forest.example/p/${page}`))
      expect(datasets.get('surfing.tabs')).toEqual([{ id, url: 'https://forest.example/p/5', title: 'Page 5', profileId: 'default' }])
      store.dispose()
    } finally {
      vi.useRealTimers()
    }
  })

  it('drops tab records left by a torn-down surface when the store activates', async () => {
    vi.useFakeTimers()
    try {
      const { api, datasets } = createMockValleyApi({
        datasets: {
          'surfing.tabs': [
            { id: 'web-open', url: 'https://open.example', title: 'Open', profileId: 'default' },
            { id: 'web-gone', url: 'https://gone.example', title: 'Gone', profileId: 'default' }
          ]
        }
      })
      vi.spyOn(api.workspace, 'getOpenMainTabs').mockReturnValue(['web-open'])
      const store = createStore(api)
      await store.loadConfig()
      expect(store.getTab('web-open')?.url).toBe('https://open.example')
      expect(store.getTab('web-gone')).toBeUndefined()
      await vi.advanceTimersByTimeAsync(500)
      expect((datasets.get('surfing.tabs') ?? []).map(row => row.id)).toEqual(['web-open'])
      store.dispose()
    } finally {
      vi.useRealTimers()
    }
  })

  it('writes back its open tab records after another window activates and drops them', async () => {
    vi.useFakeTimers()
    try {
      const { api, datasets } = createMockValleyApi()
      vi.spyOn(api.workspace, 'getOpenMainTabs').mockReturnValue([])
      const first = new WebStore(api)
      await first.loadConfig()
      const id = first.openTab('https://first.example')
      await vi.advanceTimersByTimeAsync(500)
      const second = new WebStore(api)
      await second.loadConfig()
      await vi.advanceTimersByTimeAsync(1000)
      expect(second.getTab(id)).toBeUndefined()
      expect(datasets.get('surfing.tabs')).toEqual([{ id, url: 'https://first.example', title: '', profileId: 'default' }])
      first.dispose()
      second.dispose()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('web active-context interop', () => {
  it('publishes the typed active context and notifies subscribers', () => {
    const { api } = createMockValleyApi()
    initRuntime(api)
    let notifications = 0
    const off = api.interop.state.subscribe(WEB_ACTIVE_CONTEXT_V1, () => notifications++)
    publishWebContext({ instanceId: 'web-1', url: 'https://a.test/p', title: 'A' })
    expect(api.interop.state.get(WEB_ACTIVE_CONTEXT_V1)).toEqual({
      instanceId: 'web-1',
      url: 'https://a.test/p',
      title: 'A'
    })
    expect(notifications).toBe(1)
    off()
  })

  it('publishWebContext is idempotent — no publish when nothing changed', () => {
    const { api } = createMockValleyApi()
    initRuntime(api)
    let count = 0
    const off = api.interop.state.subscribe(WEB_ACTIVE_CONTEXT_V1, () => count++)
    publishWebContext({ instanceId: 'web-1', url: 'https://a.test/p', title: 'A' })
    publishWebContext({ instanceId: 'web-1', url: 'https://a.test/p', title: 'A' })
    publishWebContext({ instanceId: 'web-1', url: 'https://a.test/p', title: 'A2' })
    expect(count).toBe(2) // first publish + the title change
    off()
  })

  it('clearWebContext only clears when the instance still owns the context', () => {
    const { api } = createMockValleyApi()
    initRuntime(api)
    publishWebContext({ instanceId: 'web-1', url: 'https://a.test', title: '' })
    publishWebContext({ instanceId: 'web-2', url: 'https://b.test', title: '' })
    // web-1 was already superseded by web-2 → its clear is a no-op.
    clearWebContext('web-1')
    expect(api.interop.state.get(WEB_ACTIVE_CONTEXT_V1)).toMatchObject({ instanceId: 'web-2' })
    clearWebContext('web-2')
    expect(api.interop.state.get(WEB_ACTIVE_CONTEXT_V1)).toBeNull()
  })

  it('routes selected text through a typed extension provider', () => {
    const { api } = createMockValleyApi()
    initRuntime(api)
    const run = vi.fn()
    api.interop.extensions.provide(TEXT_SELECTION_ACTION_V1, {
      id: 'forest-note',
      labelKey: 'sidenotes.create',
      label: 'Create note',
      surfaces: ['web'],
      run
    })
    requestWebNoteFromSelection('https://a.test/p', '  picked text  ')
    expect(run).toHaveBeenCalledWith({ surface: 'web', url: 'https://a.test/p', text: 'picked text' })
  })
})

describe('web store (selection capture)', () => {
  it('getSelectionText reads + trims the guest selection, and is safe when absent', async () => {
    const { api } = createMockValleyApi()
    const store = createStore(api)
    ;(store as unknown as { views: Map<string, unknown> }).views.set('web-1', {
      executeJavaScript: vi.fn().mockResolvedValue('  selected words  ')
    })
    expect(await store.getSelectionText('web-1')).toBe('selected words')
    // Unknown tab → empty string, never throws.
    expect(await store.getSelectionText('missing')).toBe('')
  })

  it('keeps public tab ids out of the browser driver and acts through its opaque handle', async () => {
    const mock = createMockValleyApi()
    const store = createStore(mock.api)
    store.ensureTab('web-1')
    const guestId = crypto.randomUUID()
    vi.spyOn(mock.api.drivers.browser, 'list').mockResolvedValue({ ok: true, data: { guests: [{ guestId, url: 'https://example.test', title: 'Fixture' }] } })
    store.readyGuest('web-1', { type: 'ready', guestId, url: 'https://example.test' })
    const listed = await store.listBrowserTabs()
    await store.browserSnapshot('web-1')

    expect(listed.data?.tabs.map((tab) => tab.instanceId)).toEqual(['web-1'])
    expect(mock.driverCalls.some((call) => call.method === 'register')).toBe(false)
    const payload = mock.driverCalls.find((call) => call.method === 'execute')?.payload as { guestId?: string }
    expect(payload.guestId).toBe(guestId)
    expect(payload.guestId).not.toBe('web-1')
    store.dispose()
  })
})

describe('toUrl (address-bar normalization)', () => {
  it('keeps explicit schemes', () => {
    expect(toUrl('https://x.com/a')).toBe('https://x.com/a')
    expect(toUrl('http://localhost:3000')).toBe('http://localhost:3000')
  })
  it('https-prefixes a bare domain', () => {
    expect(toUrl('example.com')).toBe('https://example.com')
    expect(toUrl('news.ycombinator.com/news')).toBe('https://news.ycombinator.com/news')
  })
  it('treats free text as a web search', () => {
    expect(toUrl('hello world')).toBe('https://www.google.com/search?q=hello%20world')
  })
  it('searches with the chosen engine', () => {
    expect(toUrl('hello', 'duckduckgo')).toBe('https://duckduckgo.com/?q=hello')
  })
})

describe('profiles (pure helpers)', () => {
  it('partitionFor isolates each profile (and the default) and keeps a private profile in memory', () => {
    expect(partitionFor({ id: 'default' })).toBe('persist:web-default')
    expect(partitionFor({ id: 'p-abc' })).toBe('persist:web_p-abc')
    expect(partitionFor({ id: 'a' })).not.toBe(partitionFor({ id: 'b' }))
    expect(partitionFor({ id: 'default', private: true })).toBe('web-default')
    expect(partitionFor({ id: 'p-abc', private: true })).toBe('web_p-abc')
    expect(partitionFor({ id: INCOGNITO_PROFILE_ID, private: true })).toBe('web-incognito')
  })

  it('searchUrl encodes per engine and falls back to google', () => {
    expect(searchUrl('google', 'a b')).toBe('https://www.google.com/search?q=a%20b')
    expect(searchUrl('bing', 'x')).toBe('https://www.bing.com/search?q=x')
    expect(searchUrl('duckduckgo', 'x')).toBe('https://duckduckgo.com/?q=x')
    expect(searchUrl('baidu', 'a b')).toBe('https://www.baidu.com/s?wd=a%20b')
    expect(searchUrl('yahoo', 'a b')).toBe('https://search.yahoo.com/search?p=a%20b')
    expect(searchUrl('nope' as 'google', 'x')).toContain('google.com')
  })

  it('normalizeSettings fills defaults and rejects invalid values', () => {
    expect(normalizeSettings({})).toEqual(DEFAULT_SETTINGS)
    const n = normalizeSettings({ searchEngine: 'bogus', adblockFrequency: -5, homepage: 42 })
    expect(n.searchEngine).toBe('google')
    expect(n.homepage).toBe('')
    const m = normalizeSettings({ searchEngine: 'duckduckgo', adblockEnabled: false })
    expect(m.searchEngine).toBe('duckduckgo')
    expect(m).not.toHaveProperty('adblockEnabled')
  })

  it('normalizeProfile drops id-less records and defaults the name to the id', () => {
    expect(normalizeProfile({ id: '', name: 'x' })).toBeNull()
    expect(normalizeProfile({ name: 'x' })).toBeNull()
    expect(normalizeProfile({ id: 'p1' })?.name).toBe('p1')
    expect(normalizeProfile({ id: 'p1', name: 'Fungi' })?.name).toBe('Fungi')
  })
})

describe('web store (profiles + active)', () => {
  it('adds, renames, switches active, and deletes profiles', async () => {
    const { api, driverCalls } = createMockValleyApi()
    const store = createStore(api)
    await store.loadConfig()
    const id = store.addProfile('Fungi')
    expect(store.getSnapshot().profiles.map((p) => p.name)).toContain('Fungi')
    expect(store.getSnapshot().profiles.some((p) => p.id === 'default')).toBe(true)
    expect(store.getSnapshot().profiles.some((p) => p.id === INCOGNITO_PROFILE_ID)).toBe(true)

    store.renameProfile(id, 'Job')
    expect(store.getSnapshot().profiles.find((p) => p.id === id)?.name).toBe('Job')

    store.setActiveProfile(id)
    expect(store.getSnapshot().activeProfileId).toBe(id)

    await store.deleteProfile(id)
    expect(store.getSnapshot().profiles.find((p) => p.id === id)).toBeUndefined()
    expect(store.getSnapshot().activeProfileId).toBe('default')
    expect(store.getSnapshot().profiles.map((p) => p.id)).toEqual(['default', INCOGNITO_PROFILE_ID])
    expect(driverCalls).toContainEqual(expect.objectContaining({
      driver: 'browser',
      method: 'clearData',
      payload: { partition: partitionFor({ id }) }
    }))
  })

  it('protects the last normal profile and always protects Incognito', async () => {
    const { api } = createMockValleyApi()
    const store = createStore(api)
    await store.deleteProfile('default')
    await store.deleteProfile(INCOGNITO_PROFILE_ID)
    expect(store.getSnapshot().profiles.some((p) => p.id === 'default')).toBe(true)
    expect(store.getSnapshot().profiles.some((p) => p.id === INCOGNITO_PROFILE_ID)).toBe(true)
  })

  it('keeps Default beside custom profiles and allows deleting either while another remains', async () => {
    const { api } = createMockValleyApi()
    const store = createStore(api)
    await store.loadConfig()
    const fungi = store.addProfile('Fungi')
    const plants = store.addProfile('Plants')

    expect(store.getSnapshot().profiles.map((p) => p.id)).toEqual(['default', fungi, plants, INCOGNITO_PROFILE_ID])

    await store.deleteProfile('default')
    expect(store.getSnapshot().profiles.map((p) => p.id)).toEqual([fungi, plants, INCOGNITO_PROFILE_ID])

    await store.deleteProfile(fungi)
    expect(store.getSnapshot().profiles.map((p) => p.id)).toEqual([plants, INCOGNITO_PROFILE_ID])
    await store.deleteProfile(plants)
    expect(store.getSnapshot().profiles.map((p) => p.id)).toEqual([plants, INCOGNITO_PROFILE_ID])
  })

  it('moves open tabs to the replacement normal profile', async () => {
    const { api } = createMockValleyApi()
    const store = createStore(api)
    await store.loadConfig()
    const fungi = store.addProfile('Fungi')
    const tab = store.openTab('example.com', fungi)
    expect(store.getTab(tab)?.profileId).toBe(fungi)

    await store.deleteProfile(fungi)
    expect(store.getTab(tab)?.profileId).toBe('default')
  })
})

describe('web store (per-profile history)', () => {
  it('appends, dedupes consecutive same-url visits, and clears', async () => {
    const { api } = createMockValleyApi()
    const store = createStore(api)
    const a = store.openTab('')
    const b = store.openTab('')
    store.reportUrl(a, 'https://news.example')
    store.reportUrl(b, 'https://news.example') // same url, same (default) profile → deduped
    store.reportUrl(a, 'https://other.example')

    const hist = await store.readHistory('default')
    expect(hist.map((e) => e.url)).toEqual(['https://other.example', 'https://news.example'])

    await store.clearHistory('default')
    expect(await store.readHistory('default')).toHaveLength(0)
  })

  it('keeps history isolated per profile', async () => {
    const { api } = createMockValleyApi()
    const store = createStore(api)
    await store.loadConfig()
    const fungi = store.addProfile('Fungi')
    store.setActiveProfile(fungi)
    const t = store.openTab('')
    store.reportUrl(t, 'https://fungi.example')

    expect((await store.readHistory(fungi)).map((e) => e.url)).toEqual(['https://fungi.example'])
    expect(await store.readHistory('default')).toHaveLength(0)
  })
})

describe('saved-page helpers + permanent Incognito profile', () => {
  it('normalizeSavedPage drops url-less records and defaults title/ts', () => {
    expect(normalizeSavedPage({})).toBeNull()
    expect(normalizeSavedPage({ title: 'x' })).toBeNull()
    expect(normalizeSavedPage({ url: 'https://a.test' })).toEqual({ url: 'https://a.test', title: '', ts: 0 })
    expect(normalizeSavedPage({ url: 'https://a.test', title: 'A', ts: 5 })).toEqual({ url: 'https://a.test', title: 'A', ts: 5 })
  })

  it('normalizeProfile carries the private flag', () => {
    expect(normalizeProfile({ id: 'p1' })?.private).toBeUndefined()
    expect(normalizeProfile({ id: 'incognito', private: true })?.private).toBe(true)
  })

  it('first run creates Default + an in-memory Incognito profile', async () => {
    const { api, datasets } = createMockValleyApi()
    const store = createStore(api)
    await store.loadConfig()
    const profiles = store.getSnapshot().profiles
    expect(profiles.map((p) => p.id)).toEqual(['default', INCOGNITO_PROFILE_ID])
    expect(profiles.find((p) => p.id === INCOGNITO_PROFILE_ID)?.private).toBe(true)
    expect((datasets.get('surfing.profiles') ?? []).map((r) => r.id)).toEqual(['default'])
  })

  it('repairs an existing profile set so Incognito is always available', async () => {
    const { api } = createMockValleyApi({ datasets: { 'surfing.profiles': [{ id: 'default', name: 'Default', createdAt: 0 }] } })
    const store = createStore(api)
    await store.loadConfig()
    expect(store.getSnapshot().profiles.map((p) => p.id)).toEqual(['default', INCOGNITO_PROFILE_ID])
  })

  it('round-trips a renamed Default profile and its chosen icon', async () => {
    const { api } = createMockValleyApi()
    let store = createStore(api)
    await store.loadConfig()
    store.renameProfile('default', 'Canopy')
    store.setProfileIcon('default', 'leaf')
    await store.flushProfiles()

    store = createStore(api)
    await store.loadConfig()
    expect(store.getSnapshot().profiles[0]).toMatchObject({
      id: 'default',
      name: 'Canopy',
      icon: 'leaf'
    })
  })

  it('preserves the Default profile when persisted custom profiles exist', async () => {
    const { api } = createMockValleyApi({
      datasets: {
        'surfing.profiles': [
          { id: 'default', name: 'Default', createdAt: 0 },
          { id: 'p-fungi', name: 'Fungi', createdAt: 1 }
        ]
      }
    })
    const store = createStore(api)
    await store.loadConfig()
    expect(store.getSnapshot().profiles.map((p) => p.id)).toEqual(['default', 'p-fungi', INCOGNITO_PROFILE_ID])
    expect(store.getSnapshot().activeProfileId).toBe('default')
  })
})

describe('web store (favorites)', () => {
  it('toggleFavorite adds then removes, persists, and reflects via isFavorite', async () => {
    const { api, datasets } = createMockValleyApi()
    const store = createStore(api)
    const page = { url: 'https://fav.example', title: 'Favorite', ts: 1 }

    expect(await store.toggleFavorite('default', page)).toBe(true)
    expect(store.isFavorite('default', page.url)).toBe(true)
    expect((datasets.get('surfing.saved_pages') ?? []).filter((r) => r.kind === 'favorite').map((r) => r.url)).toEqual(['https://fav.example'])

    expect(await store.toggleFavorite('default', page)).toBe(false)
    expect(store.isFavorite('default', page.url)).toBe(false)
    expect((datasets.get('surfing.saved_pages') ?? []).filter((r) => r.kind === 'favorite')).toEqual([])
  })

  it('keeps favorites isolated per profile', async () => {
    const { api } = createMockValleyApi()
    const store = createStore(api)
    await store.loadConfig()
    const fungi = store.addProfile('Fungi')
    await store.toggleFavorite('default', { url: 'https://a.example', title: 'A', ts: 1 })
    await store.toggleFavorite(fungi, { url: 'https://b.example', title: 'B', ts: 2 })

    expect(store.isFavorite('default', 'https://a.example')).toBe(true)
    expect(store.isFavorite('default', 'https://b.example')).toBe(false)
    expect(store.isFavorite(fungi, 'https://b.example')).toBe(true)
  })
})

describe('web store (reading list)', () => {
  it('addToReadingList / removeFromReadingList persist newest-first', async () => {
    const { api, datasets } = createMockValleyApi()
    const store = createStore(api)
    await store.addToReadingList('default', { url: 'https://one.example', title: 'One', ts: 1 })
    await store.addToReadingList('default', { url: 'https://two.example', title: 'Two', ts: 2 })
    expect((datasets.get('surfing.saved_pages') ?? []).filter((r) => r.kind === 'reading').map((r) => r.url)).toEqual([
      'https://two.example',
      'https://one.example'
    ])

    await store.removeFromReadingList('default', 'https://one.example')
    expect((datasets.get('surfing.saved_pages') ?? []).filter((r) => r.kind === 'reading').map((r) => r.url)).toEqual(['https://two.example'])
  })
})

describe('web store (folders)', () => {
  it('nests folders to any depth, renames, moves and deletes a folder with its contents', async () => {
    const { api, datasets } = createMockValleyApi()
    const store = createStore(api)
    const a = 'https://a.example', b = 'https://b.example', c = 'https://c.example'
    await store.toggleFavorite('default', { url: a, title: 'A', ts: 1 })
    await store.toggleFavorite('default', { url: b, title: 'B', ts: 2 })
    const work = await store.createSavedFolder('default', 'favorite', 'Work')
    const docs = await store.createSavedFolder('default', 'favorite', 'Docs', work)
    const deep = await store.createSavedFolder('default', 'favorite', 'Deep', docs)
    await store.moveSaved('default', 'favorite', { type: 'page', url: a }, deep, 0)
    await store.renameSaved('default', 'favorite', a, 'Renamed')
    await store.renameSavedFolder('default', 'favorite', docs, 'Documents')
    expect(store.getSnapshot().favoriteFolders).toEqual([{ id: work, name: 'Work' }, { id: docs, name: 'Documents', parentId: work }, { id: deep, name: 'Deep', parentId: docs }])
    expect(store.getSnapshot().favorites).toEqual([{ url: b, title: 'B', ts: 2 }, { url: a, title: 'Renamed', ts: 1, folderId: deep }])
    expect(datasets.get('surfing.saved_pages')?.find((row) => row.url === a)).toMatchObject({ folderId: deep, title: 'Renamed' })
    expect(datasets.get('surfing.saved_folders')).toHaveLength(3)

    await store.moveSaved('default', 'favorite', { type: 'folder', id: work }, deep, 0)
    expect(store.getSnapshot().favoriteFolders.find((folder) => folder.id === work)?.parentId).toBeUndefined()

    await store.toggleFavorite('default', { url: c, title: 'C', ts: 3 })
    await store.moveSaved('default', 'favorite', { type: 'page', url: b }, undefined, 0)
    expect(store.getSnapshot().favorites.filter((page) => !page.folderId).map((page) => page.url)).toEqual([b, c])

    await store.deleteSavedFolder('default', 'favorite', work)
    expect(store.getSnapshot().favoriteFolders).toEqual([])
    expect(store.getSnapshot().favorites.map((page) => page.url)).toEqual([b, c])
    expect(datasets.get('surfing.saved_folders') ?? []).toEqual([])
  })
})

describe('sidebar lists', () => {
  const panelView = (api: ReturnType<typeof createMockValleyApi>['api']) => (api.registerView as unknown as { mock: { calls: [string, React.ComponentType][] } }).mock.calls
    .find(([id]) => id === 'surfing.panel')![1]
  const dataTransfer = () => ({ setData: vi.fn(), getData: vi.fn(() => ''), effectAllowed: '', dropEffect: '' })

  it('shows favorites with their site icon on the left, renames them, makes folders and drops pages into them', async () => {
    const { api, menus } = createMockValleyApi()
    const choose = (id: string): void => {
      const item = (menus.at(-1) as { id?: string; icon?: unknown; onSelect?: () => void }[]).find((entry) => entry.id === id)!
      expect(item.icon).toBeTruthy()
      act(() => item.onSelect!())
    }
    const dispose = register(api)
    await tick()
    const store = getStore()!
    await store.toggleFavorite('default', { url: 'https://forest.example/a/very/long/path?with=query', title: 'Forest', ts: 1 })
    const trees = await store.createSavedFolder('default', 'favorite', 'Trees')
    render(React.createElement(panelView(api)))
    const row = (await screen.findByText('Forest')).closest('.web-list-row') as HTMLElement
    expect(row.querySelector('.web-list-open')!.firstElementChild!.classList.contains('web-list-favicon')).toBe(true)
    expect(document.querySelector('[title*="forest.example"]')).toBeNull()

    expect(within(row).getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual([null, 'More actions'])
    fireEvent.click(within(row).getByRole('button', { name: 'More actions' }))
    await waitFor(() => expect(menus).toHaveLength(1))
    expect((menus[0] as { id?: string }[]).map((entry) => entry.id)).toEqual(['open', 'rename', 'move', undefined, 'remove'])
    choose('rename')
    const input = screen.getByRole('textbox', { name: 'Name' })
    fireEvent.change(input, { target: { value: 'Woods' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(store.getSnapshot().favorites[0].title).toBe('Woods'))

    expect(document.querySelector('.web-list .web-link-btn')).toBeNull()
    fireEvent.contextMenu(document.querySelector('.web-saved-tree')!)
    await waitFor(() => expect(menus).toHaveLength(2))
    choose('new-folder')
    const name = await screen.findByRole('textbox', { name: 'Folder name' })
    fireEvent.change(name, { target: { value: 'Moss' } })
    fireEvent.keyDown(name, { key: 'Enter' })
    await waitFor(() => expect(store.getSnapshot().favoriteFolders.map((folder) => folder.name)).toEqual(['Trees', 'Moss']))

    const page = (await screen.findByText('Woods')).closest('.web-list-row') as HTMLElement
    const folder = screen.getByText('Trees').closest('.web-list-row') as HTMLElement
    const transfer = dataTransfer()
    fireEvent.dragStart(page, { dataTransfer: transfer })
    fireEvent.dragOver(folder, { dataTransfer: transfer })
    expect(folder.closest('.web-folder-block')!.classList.contains('is-drop-into')).toBe(true)
    expect(folder.classList.contains('is-drop-into')).toBe(false)
    fireEvent.drop(folder, { dataTransfer: transfer })
    await waitFor(() => expect(store.getSnapshot().favorites[0].folderId).toBe(trees))
    expect(screen.getByText('Trees').closest('button')!.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText('Woods')).toBeTruthy()
    cleanup()
    dispose()
  })

  it('nests the Move to menu by folder: a folder with subfolders opens its own submenu, to any depth', async () => {
    const { api, menus } = createMockValleyApi()
    const dispose = register(api)
    await tick()
    const store = getStore()!
    await store.toggleFavorite('default', { url: 'https://forest.example/', title: 'Forest', ts: 1 })
    const craft = await store.createSavedFolder('default', 'favorite', 'Craft')
    const animation = await store.createSavedFolder('default', 'favorite', 'Animation', craft)
    const movies = await store.createSavedFolder('default', 'favorite', 'Movies', animation)
    await store.createSavedFolder('default', 'favorite', 'Essays')
    render(React.createElement(panelView(api)))
    const row = (await screen.findByText('Forest')).closest('.web-list-row') as HTMLElement
    fireEvent.click(within(row).getByRole('button', { name: 'More actions' }))
    await waitFor(() => expect(menus).toHaveLength(1))
    type Item = { id?: string; type?: string; label?: string; checked?: boolean; submenu?: Item[]; onSelect?: () => void }
    const shape = (items: Item[]): unknown[] => items.map((entry) => entry.type === 'separator' ? '—' : entry.submenu ? { [entry.label!]: shape(entry.submenu) } : entry.label)
    const move = (menus[0] as Item[]).find((entry) => entry.id === 'move')!
    expect(shape(move.submenu!)).toEqual(['Top level', '—', { Craft: ['Craft', '—', { Animation: ['Animation', '—', 'Movies'] }] }, 'Essays'])
    expect(move.submenu![0].checked).toBe(true)
    const into = move.submenu![2].submenu![2].submenu![2]
    act(() => into.onSelect!())
    await waitFor(() => expect(store.getSnapshot().favorites[0].folderId).toBe(movies))

    const folderRow = screen.getByText('Craft').closest('.web-list-row') as HTMLElement
    fireEvent.click(within(folderRow).getByRole('button', { name: 'More actions' }))
    await waitFor(() => expect(menus).toHaveLength(2))
    expect(shape((menus[1] as Item[]).find((entry) => entry.id === 'move')!.submenu!)).toEqual(['Top level', '—', 'Essays'])
    cleanup()
    dispose()
  })

  it('gives a visit the title of its own page, not the title of the page before', async () => {
    vi.useFakeTimers()
    try {
      const { api, datasets } = createMockValleyApi()
      const store = createStore(api)
      await store.loadConfig()
      const tab = store.openTab('https://github.example/')
      store.setTitle(tab, 'GitHub')
      store.reportUrl(tab, 'https://news.example/story')
      expect(datasets.get('surfing.visits') ?? []).toEqual([])
      expect((await store.readHistory('default')).map((entry) => [entry.url, entry.title])).toEqual([['https://news.example/story', '']])
      store.reportUrl(tab, 'https://news.example/other')
      store.setTitle(tab, 'Other story')
      await vi.advanceTimersByTimeAsync(100)
      expect((datasets.get('surfing.visits') ?? []).map((row) => [row.url, row.title])).toEqual([
        ['https://news.example/story', ''],
        ['https://news.example/other', 'Other story']
      ])
      store.setTitle(tab, 'Other story, updated')
      await vi.advanceTimersByTimeAsync(100)
      expect((datasets.get('surfing.visits') ?? []).find((row) => row.url === 'https://news.example/other')?.title).toBe('Other story, updated')
      store.reportUrl(tab, 'https://news.example/third')
      await vi.advanceTimersByTimeAsync(1600)
      expect((datasets.get('surfing.visits') ?? []).find((row) => row.url === 'https://news.example/third')?.title).toBe('Other story, updated')
      store.dispose()
    } finally {
      vi.useRealTimers()
    }
  })

  it('folds Timeline groups one by one and all at once from the tab strip', async () => {
    const { api, menus } = createMockValleyApi()
    const dispose = register(api)
    await tick()
    const store = getStore()!
    const tab = store.openTab('')
    store.reportUrl(tab, 'https://one.example/')
    await waitFor(() => expect(store.getSnapshot().history).toHaveLength(1))
    render(React.createElement(panelView(api)))
    fireEvent.click(screen.getByTitle('Timeline'))
    const group = (await screen.findAllByRole('button', { expanded: true })).find((button) => button.classList.contains('web-group-toggle'))!
    expect(group.textContent).toMatch(/1$/)
    expect(screen.queryByText('Clear')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Collapse all' }))
    expect(group.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryAllByRole('button', { name: 'Delete from history' })).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: 'Expand all' }))
    expect(screen.getAllByRole('button', { name: 'Delete from history' })).toHaveLength(1)
    fireEvent.click(group)
    expect(group.getAttribute('aria-expanded')).toBe('false')
    fireEvent.contextMenu(group)
    await waitFor(() => expect(menus).toHaveLength(1))
    const items = menus[0] as { id?: string; icon?: unknown; onSelect?: () => void }[]
    expect(items.map((item) => item.id)).toEqual(['toggle', undefined, 'delete'])
    act(() => items[0].onSelect!())
    expect(group.getAttribute('aria-expanded')).toBe('true')
    fireEvent.click(screen.getByTitle('Reading list'))
    expect(screen.getByRole('button', { name: 'Add current page' }).hasAttribute('disabled')).toBe(true)
    expect(screen.queryByText('+ Add current page')).toBeNull()
    fireEvent.click(screen.getByTitle('Favorites'))
    expect([...document.querySelectorAll('.web-list-tools .web-tool-btn')].map((button) => button.getAttribute('aria-label'))).toEqual(['Expand all', 'New folder', 'Add current page'])
    fireEvent.click(screen.getByRole('button', { name: 'New folder' }))
    await waitFor(() => expect(store.getSnapshot().favoriteFolders).toHaveLength(1))
    cleanup()
    dispose()
  })

  it('redraws Timeline times for a date format change and ignores other host state', async () => {
    const mock = createMockValleyApi()
    const dispose = register(mock.api)
    await tick()
    const store = getStore()!
    store.reportUrl(store.openTab(''), 'https://one.example/')
    await waitFor(() => expect(store.getSnapshot().history).toHaveLength(1))
    let renders = 0
    render(React.createElement(React.Profiler, { id: 'panel', onRender: () => { renders++ } }, React.createElement(panelView(mock.api))))
    fireEvent.click(screen.getByTitle('Timeline'))
    const stamp = (): string => document.querySelector('.web-list-ts')!.textContent!
    const day = new Date(store.getSnapshot().history[0].ts)
    const pad = (n: number): string => String(n).padStart(2, '0')
    act(() => mock.emitState({ dateFormat: 'yyyy-mm-dd' }))
    expect(stamp()).toContain(`${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`)
    const before = renders
    act(() => mock.emitState({ activePath: 'Notes/other.md' }))
    expect(renders).toBe(before)
    cleanup()
    dispose()
  })

  it('deletes one Timeline entry directly and a whole Timeline group after Delete is chosen', async () => {
    const { api, confirmations } = createMockValleyApi()
    const dispose = register(api)
    await tick()
    const store = getStore()!
    const tab = store.openTab('')
    for (const url of ['https://one.example/', 'https://two.example/', 'https://three.example/']) store.reportUrl(tab, url)
    await waitFor(() => expect(store.getSnapshot().history).toHaveLength(3))
    render(React.createElement(panelView(api)))
    fireEvent.click(screen.getByTitle('Timeline'))
    fireEvent.click((await screen.findAllByRole('button', { name: 'Delete from history' }))[0])
    await waitFor(() => expect(store.getSnapshot().history.map((entry) => entry.url)).toEqual(['https://two.example/', 'https://one.example/']))
    expect(document.querySelector('[title*="example/"]')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Delete these entries' }))
    await waitFor(() => expect(confirmations).toHaveLength(1))
    expect(store.getSnapshot().history).toHaveLength(2)
    vi.mocked(api.ui.confirm).mockResolvedValueOnce('delete')
    fireEvent.click(screen.getByRole('button', { name: 'Delete these entries' }))
    await waitFor(() => expect(store.getSnapshot().history).toEqual([]))
    expect(vi.mocked(api.ui.confirm).mock.calls[1][0]).toMatchObject({
      message: 'This removes 2 entries from the browsing history.',
      actions: [
        { label: 'Cancel', value: 'cancel', variant: 'ghost' },
        { label: 'Delete', value: 'delete', variant: 'danger' }
      ]
    })
    expect(await store.readHistory('default')).toEqual([])
    cleanup()
    dispose()
  })
})

describe('web store (private profile + active-list snapshot)', () => {
  it('a private (Incognito) profile records no history', async () => {
    const { api } = createMockValleyApi()
    const store = createStore(api)
    await store.loadConfig() // seeds the private Incognito profile
    store.setActiveProfile(INCOGNITO_PROFILE_ID)
    const incog = store.openTab('')
    store.reportUrl(incog, 'https://private.example')
    expect(await store.readHistory(INCOGNITO_PROFILE_ID)).toHaveLength(0)

    // A normal profile still logs.
    store.setActiveProfile('default')
    const normal = store.openTab('')
    store.reportUrl(normal, 'https://public.example')
    expect((await store.readHistory('default')).map((e) => e.url)).toEqual(['https://public.example'])
  })

  it('snapshot favorites/history mirror the active profile and refresh on switch', async () => {
    const { api } = createMockValleyApi()
    const store = createStore(api)
    await store.loadConfig()
    await store.toggleFavorite('default', { url: 'https://d.example', title: 'D', ts: 1 })
    expect(store.getSnapshot().favorites.map((f) => f.url)).toEqual(['https://d.example'])

    const t = store.openTab('')
    store.reportUrl(t, 'https://timeline.example')
    expect(store.getSnapshot().history.map((h) => h.url)).toEqual(['https://timeline.example'])

    // Switching to Incognito swaps in its (empty) lists.
    store.setActiveProfile(INCOGNITO_PROFILE_ID)
    await tick()
    expect(store.getSnapshot().favorites).toEqual([])
    expect(store.getSnapshot().history).toEqual([])

    // Switching back restores the default profile's lists.
    store.setActiveProfile('default')
    await tick()
    expect(store.getSnapshot().favorites.map((f) => f.url)).toEqual(['https://d.example'])
    expect(store.getSnapshot().history.map((h) => h.url)).toEqual(['https://timeline.example'])
  })

  // Settings → Profiles counts every profile, not just the active one, so the
  // rows must read from the per-profile caches rather than the snapshot.
  it('profileStats counts a non-active profile once its lists are hydrated', async () => {
    const { api } = createMockValleyApi()
    const store = createStore(api)
    await store.loadConfig()
    const fungi = store.addProfile('Fungi')
    const spores = store.addProfile('Spores')
    store.setActiveProfile(spores)

    await store.toggleFavorite(fungi, { url: 'https://a.example', title: 'A', ts: 1 })
    await store.addToReadingList(fungi, { url: 'https://b.example', title: 'B', ts: 2 })

    await store.ensureProfileLoaded(fungi)
    expect(store.getSnapshot().activeProfileId).not.toBe(fungi)
    expect(store.profileStats(fungi)).toEqual({ favorites: 1, reading: 1, history: 0 })
    expect(store.profileStats(INCOGNITO_PROFILE_ID)).toEqual({ favorites: 0, reading: 0, history: 0 })
  })
})

// Electron throws from every `webContents` reader between mounting a <webview>
// and its `dom-ready`. `Page.tsx` publishes its navigation controller from an
// effect that runs inside exactly that window on a freshly opened tab, so an
// unguarded `canGoBack` took the whole plugin view down with it.
describe('web store (guest not yet dom-ready)', () => {
  const notReady = (): never => {
    throw new Error('The WebView must be attached to the DOM and the dom-ready event emitted before this method can be called.')
  }

  it('answers the nav controller instead of throwing', () => {
    const { api } = createMockValleyApi()
    const store = createStore(api)
    const id = store.openTab('https://example.com')
    const views = (store as unknown as { views: Map<string, unknown> }).views
    views.set(id, { canGoBack: notReady, canGoForward: notReady, goBack: notReady, goForward: notReady, reload: notReady })

    expect(store.canGoBack(id)).toBe(false)
    expect(store.canGoForward(id)).toBe(false)
    expect(() => store.goBack(id)).not.toThrow()
    expect(() => store.goForward(id)).not.toThrow()
    expect(() => store.reload(id)).not.toThrow()
  })
})

describe('web store (ad-block sync)', () => {
  const adblockCalls = (api: ReturnType<typeof createMockValleyApi>['api']): unknown[] => vi.mocked(api.backend.call).mock.calls.filter(([method]) => method === 'filter.configure').map(([, payload]) => payload)

  it('coalesces a burst of filter-list edits into one engine rebuild', async () => {
    vi.useFakeTimers()
    try {
      const { api, driverCalls } = createMockValleyApi()
      const store = createStore(api)
      await store.loadConfig()
      vi.mocked(api.backend.call).mockClear()
      driverCalls.length = 0

      store.setProfileAdblockSetting('default', 'adblockRules', 'https://one.example/list.txt')
      store.setProfileAdblockSetting('default', 'adblockRules', 'https://one.example/list.txt\nhttps://two.example/list.txt')
      store.setProfileAdblockSetting('default', 'adblockFrequency', 3)
      expect(adblockCalls(api)).toEqual([])

      await store.flushProfiles()
      vi.advanceTimersByTime(500)
      const pushed = adblockCalls(api)
      expect(pushed).toHaveLength(1)
      expect(pushed[0]).toMatchObject({ profiles: expect.arrayContaining([{
        partition: 'persist:web-default',
        enabled: true,
        rules: 'https://one.example/list.txt\nhttps://two.example/list.txt',
        frequencyDays: 3
      }]) })
    } finally {
      vi.useRealTimers()
    }
  })

  it('flushes a pending push when the plugin session is torn down', async () => {
    vi.useFakeTimers()
    try {
      const { api, driverCalls } = createMockValleyApi()
      const store = createStore(api)
      await store.loadConfig()
      vi.mocked(api.backend.call).mockClear()
      driverCalls.length = 0

      store.setProfileAdblockSetting('default', 'adblockEnabled', false)
      expect(adblockCalls(api)).toEqual([])

      await store.flushProfiles()
      await store.dispose()
      expect(adblockCalls(api)).toHaveLength(1)
      expect(adblockCalls(api)[0]).toMatchObject({ profiles: expect.arrayContaining([expect.objectContaining({
        partition: 'persist:web-default',
        enabled: false
      })]) })
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('clipping document revisions', () => {
  const path = 'Clippings/Forest field notes.md'
  const prior = '---\ntitle: Preserved\n---\nUnsaved ä ö ü observation\n'
  const disposers: Array<() => Promise<void>> = []
  const fixture = (existing = true) => {
    const mock = createMockValleyApi({
      realm: { path: '/mock/forest', name: 'forest', displayName: 'forest' },
      files: existing ? { [path]: prior } : {}
    })
    initRuntime(mock.api)
    const store = createStore(mock.api)
    vi.spyOn(store, 'browserReadHtml').mockResolvedValue({ ok: true, data: {
      url: 'https://example.test/forest', title: 'Forest field notes',
      html: `<html><head><title>Forest field notes</title></head><body><article><h1>Forest field notes</h1><p>${'The forest study records moss, ferns and diverse woodland habitats. '.repeat(8)}</p></article></body></html>`
    } })
    const unregister = registerWebCommands(mock.api, store, createWebFetcher(mock.api, store))
    disposers.push(async () => { await unregister(); await disposeStore(mock.api, store) })
    const clip = (collision = 'overwrite') => mock.api.commands.execute('surfing:clip', { instanceId: 'source', collision })
    const runClip = () => { const command = mock.commands.find(entry => entry.id === 'clip' || entry.id.endsWith(':clip'))!; return command.run(command.input!.parse({ instanceId: 'source', collision: 'overwrite' }), { caller: 'agent' }) }
    return { ...mock, store, unregister, clip, runClip }
  }
  afterEach(async () => { for (const dispose of disposers.splice(0)) await dispose() })

  it('refuses an unreadable source tab in its revision observation as not-applied', async () => {
    const mock = fixture()
    const command = mock.commands.find(entry => entry.id === 'clip' || entry.id.endsWith(':clip'))!
    const observe = () => (command.revision as (input: unknown) => Promise<unknown>)(command.input!.parse({ instanceId: 'source' }))
    vi.mocked(mock.store.browserReadHtml).mockResolvedValue({ ok: false, error: 'Tab closed', code: 'TARGET_NOT_FOUND', outcome: 'not-applied' } as never)
    await expect(observe()).rejects.toMatchObject({ code: 'TARGET_NOT_FOUND', outcome: 'not-applied', retryable: false, message: 'Tab closed' })
    vi.mocked(mock.store.browserReadHtml).mockResolvedValue({ ok: false, error: 'Page unreadable' } as never)
    await expect(observe()).rejects.toMatchObject({ code: 'ACTION_UNAVAILABLE', outcome: 'not-applied', retryable: false })
    expect(mock.api.realm.writeTextDocumentGuarded).not.toHaveBeenCalled()
    expect(mock.api.realm.createTextDocumentGuarded).not.toHaveBeenCalled()
  })

  it('uses editor snapshots and alternates exact undo/redo receipts without disk-only reads', async () => {
    const mock = fixture()
    const disk = vi.spyOn(mock.api.realm, 'readFile').mockRejectedValue(new Error('Disk-only read'))
    const read = vi.spyOn(mock.api.realm, 'readTextDocument')
    expect(await mock.clip()).toMatchObject({ ok: true, value: { relPath: path } })
    const content = vi.mocked(mock.api.realm.writeTextDocumentGuarded).mock.calls[0][1]
    expect(content).toContain('woodland habitats')
    expect(disk).not.toHaveBeenCalled()
    expect(read).toHaveBeenCalledOnce()
    await mock.busUndo[0].undo()
    expect(vi.mocked(mock.api.realm.writeTextDocumentGuarded).mock.calls.at(-1)?.[1]).toBe(prior)
    await mock.busUndo[0].redo!()
    expect(vi.mocked(mock.api.realm.writeTextDocumentGuarded).mock.calls.at(-1)?.[1]).toBe(content)
    await mock.busUndo[0].undo()
    expect(read).toHaveBeenCalledOnce()
    expect(mock.api.realm.writeFile).not.toHaveBeenCalled()
  })

  it.each(['error', 'missing'] as const)('does not overwrite when the editor snapshot is %s', async outcome => {
    const mock = fixture()
    const read = vi.spyOn(mock.api.realm, 'readTextDocument')
    if (outcome === 'error') read.mockRejectedValue(new Error('Read failed'))
    else read.mockResolvedValue(null)
    expect((await mock.clip()).ok).toBe(false)
    expect(mock.api.realm.writeTextDocumentGuarded).not.toHaveBeenCalled()
    expect(mock.api.realm.writeFileGuarded).not.toHaveBeenCalled()
    expect(await mock.api.realm.readFile(path)).toBe(prior)
  })

  it('rejects a change after capture without overwriting it', async () => {
    const mock = fixture()
    const write = vi.mocked(mock.api.realm.writeTextDocumentGuarded).getMockImplementation()!
    vi.mocked(mock.api.realm.writeTextDocumentGuarded).mockImplementationOnce(async (...args) => {
      await mock.api.realm.writeFile(path, 'Newer editor draft')
      return write(...args)
    })
    await expect(mock.runClip()).rejects.toMatchObject({ code: 'REVISION_CONFLICT', outcome: 'not-applied' })
    expect(await mock.api.realm.readFile(path)).toBe('Newer editor draft')
    expect(mock.busUndo).toHaveLength(0)
  })

  it('reports refusals before any write as not-applied and an unverified write as unknown', async () => {
    const mock = fixture()
    vi.mocked(mock.store.browserReadHtml).mockResolvedValueOnce({ ok: true, data: { url: 'https://example.test/empty', title: 'Empty', html: '<html><body></body></html>' } })
    await expect(mock.runClip()).rejects.toMatchObject({ code: 'ACTION_UNAVAILABLE', outcome: 'not-applied' })
    vi.mocked(mock.store.browserReadHtml).mockResolvedValueOnce({ ok: false, error: 'Page unavailable' })
    await expect(mock.runClip()).rejects.toMatchObject({ code: 'ACTION_UNAVAILABLE', outcome: 'not-applied' })
    expect(mock.api.realm.writeTextDocumentGuarded).not.toHaveBeenCalled()
    vi.mocked(mock.api.realm.writeTextDocumentGuarded).mockResolvedValueOnce({ ok: false, reason: 'stale' })
    await expect(mock.runClip()).rejects.toMatchObject({ code: 'REVISION_CONFLICT', outcome: 'not-applied' })
    vi.mocked(mock.api.realm.writeTextDocumentGuarded).mockResolvedValueOnce({ ok: false, reason: 'error' })
    await expect(mock.runClip()).rejects.toMatchObject({ code: 'EFFECT_UNVERIFIED', outcome: 'unknown' })
    expect(await mock.api.realm.readFile(path)).toBe(prior)
    expect(mock.busUndo).toHaveLength(0)
  })

  it('reports clip undo/redo refusals before any realm effect as not-applied and unverified replays as unknown', async () => {
    const mock = fixture()
    await mock.clip()
    const write = vi.mocked(mock.api.realm.writeTextDocumentGuarded)
    write.mockResolvedValueOnce({ ok: false, reason: 'stale' })
    await expect(mock.busUndo[0].undo()).rejects.toMatchObject({ code: 'REVISION_CONFLICT', outcome: 'not-applied', retryable: false })
    await expect(mock.busUndo[0].undo()).rejects.toMatchObject({ code: 'ACTION_UNAVAILABLE', outcome: 'not-applied', retryable: false })
    await expect(mock.busUndo[0].redo!()).rejects.toMatchObject({ code: 'ACTION_UNAVAILABLE', outcome: 'not-applied', retryable: false })
    expect(write).toHaveBeenCalledTimes(2)

    const unverified = fixture()
    await unverified.clip()
    vi.mocked(unverified.api.realm.writeTextDocumentGuarded).mockResolvedValueOnce({ ok: false, reason: 'error' })
    await expect(unverified.busUndo[0].undo()).rejects.toMatchObject({ code: 'EFFECT_UNVERIFIED', outcome: 'unknown' })

    const created = fixture(false)
    await created.clip()
    vi.mocked(created.api.realm.trashTextDocumentGuarded).mockResolvedValueOnce({ ok: false, reason: 'conflict', current: null })
    await expect(created.busUndo[0].undo()).rejects.toMatchObject({ code: 'REVISION_CONFLICT', outcome: 'not-applied' })
    const recreated = fixture(false)
    await recreated.clip()
    await recreated.busUndo[0].undo()
    vi.mocked(recreated.api.realm.createTextDocumentGuarded).mockResolvedValueOnce({ ok: false, reason: 'conflict' })
    await expect(recreated.busUndo[0].redo!()).rejects.toMatchObject({ code: 'REVISION_CONFLICT', outcome: 'not-applied' })
    const lost = fixture(false)
    await lost.clip()
    vi.mocked(lost.api.realm.trashTextDocumentGuarded).mockResolvedValueOnce({ ok: false, reason: 'error' })
    await expect(lost.busUndo[0].undo()).rejects.toMatchObject({ code: 'EFFECT_UNVERIFIED', outcome: 'unknown' })
  })

  it.each(['undo', 'redo'] as const)('rejects %s after an edit/revert ABA without renewing authority', async direction => {
    const mock = fixture()
    await mock.clip()
    if (direction === 'redo') await mock.busUndo[0].undo()
    const content = await mock.api.realm.readFile(path)
    await mock.api.realm.writeFile(path, `${content}new`)
    await mock.api.realm.writeFile(path, content)
    const read = vi.spyOn(mock.api.realm, 'readTextDocument')
    await expect(mock.busUndo[0][direction]!()).rejects.toThrow()
    expect(read).not.toHaveBeenCalled()
    expect(await mock.api.realm.readFile(path)).toBe(content)
  })

  it('preserves a committed write with newer typing and withholds undo authority', async () => {
    const mock = fixture()
    const write = vi.mocked(mock.api.realm.writeTextDocumentGuarded).getMockImplementation()!
    vi.mocked(mock.api.realm.writeTextDocumentGuarded).mockImplementationOnce(async (...args) => {
      const result = await write(...args)
      if (!result.ok) return result
      await mock.api.realm.writeFile(path, `${args[1]}Newer typing`)
      return { ok: true, revisionToken: null, editorConflict: true }
    })
    expect((await mock.clip()).ok).toBe(true)
    await expect(mock.busUndo[0].undo()).rejects.toThrow()
    expect(await mock.api.realm.readFile(path)).toContain('Newer typing')
  })

  it('creates only into an absent path and never overwrites an occupied redo target', async () => {
    const mock = fixture(false)
    expect((await mock.clip()).ok).toBe(true)
    expect(mock.api.realm.createTextDocumentGuarded).toHaveBeenCalledWith(path, expect.any(String))
    await mock.busUndo[0].undo()
    await mock.api.realm.writeFile(path, 'Replacement')
    await expect(mock.busUndo[0].redo!()).rejects.toThrow()
    expect(await mock.api.realm.readFile(path)).toBe('Replacement')
  })

  it('alternates creation and guarded trash using returned receipts without rereading', async () => {
    const mock = fixture(false)
    const read = vi.spyOn(mock.api.realm, 'readTextDocument')
    expect((await mock.clip()).ok).toBe(true)
    const content = await mock.api.realm.readFile(path)
    await mock.busUndo[0].undo()
    await mock.busUndo[0].redo!()
    expect(await mock.api.realm.readFile(path)).toBe(content)
    await mock.busUndo[0].undo()
    expect(mock.api.realm.createTextDocumentGuarded).toHaveBeenCalledTimes(2)
    expect(mock.api.realm.trashTextDocumentGuarded).toHaveBeenCalledTimes(2)
    expect(read).not.toHaveBeenCalled()
    expect(mock.driverCalls.some(call => call.method === 'deleteMarkdown')).toBe(false)
  })

  it('preserves edits made before a create acknowledgement without renewing undo authority', async () => {
    const mock = fixture(false)
    const create = vi.mocked(mock.api.realm.createTextDocumentGuarded).getMockImplementation()!
    vi.mocked(mock.api.realm.createTextDocumentGuarded).mockImplementationOnce(async (...args) => {
      const result = await create(...args)
      await mock.api.realm.writeFile(path, `${args[1]}Newer typing`)
      return result
    })
    expect((await mock.clip()).ok).toBe(true)
    await expect(mock.busUndo[0].undo()).rejects.toThrow()
    expect(await mock.api.realm.readFile(path)).toContain('Newer typing')
  })

  it('does not fall back to deletion or retry when the host rejects a dirty editor', async () => {
    const mock = fixture(false)
    await mock.clip()
    const content = await mock.api.realm.readFile(path)
    vi.mocked(mock.api.realm.trashTextDocumentGuarded).mockResolvedValueOnce({ ok: false, reason: 'stale' })
    await expect(mock.busUndo[0].undo()).rejects.toThrow()
    await expect(mock.busUndo[0].undo()).rejects.toThrow()
    expect(mock.api.realm.trashTextDocumentGuarded).toHaveBeenCalledOnce()
    expect(await mock.api.realm.readFile(path)).toBe(content)
    expect(mock.driverCalls.some(call => call.method === 'deleteMarkdown')).toBe(false)
  })

  it.each([true, false])('does not replay committed trash with recoverySaved=%s', async recoverySaved => {
    const mock = fixture(false)
    await mock.clip()
    const trash = vi.mocked(mock.api.realm.trashTextDocumentGuarded).getMockImplementation()!
    vi.mocked(mock.api.realm.trashTextDocumentGuarded).mockImplementationOnce(async (...args) => {
      const result = await trash(...args)
      return result.ok ? { ...result, editorConflict: true, recoverySaved } : result
    })
    await expect(mock.busUndo[0].undo()).rejects.toThrow('file was deleted')
    await expect(mock.busUndo[0].undo()).rejects.toThrow()
    await expect(mock.busUndo[0].redo!()).rejects.toThrow()
    expect(mock.api.realm.trashTextDocumentGuarded).toHaveBeenCalledOnce()
    expect(mock.api.realm.createTextDocumentGuarded).toHaveBeenCalledOnce()
  })

  it('does not retry an uncertain physical trash result', async () => {
    const mock = fixture(false)
    await mock.clip()
    const trash = vi.mocked(mock.api.realm.trashTextDocumentGuarded).getMockImplementation()!
    vi.mocked(mock.api.realm.trashTextDocumentGuarded).mockImplementationOnce(async (...args) => { await trash(...args); throw new Error('Acknowledgement lost') })
    await expect(mock.busUndo[0].undo()).rejects.toThrow('Acknowledgement lost')
    await expect(mock.busUndo[0].undo()).rejects.toThrow()
    expect(mock.api.realm.trashTextDocumentGuarded).toHaveBeenCalledOnce()
  })

  it('joins a held document read on disposal and stops its subsequent write', async () => {
    const mock = fixture()
    const read = mock.api.realm.readTextDocument
    let release!: () => void
    const held = new Promise<void>(resolve => { release = resolve })
    vi.spyOn(mock.api.realm, 'readTextDocument').mockImplementationOnce(async target => { const value = await read(target); await held; return value })
    const clipping = mock.clip()
    await vi.waitFor(() => expect(mock.api.realm.readTextDocument).toHaveBeenCalled())
    const ended = vi.fn()
    const closing = mock.unregister().then(ended)
    try {
      await Promise.resolve()
      expect(ended).not.toHaveBeenCalled()
      release()
      await expect(clipping).resolves.toMatchObject({ ok: false })
      await closing
      expect(mock.api.realm.writeTextDocumentGuarded).not.toHaveBeenCalled()
    } finally { release() }
  })

  it('revokes held work after the realm returns A to B to A', async () => {
    const mock = fixture()
    const read = mock.api.realm.readTextDocument
    let release!: () => void
    const held = new Promise<void>(resolve => { release = resolve })
    vi.spyOn(mock.api.realm, 'readTextDocument').mockImplementationOnce(async target => { const value = await read(target); await held; return value })
    const clipping = mock.clip()
    await vi.waitFor(() => expect(mock.api.realm.readTextDocument).toHaveBeenCalled())
    const origin = mock.api.getState().realm
    mock.emitState({ realm: { path: '/mock/other', name: 'other', displayName: 'other' } })
    mock.emitState({ realm: origin })
    release()
    await expect(clipping).resolves.toMatchObject({ ok: false })
    expect(mock.api.realm.writeTextDocumentGuarded).not.toHaveBeenCalled()
  })

  it('does not dispatch the same undo twice while its write is pending', async () => {
    const mock = fixture()
    await mock.clip()
    const write = vi.mocked(mock.api.realm.writeTextDocumentGuarded).getMockImplementation()!
    let release!: () => void
    const held = new Promise<void>(resolve => { release = resolve })
    vi.mocked(mock.api.realm.writeTextDocumentGuarded).mockImplementationOnce(async (...args) => { await held; return write(...args) })
    const undoing = mock.busUndo[0].undo()
    await vi.waitFor(() => expect(mock.api.realm.writeTextDocumentGuarded).toHaveBeenCalledTimes(2))
    try {
      await expect(mock.busUndo[0].undo()).rejects.toThrow()
      release()
      await undoing
      expect(mock.api.realm.writeTextDocumentGuarded).toHaveBeenCalledTimes(2)
    } finally { release() }
  })

  it('joins an accepted write through its known result after disposal begins', async () => {
    const mock = fixture()
    const write = vi.mocked(mock.api.realm.writeTextDocumentGuarded).getMockImplementation()!
    let release!: () => void
    const held = new Promise<void>(resolve => { release = resolve })
    vi.mocked(mock.api.realm.writeTextDocumentGuarded).mockImplementationOnce(async (...args) => { await held; return write(...args) })
    const clipping = mock.clip()
    await vi.waitFor(() => expect(mock.api.realm.writeTextDocumentGuarded).toHaveBeenCalled())
    const ended = vi.fn()
    const closing = mock.unregister().then(ended)
    try {
      await Promise.resolve()
      expect(ended).not.toHaveBeenCalled()
      release()
      await expect(clipping).resolves.toMatchObject({ ok: true })
      await closing
      await expect(mock.busUndo[0].undo()).rejects.toThrow()
      expect(mock.api.realm.writeTextDocumentGuarded).toHaveBeenCalledOnce()
    } finally { release() }
  })
})

describe('plain click opens in the same tab, Mod or middle click in a new tab', () => {
  const auxClick = (element: Element) => fireEvent(element, new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 }))
  const panel = (api: ReturnType<typeof createMockValleyApi>['api']) => (api.registerView as unknown as { mock: { calls: [string, React.ComponentType][] } }).mock.calls
    .find(([id]) => id === 'surfing.panel')![1]

  it('opens a website link in place and in a new tab when the link broker asks for one', async () => {
    const { api } = createMockValleyApi()
    const dispose = register(api)
    const handler = vi.mocked(api.links.register).mock.calls.find(([entry]) => entry.id === 'browse')![0]
    const target = { category: 'website' as const, value: 'https://example.com/survey' }
    expect(await handler.open(target)).toEqual({ status: 'opened' })
    expect(await handler.open(target, { newTab: false })).toEqual({ status: 'opened' })
    expect(await handler.open(target, { newTab: true })).toEqual({ status: 'opened' })
    expect(vi.mocked(api.workspace.openMainTab).mock.calls.map(([options]) => options)).toEqual([
      { instanceId: expect.any(String), title: 'https://example.com/survey' },
      { instanceId: expect.any(String), title: 'https://example.com/survey' },
      { instanceId: expect.any(String), title: 'https://example.com/survey', newTab: true }
    ])
    dispose()
  })

  it('opens a Timeline entry in the focused web tab, and in a new tab on Mod or middle click as the platform defines Mod', async () => {
    const { api } = createMockValleyApi()
    const dispose = register(api)
    await tick()
    const store = getStore()!
    const tab = store.openTab('')
    store.reportUrl(tab, 'https://history.example/')
    await waitFor(() => expect(store.getSnapshot().history).toHaveLength(1))
    const focused = store.openTab('https://canopy.example/')
    publishWebContext({ instanceId: focused, url: 'https://canopy.example/', title: 'Canopy' })
    render(React.createElement(panel(api)))
    fireEvent.click(screen.getByTitle('Timeline'))
    const row = (await screen.findAllByRole('button')).find((button) => button.classList.contains('web-list-open'))!
    const openMainTab = vi.mocked(api.workspace.openMainTab)
    openMainTab.mockClear()
    const navigate = vi.spyOn(store, 'navigate')
    fireEvent.click(row)
    expect(navigate).toHaveBeenLastCalledWith(focused, 'https://history.example/')
    expect(openMainTab).not.toHaveBeenCalled()
    fireEvent.click(row, { ctrlKey: true })
    auxClick(row)
    expect(openMainTab.mock.calls.map(([options]) => options?.newTab)).toEqual([true, true])
    openMainTab.mockClear()
    api.ui.hasModKey = vi.fn(() => false)
    fireEvent.click(row, { metaKey: true })
    expect(navigate).toHaveBeenCalledTimes(2)
    expect(openMainTab).not.toHaveBeenCalled()
    act(() => clearWebContext(focused))
    fireEvent.click(row)
    expect(openMainTab).toHaveBeenCalledTimes(1)
    expect(openMainTab.mock.calls[0][0]).toEqual({ instanceId: expect.any(String), title: 'https://history.example/' })
    cleanup()
    dispose()
  })
})

describe('per-profile Private and Assistant', () => {
  afterEach(() => { cleanup() })

  it('runs a private profile in memory with no Timeline and a fixed tab title, keeping its favorites', async () => {
    const { api, datasets } = createMockValleyApi({ manifest: { id: 'surfing' } })
    vi.spyOn(api.drivers.browser, 'bindPartition').mockResolvedValue({ ok: true })
    const clear = vi.spyOn(api.drivers.browser, 'clearData').mockResolvedValue({ ok: true })
    const dispose = register(api)
    await tick()
    const store = getStore()!
    const fungi = store.addProfile('Fungi')
    await store.flushProfiles()
    store.setActiveProfile(fungi)
    await store.toggleFavorite(fungi, { url: 'https://fav.example/', title: 'Fav', ts: 1 })
    const tab = store.openTab('', fungi)
    expect(store.guestTarget(tab)?.partition).toBe(`persist:web_${fungi}`)
    store.reportUrl(tab, 'https://before.example/')
    await waitFor(() => expect(store.getSnapshot().history).toHaveLength(1))
    await api.backend.call('data.history.append', { profileId: fungi, page: { url: 'https://stored.example/', title: 'Stored', ts: 1 }, id: 'stored-visit' })
    expect((datasets.get('surfing.visits') ?? []).filter((row) => row.profileId === fungi).length).toBeGreaterThan(0)
    clear.mockClear()

    await store.patchProfileSettings(fungi, { private: true })
    expect(clear).toHaveBeenCalledWith(`persist:web_${fungi}`)
    expect(store.guestTarget(tab)?.partition).toBe(`web_${fungi}`)
    expect(store.getSnapshot().history).toEqual([])
    expect((datasets.get('surfing.visits') ?? []).filter((row) => row.profileId === fungi)).toEqual([])
    store.reportUrl(tab, 'https://after.example/')
    await tick()
    expect(store.getSnapshot().history).toEqual([])
    expect(await store.readHistory(fungi)).toEqual([])
    expect((datasets.get('surfing.visits') ?? []).filter((row) => row.profileId === fungi)).toEqual([])
    expect(store.getSnapshot().favorites.map((page) => page.url)).toEqual(['https://fav.example/'])
    store.setTitle(tab, 'Secret search')
    expect(api.workspace.setMainTabTitle).toHaveBeenLastCalledWith('Private tab', tab)
    render(React.createElement((api.registerView as unknown as { mock: { calls: [string, React.ComponentType][] } }).mock.calls.find(([id]) => id === 'surfing.panel')![1]))
    fireEvent.click(screen.getByRole('button', { name: 'Timeline' }))
    expect(document.body.textContent).toContain('Private tabs keep nothing')

    clear.mockClear()
    act(() => { store.closeTab(tab) })
    await waitFor(() => expect(clear).toHaveBeenCalledWith(`web_${fungi}`))
    expect(clear).not.toHaveBeenCalledWith(`persist:web_${fungi}`)
    dispose()
  })

  it('hides a profile with Assistant off from the assistant and refuses its tabs by name', async () => {
    const { api } = createMockValleyApi({ manifest: { id: 'surfing' } })
    const dispose = register(api)
    await tick()
    const store = getStore()!
    const work = store.addProfile('Work')
    await store.flushProfiles()
    const shared = store.openTab('https://shared.example/', 'default')
    const closed = store.openTab('https://work.example/', work)
    const incognito = store.openTab('https://private.example/', INCOGNITO_PROFILE_ID)
    const guests = [shared, closed, incognito].map((tab, index) => {
      const guestId = `bf52c51e-0a38-4e22-91d1-6b763ef41d4${index}`
      store.bindGuest(tab).onReady({ type: 'ready', guestId, url: store.getTab(tab)!.url, audible: false })
      return { guestId, url: store.getTab(tab)!.url, title: '' }
    })
    vi.spyOn(api.drivers.browser, 'list').mockResolvedValue({ ok: true, data: { guests } })
    await store.patchProfileSettings(work, { assistant: false })

    expect(store.assistantProfiles().map((profile) => profile.id)).toEqual(['default'])
    const listed = await api.commands.executeOwn('browser-list-tabs')
    expect(listed).toMatchObject({ ok: true, value: { tabs: [expect.objectContaining({ instanceId: shared, profileId: 'default', profile: 'Default' })] } })
    expect((listed as { value: { tabs: unknown[] } }).value.tabs).toHaveLength(1)
    expect(await api.commands.executeOwn('browser-list-profiles')).toMatchObject({ ok: true, value: { profiles: [{ id: 'default', name: 'Default', private: false }] } })

    const refusal = await store.browserReadText(closed)
    expect(refusal).toMatchObject({ ok: false, code: 'ACTION_UNAVAILABLE' })
    expect(refusal.error).toContain('“Work”')
    expect(refusal.error).toContain('Settings → Surfing → Profiles → Work')
    expect(await api.commands.executeOwn('browser-switch-tab', { instanceId: closed })).toMatchObject({ ok: false })
    expect(await api.commands.executeOwn('browser-open-tab', { url: 'https://work.example/next', profile: 'Work' })).toMatchObject({ ok: false })
    expect(Object.values(store.getSnapshot().tabs).filter((tab) => tab.profileId === work)).toHaveLength(1)
    expect(await api.commands.executeOwn('browser-open-tab', { url: 'https://x.example/', profile: INCOGNITO_PROFILE_ID })).toMatchObject({ ok: false })
    expect(await api.commands.executeOwn('browser-open-tab', { url: 'https://x.example/', profile: 'Nowhere' })).toMatchObject({ ok: false })
    dispose()
  })

  it('hides the sidebar Assistant list while the shown profile has Assistant off, falling back to Favorites', async () => {
    const { api } = createMockValleyApi({ manifest: { id: 'surfing' } })
    const dispose = register(api)
    await tick()
    const store = getStore()!
    render(React.createElement((api.registerView as unknown as { mock: { calls: [string, React.ComponentType][] } }).mock.calls.find(([id]) => id === 'surfing.panel')![1]))
    fireEvent.click(screen.getByRole('button', { name: 'Agent' }))
    expect(screen.getByRole('button', { name: 'Agent' })).toHaveAttribute('aria-pressed', 'true')
    await act(async () => { await store.patchProfileSettings('default', { assistant: false }) })
    expect(screen.queryByRole('button', { name: 'Agent' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Favorites' })).toHaveAttribute('aria-pressed', 'true')
    await act(async () => { await store.patchProfileSettings('default', { assistant: true }) })
    expect(screen.getByRole('button', { name: 'Agent' })).toHaveAttribute('aria-pressed', 'false')
    dispose()
  })

  it('opens assistant tabs in the named profile, else the active one when allowed, else the first allowed', async () => {
    const { api } = createMockValleyApi({ manifest: { id: 'surfing' } })
    const dispose = register(api)
    await tick()
    const store = getStore()!
    const work = store.addProfile('Work')
    await store.flushProfiles()
    const profileOf = (result: unknown) => store.getTab((result as { value: { instanceId: string } }).value.instanceId)?.profileId

    const named = await api.commands.executeOwn('browser-open-tab', { url: 'https://a.example/', profile: 'work' })
    expect(named).toMatchObject({ ok: true, value: { profileId: work, profile: 'Work' } })
    expect(profileOf(named)).toBe(work)
    expect(profileOf(await api.commands.executeOwn('browser-open-tab', { url: 'https://b.example/', profile: work }))).toBe(work)

    store.setActiveProfile(work)
    expect(profileOf(await api.commands.executeOwn('browser-open-tab', { url: 'https://c.example/' }))).toBe(work)
    await store.patchProfileSettings(work, { assistant: false })
    expect(profileOf(await api.commands.executeOwn('browser-open-tab', { url: 'https://d.example/' }))).toBe('default')
    await store.patchProfileSettings('default', { assistant: false })
    const none = await api.commands.executeOwn('browser-open-tab', { url: 'https://e.example/' })
    expect(none).toMatchObject({ ok: false })
    expect(JSON.stringify(none)).toContain('No browser profile allows the agent')
    expect(() => store.openAgentTab('https://f.example/')).toThrow('No browser profile allows the agent')
    dispose()
  })
})
