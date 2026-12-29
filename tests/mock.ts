import { createMockValleyApi as createApi } from '@valley/plugin-testkit'
import Ajv from 'ajv'
import { createElement, type ComponentType } from 'react'
import { createDataOwner } from '../src/backend/data'
import { expect, vi } from 'vitest'
import type { PluginViewCommandContext, ValleyPluginApi } from '@valley/plugin-sdk'
import type { InteropValueSchema } from '@valley/plugin-sdk/pluginSchema'
import type { ValleyPluginManifest } from '@valley/plugin-sdk/types'
import * as plugin from '../src/index'
import manifest from '../manifest.json'
import config from '../config.json'

type Handler = (input: unknown, context?: unknown) => unknown
export interface DeclaredCommand {
  id: string
  label: string
  labelKey: string
  sideEffect: 'read' | 'write' | 'execute'
  agentVisibility?: string
  paletteSafe?: boolean
  input?: { schema: object; cli?: { positional?: string[]; joined?: string; flags?: Record<string, string> } }
  outputSchema: object
  run: { kind: 'view' | 'backend'; handler: string; request?: { constants?: Record<string, unknown> } }
  revisionMethod?: string
  previewMethod?: string
  textMethod?: string
  recovery?: string
  idempotent?: boolean
  files?: { argument: string; kind: string }[]
}

const definitions = config.definitions as unknown as Record<string, unknown>
/** A declaration with each `$ref` to `definitions` written out, as Valley hands it on. */
function written(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(written)
  if (!schema || typeof schema !== 'object') return schema
  const { $ref } = schema as { $ref?: string }
  if ($ref) return written(definitions[$ref.replace('#/definitions/', '')])
  return Object.fromEntries(Object.entries(schema).map(([key, value]) => [key, written(value)]))
}
export const declared = { ...manifest, ...config, ui: written(config.ui) } as unknown as ValleyPluginManifest
export const NS = manifest.id
export const COMMANDS = (declared as unknown as { ui: { commands: DeclaredCommand[] } }).ui.commands
export const command = (id: string): DeclaredCommand => COMMANDS.find((entry) => entry.id === id)!

const ajv = new Ajv({ strict: false, strictSchema: true, allErrors: true, validateFormats: false, allowUnionTypes: true, ownProperties: true })
const validators = new Map<string, ReturnType<Ajv['compile']>>()
const compiled = (key: string, schema: object) => {
  const validate = validators.get(key) ?? ajv.compile(schema)
  validators.set(key, validate)
  return validate
}
export const inputOf = (id: string) => compiled(`in:${id}`, command(id).input?.schema ?? { type: 'object' })
export const outputOf = (id: string) => compiled(`out:${id}`, command(id).outputSchema)

/** The realm files Valley asks the Guards about before a call: what the command's `files` name in its input. */
export const guardedFiles = (id: string, input: unknown): { kind: string; path: unknown }[] => (command(id).files ?? []).map(({ argument, kind }) => ({
  kind, path: argument.split('.').reduce<unknown>((value, key) => (value as Record<string, unknown> | undefined)?.[key], input)
}))

/** Holds a command's answer to the schema `config.json` promises. */
export function assertCommandOutput<T>(id: string, value: T): T {
  const validate = outputOf(id)
  expect(validate(value), `${id}: ${JSON.stringify(validate.errors)}`).toBe(true)
  return value
}

