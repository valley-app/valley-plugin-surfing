import { describe, expect, it, vi } from 'vitest'
import { type AgentToolProvider } from '@valley/plugin-sdk'
import type { SurfingBrowserService } from '../src/commands'
import { createMockValleyApi } from './mock'
type MockValleyApi = ReturnType<typeof createMockValleyApi>
import { surfingAgentTools, registerBrowserAgentCommands } from '../src/agentTools'
const providers = new WeakMap<object, AgentToolProvider>()
const buildTools = (api: MockValleyApi['api']) => { const provider = providers.get(api)!; return provider.tools.map((descriptor) => ({ ...descriptor, run: (input: Record<string, unknown>) => provider.execute(descriptor.name, input) })) }

function tool(mock: MockValleyApi, name: string) {
  const t = buildTools(mock.api).find((x) => x.name === name)
  if (!t) throw new Error(`no such tool: ${name}`)
  return t
}

function installSurfingTools(
  mock: MockValleyApi,
  options: { tabs?: { instanceId: string; url: string; title: string; profileId?: string; profile?: string }[]; fail?: string[] } = {}
) {
  const tabs = options.tabs ?? [{ instanceId: 'web-1', url: 'https://bird.test', title: 'Bird', profileId: 'default', profile: 'Default' }]
  const fail = new Set(options.fail ?? [])
  const invoke = vi.fn(async (method: keyof SurfingBrowserService & string, args: readonly unknown[] = []) => {
    if (fail.has(method)) return { ok: false, error: 'No live web tab.' }
    if (method === 'list') return { ok: true, data: { tabs } }
    if (method === 'open') return { ok: true, data: { instanceId: 'web-1', url: String(args[0] ?? ''), profileId: 'default', profile: 'Default' } }
    if (method === 'profiles') return { ok: true, data: { profiles: [{ id: 'default', name: 'Default', private: false }] } }
    if (method === 'snapshot') {
      return { ok: true, data: { url: tabs[0]?.url ?? '', title: tabs[0]?.title ?? '', count: 0, text: '', elements: [] } }
    }
    if (method === 'readText') return { ok: true, data: { text: 'Forest canopy' } }
    if (method === 'readHtml') return { ok: true, data: { url: tabs[0]?.url ?? '', title: tabs[0]?.title ?? '', html: '<main>Forest canopy</main>' } }
    if (method === 'screenshot') return { ok: true, data: { dataBase64: 'Zm9yZXN0', mime: 'image/png' } }
    return { ok: true, data: { info: 'done' } }
  })
  const service = new Proxy({} as SurfingBrowserService, {
    get: (_target, property) => (...args: unknown[]) =>
      invoke(property as keyof SurfingBrowserService & string, args)
  })
  providers.set(mock.api, surfingAgentTools(service))
  const dispose = () => { providers.delete(mock.api) }
  return { invoke, dispose, service }
}

