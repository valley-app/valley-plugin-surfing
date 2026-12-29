import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { createRemountingView, createRestartingBackend, type RestartingBackendOptions } from '@valley/plugin-testkit'
import { createElement } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it } from 'vitest'
import { register as registerBackend } from '../src/backend'
import { register } from '../src/index'
import type { ProfilesSnapshot } from '../src/backend/data'
import { createMockValleyApi, viewOf } from './mock'

afterEach(cleanup)

it('answers every stored-data call the same on a backend started anew for it', async () => {
  const run = async (restart: boolean) => {
    // Valley keeps the tables on disk; the kit has them once for each backend, so all of them get this one.
    const { api } = createMockValleyApi()
    const backend = await createRestartingBackend({ register: registerBackend, restart, overrides: { data: api.data, rpc: { handleOperation: () => () => {}, emit: () => {} } } as unknown as RestartingBackendOptions['overrides'] })
    const values: unknown[] = []
    const call = async <T,>(method: string, input: unknown): Promise<T> => { const value = await backend.invoke(`data.${method}`, input); values.push(value); return value as T }
    const first = await call<ProfilesSnapshot>('profiles.list', {})
    await call('profiles.patch', { id: 'default', patch: { name: 'Field work', assistant: false }, expected: first.revisions })
    const page = { url: 'https://forest.example/', title: 'Forest', ts: 1 }
    await call('saved.set', { profileId: 'default', kind: 'favorite', pages: [page], expectedRevision: 0 })
    await call('history.append', { profileId: 'default', page, id: 'visit-1' })
    await call('history.append', { profileId: 'default', page: { ...page, url: 'https://moss.example/', ts: 2 }, id: 'visit-2' })
    await call('history.retitle', { profileId: 'default', id: 'visit-2', title: 'Moss' })
    await call('history.delete', { profileId: 'default', ids: ['visit-1'] })
    for (const [method, input] of [['profiles.list', {}], ['saved.list', { profileId: 'default', kind: 'favorite' }], ['history.list', { profileId: 'default' }]] as const) await call(method, input)
    const { restarts } = backend
    await backend.dispose()
    return { values, restarts }
  }
  const plain = await run(false), restarted = await run(true)
  expect([plain.restarts, restarted.restarts]).toEqual([0, 9])
  expect(restarted.values).toEqual(plain.values)
  expect(restarted.values.at(-1)).toMatchObject({ pages: [{ id: 'visit-2', url: 'https://moss.example/', title: 'Moss' }] })
  expect((restarted.values.at(-3) as ProfilesSnapshot).profiles.find(({ id }) => id === 'default')).toMatchObject({ name: 'Field work', assistant: false })
})

it('keeps what Settings changed when the plugin and the page start anew after every step', async () => {
  const { api } = createMockValleyApi()
  const settled = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
  const field = () => screen.getByRole('textbox', { name: 'Profile name' }), agent = () => screen.getByRole('switch', { name: 'Agent' })
  let dispose: (() => void) | undefined
  const view = await createRemountingView({
    createRoot,
    render: () => { dispose?.(); dispose = register(api); return createElement(viewOf('settings'), { section: 'profiles' }) }
  })
  const openFirst = async (container: Element) => {
    await settled()
    await waitFor(() => expect(container.querySelectorAll('.settings-list-row')).toHaveLength(2))
    flushSync(() => { fireEvent.click(container.querySelector('.settings-list-row')!) })
  }
  await view.interact(async (container) => {
    await openFirst(container)
    const name = field()
    flushSync(() => { fireEvent.change(name, { target: { value: 'Field work' } }) })
    fireEvent.blur(name)
    await settled()
  })
  await view.interact(async (container) => {
    await openFirst(container)
    fireEvent.click(agent())
    await settled()
  })
  expect(view.remounts).toBe(2)
  await openFirst(view.container)
  expect(field()).toHaveValue('Field work')
  expect(agent()).not.toBeChecked()
  act(() => view.unmount())
  view.container.remove()
  dispose?.()
})
