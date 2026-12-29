import { afterEach, describe, expect, it, vi } from 'vitest'
import config from '../config.json'
import { register } from '../src/index'
import { INCOGNITO_PROFILE_ID } from '../src/profiles'
import { getStore, type WebStore } from '../src/store'
import { COMMANDS, createMockValleyApi, inputOf, revisionOf, runCommand } from './mock'

const BROWSER = COMMANDS.filter(({ id }) => id.startsWith('browser-'))
const disposers: Array<() => Promise<void>> = []
afterEach(async () => { for (const dispose of disposers.splice(0)) await dispose(); vi.restoreAllMocks() })

/** The running plugin with the driver's answers in place of a real page. */
async function setup() {
  const mock = createMockValleyApi()
  const dispose = register(mock.api)
  disposers.push(dispose)
  const store = getStore()!
  await store.loadConfig()
  const done = { ok: true as const, data: { info: 'done' } }
  const page = { url: 'https://bird.test', title: 'Bird' }
  const driver = {
    browserSnapshot: vi.spyOn(store, 'browserSnapshot').mockResolvedValue({ ok: true, data: { ...page, count: 0, text: '', elements: [] } }),
    browserReadText: vi.spyOn(store, 'browserReadText').mockResolvedValue({ ok: true, data: { text: 'Forest canopy' } } as never),
    browserScreenshot: vi.spyOn(store, 'browserScreenshot').mockResolvedValue({ ok: true, data: { dataBase64: 'Zm9yZXN0', mime: 'image/png' } } as never),
    ...Object.fromEntries((['browserNavigate', 'browserBack', 'browserForward', 'browserReload', 'browserClick', 'browserType', 'browserSelect', 'browserScroll', 'browserPressKey'] as const)
      .map((method) => [method, vi.spyOn(store, method).mockResolvedValue(done as never)]))
  } as unknown as Record<keyof WebStore, ReturnType<typeof vi.fn>>
  const tab = store.openTab('https://bird.test', 'default')
  return { mock, store, driver, tab, dispose }
}

const inputs = (instanceId: string): Record<string, Record<string, unknown>> => ({
  'browser-list-tabs': {}, 'browser-list-profiles': {}, 'browser-open-tab': { url: 'https://bird.test', profile: '' },
  'browser-switch-tab': { instanceId }, 'browser-snapshot': { instanceId }, 'browser-read-page': { instanceId }, 'browser-screenshot': { instanceId },
  'browser-navigate': { instanceId, url: 'https://bird.test/next' }, 'browser-back': { instanceId }, 'browser-forward': { instanceId }, 'browser-reload': { instanceId },
  'browser-click': { instanceId, ref: 0 }, 'browser-type': { instanceId, ref: 0, text: '', submit: false }, 'browser-select': { instanceId, ref: 0, value: '' },
  'browser-scroll': { instanceId, dx: 0, dy: 0 }, 'browser-press-key': { instanceId, key: 'Enter' }, 'browser-close-tab': { instanceId }
})