describe('Surfing-owned agent browser tools', () => {
  it('executes all seventeen typed commands with false and empty values and refuses revoked or cancelled owners', async () => {
    const mock = createMockValleyApi()
    const { service, invoke } = installSurfingTools(mock)
    const registrations = vi.spyOn(mock.api.commands, 'register')
    const off = registerBrowserAgentCommands(mock.api, service)
    const inputs: Record<string, Record<string, unknown>> = {
      'browser-list-tabs': {}, 'browser-list-profiles': {}, 'browser-open-tab': { url: 'https://bird.test', profile: '' },
      'browser-switch-tab': { instanceId: 'web-1' }, 'browser-close-tab': { instanceId: 'web-1' },
      'browser-snapshot': { instanceId: 'web-1' }, 'browser-read-page': { instanceId: 'web-1' }, 'browser-screenshot': { instanceId: 'web-1' },
      'browser-navigate': { instanceId: 'web-1', url: 'https://bird.test/next' }, 'browser-back': { instanceId: 'web-1' },
      'browser-forward': { instanceId: 'web-1' }, 'browser-reload': { instanceId: 'web-1' }, 'browser-click': { instanceId: 'web-1', ref: 0 },
      'browser-type': { instanceId: 'web-1', ref: 0, text: '', submit: false }, 'browser-select': { instanceId: 'web-1', ref: 0, value: '' },
      'browser-scroll': { instanceId: 'web-1', dx: 0, dy: 0 }, 'browser-press-key': { instanceId: 'web-1', key: 'Enter' }
    }
    expect(registrations.mock.calls).toHaveLength(17)
    for (const [command] of registrations.mock.calls) {
      expect(command.outputSchema, command.id).toBeDefined()
      expect(command.recovery).toBe(command.sideEffect === 'read' ? 'observational' : 'non-replayable')
      expect(await mock.api.commands.executeOwn(command.id, inputs[command.id]), command.id).toMatchObject({ ok: true })
    }
    expect(invoke).toHaveBeenCalledWith('type', ['web-1', 0, '', false])
    expect(invoke).toHaveBeenCalledWith('scroll', ['web-1', 0, 0])
    expect(invoke).toHaveBeenCalledWith('open', ['https://bird.test', ''])
    const command = registrations.mock.calls.find(([item]) => item.id === 'browser-click')![0]
    const calls = invoke.mock.calls.length
    const controller = new AbortController(); controller.abort()
    await expect(command.run(inputs[command.id], { caller: 'agent', cancellation: controller.signal })).rejects.toThrow()
    off()
    await expect(command.run(inputs[command.id], { caller: 'agent' })).rejects.toMatchObject({ code: 'OWNER_CHANGED', outcome: 'not-applied', retryable: false })
    expect(invoke).toHaveBeenCalledTimes(calls)
  })
  it('registers the DOM-first browser surface', () => {
    const mock = createMockValleyApi()
    installSurfingTools(mock)
    const names = buildTools(mock.api).map((t) => t.name)
    for (const n of [
      'browser_list_tabs',
      'browser_list_profiles',
      'browser_open_tab',
      'browser_switch_tab',
      'browser_close_tab',
      'browser_snapshot',
      'browser_read_page',
      'browser_screenshot',
      'browser_navigate',
      'browser_back',
      'browser_forward',
      'browser_reload',
      'browser_click',
      'browser_type',
      'browser_select',
      'browser_scroll',
      'browser_press_key'
    ]) {
      expect(names).toContain(n)
    }
  })

  it('marks reads free and page actions as writes', () => {
    const mock = createMockValleyApi()
    installSurfingTools(mock)
    const byName = Object.fromEntries(buildTools(mock.api).map((t) => [t.name, t.sideEffect]))
    expect(byName.browser_snapshot).toBe('read')
    expect(byName.browser_list_tabs).toBe('read')
    expect(byName.browser_list_profiles).toBe('read')
    expect(byName.browser_read_page).toBe('read')
    expect(byName.browser_screenshot).toBe('read')
    expect(byName.browser_navigate).toBe('write')
    expect(byName.browser_click).toBe('write')
    expect(byName.browser_type).toBe('write')
    expect(byName.browser_open_tab).toBe('write')
  })

  it('opens, reveals, and closes through Surfing-owned automation', async () => {
    const mock = createMockValleyApi()
    const { invoke } = installSurfingTools(mock)
    await tool(mock, 'browser_open_tab').run({ url: 'bird.test' })
    await tool(mock, 'browser_open_tab').run({ url: 'bird.test', profile: 'Work' })
    await tool(mock, 'browser_switch_tab').run({ instanceId: 'web-1' })
    await tool(mock, 'browser_close_tab').run({ instanceId: 'web-1' })
    expect(invoke).toHaveBeenCalledWith('open', ['bird.test', undefined])
    expect(invoke).toHaveBeenCalledWith('open', ['bird.test', 'Work'])
    expect(invoke).toHaveBeenCalledWith('switch', ['web-1'])
    expect(invoke).toHaveBeenCalledWith('close', ['web-1'])
  })

  it('perceives and acts only through Surfing-owned automation', async () => {
    const mock = createMockValleyApi()
    const { invoke } = installSurfingTools(mock)
    await tool(mock, 'browser_list_tabs').run({})
    await tool(mock, 'browser_snapshot').run({ instanceId: 'web-1' })
    await tool(mock, 'browser_click').run({ instanceId: 'web-1', ref: 3 })
    await tool(mock, 'browser_type').run({ instanceId: 'web-1', ref: 4, text: 'hi', submit: true })
    expect(invoke).toHaveBeenCalledWith('list', [])
    expect(invoke).toHaveBeenCalledWith('snapshot', ['web-1'])
    expect(invoke).toHaveBeenCalledWith('click', ['web-1', 3])
    expect(invoke).toHaveBeenCalledWith('type', ['web-1', 4, 'hi', true])
    expect(mock.driverCalls.some((call) => call.driver === 'browser')).toBe(false)
  })

  it('returns a screenshot as an inline image attachment', async () => {
    const mock = createMockValleyApi()
    installSurfingTools(mock)
    const res = await tool(mock, 'browser_screenshot').run({ instanceId: 'web-1' })
    expect(typeof res).toBe('object')
    expect((res as { attachment?: { mime: string } }).attachment?.mime).toBe('image/png')
  })

  it('refuses a page action with no instanceId', async () => {
    const mock = createMockValleyApi()
    installSurfingTools(mock)
    const res = await tool(mock, 'browser_click').run({ ref: 1 })
    expect(String(res)).toMatch(/instanceId/i)
  })

  it('enriches an unknown tab failure with the provider-owned tab list', async () => {
    const mock = createMockValleyApi()
    installSurfingTools(mock, {
      tabs: [{ instanceId: 'web-7', url: 'https://fungi.test', title: 'Fungi' }],
      fail: ['switch']
    })
    const res = await tool(mock, 'browser_switch_tab').run({ instanceId: 'nope' })
    expect(String(res)).toMatch(/no tab "nope"/)
    expect(String(res)).toMatch(/web-7/)
  })

})
