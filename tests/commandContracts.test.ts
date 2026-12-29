import { expect, it } from 'vitest'
import config from '../config.json'
import * as backend from '../src/backend'
import * as plugin from '../src/index'
import { COMMANDS, inputOf, outputOf } from './mock'

it('declares each command once, with its handler exported and a strict input and output', () => {
  expect(COMMANDS).toHaveLength(51)
  expect(new Set(COMMANDS.map(({ id }) => id)).size).toBe(COMMANDS.length)
  for (const { id, run, input, revisionMethod, previewMethod, sideEffect } of COMMANDS) {
    const module = (run.kind === 'view' ? plugin : backend) as unknown as Record<string, unknown>
    for (const handler of [run.handler, revisionMethod, previewMethod]) if (handler) expect(module[handler], `${id}: ${handler}`).toBeTypeOf('function')
    expect(Boolean(revisionMethod), id).toBe(sideEffect !== 'read')
    expect(outputOf(id)({ unexpected: 'not an owner result' }), id).toBe(false)
    if (input) expect(inputOf(id)({ unexpected: 'not an input' }), id).toBe(false)
  }
  expect(COMMANDS.filter(({ run }) => run.kind === 'backend')).toHaveLength(13)
})

it('takes empty, false and zero values in a result', () => {
  expect(outputOf('browser-snapshot')({ url: '', title: '', count: 0, text: '', elements: [{ ref: 0, role: '', name: '', value: '', disabled: false, inViewport: false }] })).toBe(true)
  expect(outputOf('list-saved-pages')({ rows: [], revision: 0 })).toBe(true)
})

it('names a declared command behind each tool and each preset entry, and asks before the same actions as before', () => {
  const ids = new Set(COMMANDS.map(({ id }) => id))
  const writes = COMMANDS.filter(({ id, sideEffect }) => id.startsWith('browser-') && sideEffect !== 'read').map(({ id }) => id).sort()
  expect(config.tools).toHaveLength(19)
  for (const { command } of config.tools) expect(ids.has(command), command).toBe(true)
  const decision = { recommended: 'confirm', 'allow-browsing': 'allow', 'read-only': 'deny' } as Record<string, string>
  for (const { id, entries } of config.guardPresets.presets) {
    expect(Object.keys(entries)).toEqual(['commands'])
    const commands = entries.commands as Record<string, { decision: string }>
    for (const write of writes) expect(commands[write].decision, `${id}: ${write}`).toBe(decision[id])
    if (id !== 'read-only') expect(Object.keys(commands).sort(), id).toEqual([...writes, 'fetch', 'fetch-rendered'].sort())
  }
})

/** What a person reaches by hand, from the palette or with a key. A refusal in a preset would stop the person too. */
const byHand = COMMANDS.filter(({ paletteSafe }) => paletteSafe !== false).map(({ id }) => id)

it('refuses every command that changes something in the Read-only preset, except the one a person runs by hand', () => {
  const { entries } = config.guardPresets.presets.find(({ id }) => id === 'read-only')!
  const changes = COMMANDS.filter(({ id, sideEffect }) => sideEffect !== 'read' && !byHand.includes(id)).map(({ id }) => id)
  expect(changes).toHaveLength(34)
  expect(entries.commands).toEqual({ fetch: { decision: 'allow' }, ...Object.fromEntries(changes.map((id) => [id, { decision: 'deny' }])) })
})

it('stops no command of the palette in any preset', () => {
  expect(byHand).toEqual(['open'])
  for (const { id, entries } of config.guardPresets.presets) for (const own of byHand) expect((entries.commands as Record<string, { decision: string }>)[own]?.decision, `${id}: ${own}`).not.toBe('deny')
})