describe('the browser commands of an agent', () => {
  it('runs all seventeen with false and empty values, and none once cancelled or stopped', async () => {
    const { mock, store, driver, tab, dispose } = await setup()
    expect(BROWSER).toHaveLength(17)
    expect(BROWSER.filter(({ sideEffect }) => sideEffect === 'read').map(({ id }) => id).sort()).toEqual(['browser-list-profiles', 'browser-list-tabs', 'browser-read-page', 'browser-screenshot', 'browser-snapshot'])
    for (const [id, input] of Object.entries(inputs(tab))) {
      expect(inputOf(id)(input), `${id}: ${JSON.stringify(inputOf(id).errors)}`).toBe(true)
      expect(await mock.api.commands.executeOwn(id, input), id).toMatchObject({ ok: true })
    }
    expect(driver.browserType).toHaveBeenCalledWith(tab, 0, '', false)
    expect(driver.browserScroll).toHaveBeenCalledWith(tab, 0, 0)
    expect(driver.browserNavigate).toHaveBeenCalledWith(tab, 'https://bird.test/next')
    expect(mock.api.workspace.closeMainTab).toHaveBeenCalledWith(tab)

    const next = store.openTab('https://bird.test', 'default'), click = { instanceId: next, ref: 0 }, calls = driver.browserClick.mock.calls.length
    const controller = new AbortController(); controller.abort()
    await expect(runCommand('browser-click', click, { cancellation: controller.signal })).rejects.toThrow()
    await dispose()
    await expect(runCommand('browser-click', click)).rejects.toMatchObject({ code: 'OWNER_CHANGED', outcome: 'not-applied', retryable: false })
    expect(driver.browserClick).toHaveBeenCalledTimes(calls)
  })

  it('gives each a tool, in words that name the tools an agent knows', () => {
    const tools = new Map(config.tools.map(({ command, description }) => [command, description]))
    for (const { id } of BROWSER) expect(tools.get(id), id).toEqual(expect.any(String))
    expect(BROWSER.every(({ agentVisibility }) => agentVisibility !== 'hidden' && agentVisibility !== 'forbidden')).toBe(true)
  })

  it('returns a screenshot with its picture type', async () => {
    const { tab } = await setup()
    expect(await runCommand('browser-screenshot', { instanceId: tab })).toEqual({ dataBase64: 'Zm9yZXN0', mime: 'image/png' })
  })

  it('needs the tab’s id for a page action', () => {
    for (const { id } of BROWSER) if ('instanceId' in inputs('web-1')[id]) expect(inputOf(id)({ ...inputs('web-1')[id], instanceId: undefined }), id).toBe(false)
  })

  it('answers an unknown tab with the open ones, in the run and before the question', async () => {
    const { mock, store, tab, driver } = await setup()
    const guestId = 'bf52c51e-0a38-4e22-91d1-6b763ef41d40'
    store.bindGuest(tab).onReady({ type: 'ready', guestId, url: 'https://bird.test', audible: false })
    vi.spyOn(mock.api.drivers.browser, 'list').mockResolvedValue({ ok: true, data: { guests: [{ guestId, url: 'https://bird.test', title: '' }] } })
    const gone = { code: 'TARGET_NOT_FOUND', outcome: 'not-applied', message: expect.stringMatching(new RegExp(`"nope".*Open tabs: ${tab}\\..*browser_open_tab`)) }
    for (const id of ['browser-switch-tab', 'browser-click', 'browser-close-tab']) {
      await expect(runCommand(id, inputs('nope')[id]), id).rejects.toMatchObject(gone)
      await expect(revisionOf(id, inputs('nope')[id]), id).rejects.toMatchObject(gone)
    }
    await expect(runCommand('browser-snapshot', { instanceId: 'nope' })).rejects.toMatchObject(gone)
    expect(driver.browserClick).not.toHaveBeenCalled()
  })

  it('reaches a tab whose page is not loaded yet, and names a profile that is closed to the agent', async () => {
    const { mock, store, tab } = await setup()
    expect(await revisionOf('browser-switch-tab', { instanceId: tab })).toEqual(await revisionOf('browser-close-tab', { instanceId: tab }))
    await runCommand('browser-switch-tab', { instanceId: tab })
    expect(mock.api.workspace.openMainTab).toHaveBeenLastCalledWith({ instanceId: tab })
    const work = store.addProfile('Work')
    await store.flushProfiles()
    await store.patchProfileSettings(work, { assistant: false })
    const closed = store.openTab('https://work.example/', work), hidden = store.openTab('https://private.example/', INCOGNITO_PROFILE_ID)
    await expect(revisionOf('browser-click', { instanceId: closed, ref: 0 })).rejects.toMatchObject({ code: 'ACTION_UNAVAILABLE', message: expect.stringContaining('“Work”') })
    await expect(revisionOf('browser-click', { instanceId: hidden, ref: 0 })).rejects.toMatchObject({ code: 'TARGET_NOT_FOUND', message: expect.not.stringMatching(/private|incognito/i) })
  })

  it('keeps no address in a revision, which moves with the page', async () => {
    const { store, tab } = await setup()
    const before = await revisionOf('browser-click', { instanceId: tab, ref: 0 })
    expect(JSON.stringify(before)).not.toContain('bird.test')
    store.setTitle(tab, 'Bird (2)')
    expect(await revisionOf('browser-click', { instanceId: tab, ref: 0 })).toEqual(before)
    store.navigate(tab, 'https://bird.test/other')
    expect(await revisionOf('browser-click', { instanceId: tab, ref: 0 })).not.toEqual(before)
  })
})