const exported = plugin as unknown as Record<string, Handler>
const localId = (id: string): string => id.slice(id.lastIndexOf(':') + 1)
/** Surfing's UI module, in which each command's answer is held to its schema and put into words as Valley asks: from the value alone. */
const checked = Object.fromEntries(COMMANDS.filter(({ run }) => run.kind === 'view').map(({ run }) => [run.handler, async (input: unknown, context: PluginViewCommandContext) => {
  const result = await exported[run.handler](input, context), id = localId(context.commandId), { sideEffect, textMethod } = command(id)
  const value = assertCommandOutput(id, sideEffect === 'write' ? (result as { value: unknown }).value : result)
  if (textMethod) expect(await exported[textMethod](JSON.parse(JSON.stringify(value))), `${id}: ${textMethod}`).toMatch(/^(?!.*(undefined|\[object )).+/s)
  return result
}]))
const published = config.ui.published.map(({ id, schema }) => ({ id, scope: 'surface' as const, schema: written(schema) as InteropValueSchema }))

/** Calls a view command's export as Valley does, with a context a test can change; it throws what the handler throws. */
export const runCommand = async (id: string, input: unknown = {}, context: Partial<PluginViewCommandContext> = {}): Promise<unknown> =>
  exported[command(id).run.handler](input, { caller: 'agent', dryRun: false, commandId: id, ...context })
export const revisionOf = async (id: string, input: unknown = {}): Promise<unknown> => exported[command(id).revisionMethod!](input)
export const previewOf = async (id: string, input: unknown = {}): Promise<unknown> => exported[command(id).previewMethod!](input)

const VIEWS = {
  panel: plugin.PanelView, page: plugin.PageView, settings: plugin.SettingsView, file: plugin.FileView,
  websiteProperties: plugin.WebsitePropertiesView, profileProperties: plugin.ProfilePropertiesView
}
/** One of the declared views, with the surface id Valley gives it. */
export const viewOf = (id: keyof typeof VIEWS): ComponentType<Record<string, unknown>> => (props) => createElement(VIEWS[id] as unknown as ComponentType<Record<string, unknown>>, { surfaceId: id, ...props })

type ExternalPlayer = Awaited<ReturnType<ValleyPluginApi['playback']['createExternalPlayer']>>
type MediaSnapshot = NonNullable<Awaited<ReturnType<ExternalPlayer['getSnapshot']>>>
type MediaExecutor = Parameters<ValleyPluginApi['playback']['createExternalPlayer']>[1]

/** The mock host with Surfing installed: its manifest, its declared commands and its published values. */
export function createMockValleyApi(options: Parameters<typeof createApi>[0] = {}) {
  const mock = createApi({ published, declaredCommandModules: { ui: { ...plugin, ...checked } }, ...options, manifest: { ...declared, ...options.manifest } })
  mock.api.ui.ContentLoader = ({ label }) => mock.api.React.createElement('span', { role: 'status', 'aria-label': label }, label)
  const cacheEntries = new Map<string, { json: string; expiresAt: number }>()
  Object.assign(mock.api.cache, {
    get: vi.fn(async (namespace: string, key: string) => {
      const entry = cacheEntries.get(`${namespace}\n${key}`)
      return entry && entry.expiresAt > Date.now() ? JSON.parse(entry.json) : undefined
    }),
    set: vi.fn(async (namespace: string, key: string, value: unknown, options?: { ttlMs?: number }) => {
      const json = JSON.stringify(value)
      if (key.length > 256 || new TextEncoder().encode(json).length > 1024 * 1024) throw new Error('Cache value rejected')
      cacheEntries.set(`${namespace}\n${key}`, { json, expiresAt: options?.ttlMs ? Date.now() + options.ttlMs : Infinity })
    }),
    delete: vi.fn(async (namespace: string, key: string) => cacheEntries.delete(`${namespace}\n${key}`)),
    keys: vi.fn(async (namespace: string, options?: { prefix?: string; limit?: number }) => {
      const limit = options?.limit ?? 100, prefix = `${namespace}\n${options?.prefix ?? ''}`
      const keys = [...cacheEntries].filter(([key, entry]) => key.startsWith(prefix) && entry.expiresAt > Date.now()).map(([key]) => key.slice(namespace.length + 1)).sort()
      return { keys: keys.slice(0, limit), more: keys.length > limit }
    }),
    clear: vi.fn(async (scope?: { namespace?: string }) => {
      if (scope?.namespace === undefined) throw new Error('No cache service installed in this test')
      const keys = [...cacheEntries.keys()].filter((key) => key.startsWith(`${scope.namespace}\n`))
      keys.forEach((key) => cacheEntries.delete(key))
      return { deleted: keys.length }
    })
  })
  const rpc = { emit: () => {} }, data = createDataOwner({ data: mock.api.data, rpc }, undefined, true)
  vi.mocked(mock.api.backend.call).mockImplementation(async (method, input) => {
    if (method.startsWith('data.') && method.slice(5) in data) return await data[method.slice(5) as keyof typeof data](input) as never
    return { styles: '', scripts: [] } as never
  })
  mock.api.drivers.browser.setAudioMuted = vi.fn(async (_guestId, muted) => ({ ok: true, data: { muted } }))
  const mediaPlayers: ExternalPlayer[] = []
  mock.api.playback.createExternalPlayer = vi.fn(async (options, execute) => {
    let closed = false
    let snapshot: MediaSnapshot | null = null
    const listeners = new Set<(snapshot: MediaSnapshot) => void>()
    const command = async (action: Parameters<MediaExecutor>[0]) => {
      if (closed) throw new Error('Media player disposed')
      const result = await execute(action)
      if (result.status === 'observed' && snapshot) {
        snapshot = { ...snapshot, state: result.state, primary: action.type === 'play' || snapshot.primary }
        listeners.forEach(listener => listener(snapshot!))
      }
      return { status: result.status, commandId: 'test', target: snapshot!.target }
    }
    const player: ExternalPlayer = {
      sourceId: options.id, sessionId: `external-${mediaPlayers.length}`,
      load: vi.fn(async descriptor => {
        snapshot = { descriptor, target: { sessionId: player.sessionId, realmGeneration: 1, sessionGeneration: 1, sourceGeneration: (snapshot?.target.sourceGeneration ?? 0) + 1 },
          revision: 0, primary: false, effectiveGain: 1, sampleAgeMs: 0,
          state: { status: 'paused', positionSeconds: 0, durationSeconds: null, rate: 1, volume: 1, muted: false },
          capabilities: { seek: false, rate: false, next: false, previous: false } }
        return snapshot
      }),
      observe: vi.fn(async (state, capabilities) => { if (snapshot) snapshot = { ...snapshot, state, capabilities: capabilities ?? snapshot.capabilities } }),
      updateMetadata: vi.fn(async patch => { if (snapshot) snapshot = { ...snapshot, descriptor: { ...snapshot.descriptor, ...patch } }; return snapshot }),
      getSnapshot: async () => snapshot,
      onChange: listener => { listeners.add(listener); return () => { listeners.delete(listener) } },
      onAction: () => () => {},
      prepareNext: async () => {},
      unload: vi.fn(async () => { const previous = snapshot; snapshot = null; return previous }),
      play: () => command({ type: 'play' }), pause: () => command({ type: 'pause' }), stop: () => command({ type: 'stop' }),
      toggle: () => command({ type: snapshot?.state.status === 'playing' ? 'pause' : 'play' }),
      seek: seconds => command({ type: 'seek', seconds }), setRate: rate => command({ type: 'setRate', rate }),
      setVolume: volume => command({ type: 'setVolume', volume }), setMuted: muted => command({ type: 'setMuted', muted }),
      dispose: vi.fn(async () => { if (closed) return; if (snapshot) await command({ type: 'pause' }); closed = true; listeners.clear() })
    }
    mediaPlayers.push(player)
    return player
  })
  /** Another program's write to a realm file, on the revision it has now. */
  const editFile = async (path: string, content: string): Promise<void> => {
    const file = await mock.api.realm.readFileBaseline(path)
    await mock.api.realm.writeFileGuarded(path, content, file?.baseline ?? null)
  }
  return { ...mock, mediaPlayers, editFile }
}
