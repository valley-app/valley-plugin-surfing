import * as React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import { PLUGIN_SURFACE_V1, type PluginSurfaceProvider } from '@valley/plugin-sdk'
import * as ui from '../src/index'
import config from '../config.json'
import { getStore } from '../src/store'
import { createMockValleyApi } from './mock'

const disposers: Array<() => Promise<void>> = []
afterEach(async () => { cleanup(); for (const dispose of disposers.splice(0)) await dispose(); vi.unstubAllGlobals() })

/** The plugin as Valley starts it for one of these: nothing is loaded yet when the first call arrives. */
function wake() {
  const mock = createMockValleyApi()
  disposers.push(ui.register(mock.api))
  return { ...mock, store: getStore()! }
}

// Valley starts Surfing only when something needs it, so what others reach must stand in config.json.
describe('what works while Surfing sleeps', () => {
  it('is offered for website links and opens one in the active profile', async () => {
    const [link] = config.ui.links
    expect(link).toMatchObject({ id: 'browse', categories: ['website'], route: 'website', state: { url: { from: 'target.value' } } })
    expect(config.ui.routes.website).toMatchObject({ view: 'valley-app.surfing/page', slot: 'main_workspace', state: { required: ['url'] } })
    const { api, store } = wake()
    const surface = api.interop.extensions.providers(PLUGIN_SURFACE_V1).find(({ extension }) => extension.surface === 'main_workspace')!.extension as PluginSurfaceProvider
    // Without an instance this names the one tab Valley opened without one, never a new tab: Valley has to give each link its own.
    await surface.restore({ url: 'https://example.com/first' }, undefined, { route: 'website' })
    await surface.restore({ url: 'https://example.com/survey' }, 'opened', { route: 'website' })
    expect(store.getTab('opened')).toMatchObject({ url: 'https://example.com/survey', profileId: store.getSnapshot().activeProfileId })
    expect(store.getTab('__single')).toMatchObject({ url: 'https://example.com/first' })
    await expect(Promise.resolve().then(() => surface.restore({ url: 'https://example.com', profileId: 'gone' }, 'other'))).rejects.toThrow()
  })

  it('answers another plugin that opens a website', async () => {
    const claim = config.provides.find(({ id }) => id === 'web.navigator')!
    expect(claim).toMatchObject({ backend: { methods: {}, ui: { open: 'openWebsite' } } })
    const { api, store } = wake()
    await ui.openWebsite({ args: [{ url: 'https://example.com/docs', title: 'Docs', newTab: true }] })
    const [opened] = vi.mocked(api.workspace.openMainTab).mock.calls[0]
    expect(opened).toEqual({ instanceId: expect.any(String), title: 'Docs', newTab: true })
    expect(store.getTab(opened!.instanceId!)).toMatchObject({ url: 'https://example.com/docs' })
  })

  it('draws the surfing block', async () => {
    expect(config.ui.codeBlocks).toMatchObject([{ language: 'surfing', view: 'valley-app.surfing/block' }])
    expect(config.ui.views.block).toEqual({ export: 'WebsiteBlockView' })
    vi.stubGlobal('IntersectionObserver', class { observe(): void {} disconnect(): void {} })
    wake()
    await act(async () => { render(<ui.WebsiteBlockView surfaceId="block" code={'https://example.com/page\nheight: 500'} context={null} />) })
    expect(document.querySelector<HTMLElement>('.web-fence')!.style.height).toBe('500px')
    expect(screen.getByText('https://example.com/page')).toBeInTheDocument()
  })
})
