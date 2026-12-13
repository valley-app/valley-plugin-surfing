import { z } from 'zod'
import type { DatasetKey, DatasetMutationOptions, DatasetRecord, DatasetTransactionOperation, DatasetWhere, PluginBackendApi, PluginBackendOperationContext } from '@valley/plugin-sdk'
import { canDeleteProfile, INCOGNITO_PROFILE_ID, newProfileId, normalizeProfile, normalizeProfileAdblock, normalizeSavedFolder, normalizeSavedPage, profileSettingsPatchSchema, reconcileProfiles, type SavedFolder, type WebProfile } from '../profiles'

type Owner = Pick<PluginBackendOperationContext['api'], 'data' | 'rpc'>
const revision = z.number().int().nonnegative()
const id = z.string().min(1).max(256)
const page = z.object({ url: z.string().min(1).max(8192), title: z.string().max(8192), ts: z.number().nonnegative() }).strict()
const savedPage = page.extend({ folderId: id.optional() }).strict()
const visit = page.extend({ id: id.optional() }).strict()
const folder = z.object({ id, name: z.string().trim().min(1).max(500), parentId: id.optional() }).strict()
const profile = z.object({ id, name: z.string().min(1).max(500), createdAt: z.number().nonnegative(), private: z.boolean().optional(), assistant: z.boolean(), icon: z.string().max(128).optional(), adblockEnabled: z.boolean(), adblockRules: z.string().max(65536), adblockFrequency: z.number().int().min(0).max(3650) }).strict()
const expected = z.object({ profiles: revision, adblock: revision }).strict()
const dataSchemas = {
  'profiles.list': z.object({}).strict(),
  'profiles.set': z.object({ profiles: z.array(profile).min(2).max(1000), expected }).strict(),
  'profiles.create': z.object({ name: z.string().trim().min(1).max(500), expected }).strict(),
  'profiles.patch': z.object({ id, patch: profileSettingsPatchSchema, expected }).strict(),
  'profiles.delete': z.object({ id, expected }).strict(),
  'saved.list': z.object({ profileId: id, kind: z.enum(['favorite', 'reading']) }).strict(),
  'saved.set': z.object({ profileId: id, kind: z.enum(['favorite', 'reading']), pages: z.array(savedPage).max(10000), folders: z.array(folder).max(2000).optional(), expectedRevision: revision }).strict(),
  'history.list': z.object({ profileId: id }).strict(),
  'history.clear': z.object({ profileId: id, expectedRevision: revision }).strict(),
  'history.append': z.object({ profileId: id, page, id }).strict(),
  'history.delete': z.object({ profileId: id, ids: z.array(id).min(1).max(100000) }).strict(),
  'history.retitle': z.object({ profileId: id, id, title: z.string().max(8192) }).strict()
}
const dataOutputSchemas = {
  profiles: z.object({ profiles: z.array(profile), revisions: expected, browserCleanupDeferred: z.array(id) }).strict(),
  pages: z.object({ pages: z.array(visit), revision }).strict(),
  saved: z.object({ pages: z.array(savedPage), folders: z.array(folder), revision }).strict(),
  deleted: z.object({ deleted: z.number().int().nonnegative() }).strict(),
  appended: z.object({ recorded: z.boolean() }).strict(),
  retitled: z.object({ updated: z.boolean() }).strict()
}
function keyFor(row: DatasetRecord, fields: string[]): DatasetKey { return Object.fromEntries(fields.map(field => { const value = row[field]; if (typeof value !== 'string') throw new Error('Invalid stored record identity'); return [field, value] })) }
function refused(code: string, message: string): never { throw Object.assign(new Error(message), { code, outcome: 'not-applied', retryable: false }) }
function conflict(message = 'Stored data changed; reload before saving'): never { refused('REVISION_CONFLICT', message) }
function parsed<S extends z.ZodTypeAny>(schema: S, raw: unknown): z.infer<S> { const result = schema.safeParse(raw); if (!result.success) refused('INVALID_INPUT', result.error.message); return result.data }
export function createDataOwner(api: Owner, guard: () => void = () => {}, session = false) {
  let known: { profiles: WebProfile[]; revisions: { profiles: number; adblock: number } } | undefined
  const rows = async (dataset: string, where?: DatasetWhere) => {
    const records: DatasetRecord[] = []
    let cursor: string | undefined, observed: number | undefined
    do {
      guard()
      const result = await api.data.dataset(dataset).query({ where, limit: 1000, cursor })
      if (!Number.isSafeInteger(result.revision) || observed !== undefined && observed !== result.revision) conflict()
      observed = result.revision; records.push(...result.rows); cursor = result.cursor
    } while (cursor)
    guard()
    return { rows: records, revision: observed! }
  }
  const transact = async (operations: DatasetTransactionOperation[], options: DatasetMutationOptions) => {
    // The store rejects an insert or upsert without records, so an emptied dataset is written as its delete alone.
    const effective = operations.filter(operation => (operation.operation !== 'insert' && operation.operation !== 'upsert') || (Array.isArray(operation.values) ? operation.values.length : operation.values))
    guard()
    try { return await api.data.transaction(effective, options) }
    catch (error) {
      // Revision guards and record validation run inside a rolled-back transaction, so a failure the store reports as known changed nothing.
      const failure = error as { code?: unknown; outcome?: unknown; outcomeUnknown?: unknown } | null
      if (failure && typeof failure === 'object' && failure.outcomeUnknown !== true && failure.outcome !== 'unknown' && (failure.outcomeUnknown === false || failure.code === 'conflict')) throw Object.assign(failure, { ...(failure.code === 'conflict' ? { code: 'REVISION_CONFLICT' } : {}), outcome: 'not-applied', retryable: false })
      throw error
    }
  }
  const snapshot = async () => {
    const [profiles, adblock] = await Promise.all([rows('profiles'), rows('profile_adblock')])
    const byId = new Map(adblock.rows.map(row => [row.profileId, row]))
    const values = reconcileProfiles(profiles.rows.map(normalizeProfile).filter((value): value is WebProfile => value !== null)).map(value => ({ ...value, ...normalizeProfileAdblock(byId.get(value.id) ?? {}) }))
    const revisions = { profiles: profiles.revision, adblock: adblock.revision }
    if (session) known = { profiles: values, revisions }
    return { profiles: values, revisions, browserCleanupDeferred: [] as string[], records: { profiles, adblock } }
  }
  const list = async () => { const { records: _, ...result } = await snapshot(); return result }
  const replace = async (raw: unknown) => {
    const input = parsed(dataSchemas['profiles.set'], raw), current = await snapshot()
    if (current.revisions.profiles !== input.expected.profiles || current.revisions.adblock !== input.expected.adblock) conflict()
    if (new Set(input.profiles.map(value => value.id)).size !== input.profiles.length || !input.profiles.some(value => value.id === INCOGNITO_PROFILE_ID) || !input.profiles.some(value => value.id !== INCOGNITO_PROFILE_ID)) refused('INVALID_INPUT', 'Profiles must retain the Incognito profile and at least one normal profile')
    const oldIncognito = current.profiles.find(value => value.id === INCOGNITO_PROFILE_ID)!, nextIncognito = input.profiles.find(value => value.id === INCOGNITO_PROFILE_ID)!
    if (['name', 'createdAt', 'icon', 'private', 'assistant'].some(key => JSON.stringify(oldIncognito[key as keyof WebProfile]) !== JSON.stringify(nextIncognito[key as keyof WebProfile]))) refused('ACTION_UNAVAILABLE', 'Private profile identity cannot change')
    const removed = current.profiles.filter(value => !input.profiles.some(next => next.id === value.id)).map(value => value.id)
    if (removed.some(value => !canDeleteProfile(current.profiles, value))) refused('ACTION_UNAVAILABLE', 'The private or last normal profile cannot be removed')
    // A profile turning private keeps no Timeline: its stored visits go in the same transaction.
    const privatized = input.profiles.filter(value => value.private && value.id !== INCOGNITO_PROFILE_ID && current.profiles.some(previous => previous.id === value.id && !previous.private)).map(value => value.id)
    const normal = input.profiles.filter(value => value.id !== INCOGNITO_PROFILE_ID).map(({ id, name, createdAt, icon, private: isPrivate, assistant }) => ({ id, name, createdAt, icon: icon ?? null, private: isPrivate === true, assistant }))
    const blocker = input.profiles.map(({ id: profileId, adblockEnabled, adblockRules, adblockFrequency }) => ({ profileId, adblockEnabled, adblockRules, adblockFrequency }))
    const entries: Array<{ dataset: string; key: string[]; next: DatasetRecord[]; previous: { rows: DatasetRecord[]; revision: number } }> = [{ dataset: 'profiles', key: ['id'], next: normal, previous: current.records.profiles }, { dataset: 'profile_adblock', key: ['profileId'], next: blocker, previous: current.records.adblock }]
    for (const dataset of removed.length ? ['visits', 'saved_pages', 'saved_folders'] : privatized.length ? ['visits'] : []) {
      const previous = await rows(dataset), dropped = dataset === 'visits' ? [...removed, ...privatized] : removed
      entries.push({ dataset, key: dataset === 'saved_pages' ? ['profileId', 'kind', 'url'] : ['id'], next: previous.rows.filter(row => !dropped.includes(String(row.profileId))), previous })
    }
    if (entries.every(entry => JSON.stringify(entry.previous.rows) === JSON.stringify(entry.next))) return { profiles: input.profiles, revisions: current.revisions, browserCleanupDeferred: [] }
    const result = await transact(entries.flatMap(entry => [
      ...entry.previous.rows.length ? [{ dataset: entry.dataset, operation: 'delete-many' as const, keys: entry.previous.rows.map(row => keyFor(row, entry.key)) }] : [],
      { dataset: entry.dataset, operation: 'upsert' as const, values: entry.next }
    ]), { expected: entries.map(entry => ({ dataset: entry.dataset, revision: entry.previous.revision })) })
    if (session) known = { profiles: input.profiles, revisions: { profiles: result.revision, adblock: result.revision } }
    api.rpc.emit('data.changed', { domains: ['profiles', ...(removed.length ? ['saved', 'history'] : privatized.length ? ['history'] : [])] })
    return { profiles: input.profiles, revisions: { profiles: result.revision, adblock: result.revision }, browserCleanupDeferred: removed }
  }
  const profileFor = async (profileId: string) => {
    const current = await snapshot(), selected = current.profiles.find(value => value.id === profileId)
    if (!selected) refused('TARGET_NOT_FOUND', 'Browser profile is unavailable')
    return { current, selected }
  }
  const visitList = async (input: { profileId: string }) => {
    const { selected } = await profileFor(input.profileId)
    const result = await rows('visits', { profileId: input.profileId })
    const ordered = result.rows.sort((a, b) => Number(b.ts) - Number(a.ts))
    return { pages: selected.private ? [] : ordered.map(normalizeSavedPage).filter((value): value is z.infer<typeof visit> => value !== null), revision: result.revision }
  }
  const savedRows = async (profileId: string, kind: string) => {
    const where = { profileId, kind }
    const [pages, folders] = await Promise.all([rows('saved_pages', where), rows('saved_folders', where)])
    return { pages, folders, revision: Math.max(pages.revision, folders.revision) }
  }
  const savedList = async (input: { profileId: string; kind: string }) => {
    await profileFor(input.profileId)
    const current = await savedRows(input.profileId, input.kind)
    if (input.profileId === INCOGNITO_PROFILE_ID) return { pages: [], folders: [], revision: current.revision }
    const byPosition = (a: DatasetRecord, b: DatasetRecord) => Number(a.position) - Number(b.position)
    const folders = current.folders.rows.sort(byPosition).map(normalizeSavedFolder).filter((value): value is SavedFolder => value !== null)
    const known = new Set(folders.map(value => value.id))
    const pages = current.pages.rows.sort(byPosition).map(normalizeSavedPage).filter((value): value is z.infer<typeof savedPage> => value !== null)
      .map(({ url, title, ts, folderId }) => ({ url, title, ts, ...(folderId && known.has(folderId) ? { folderId } : {}) }))
    return { pages, folders: folders.map(value => value.parentId && !known.has(value.parentId) ? { id: value.id, name: value.name } : value), revision: current.revision }
  }
  const replaceSaved = async (input: z.infer<typeof dataSchemas['saved.set']>) => {
    const { current } = await profileFor(input.profileId)
    if (input.profileId === INCOGNITO_PROFILE_ID) refused('ACTION_UNAVAILABLE', 'Private profile data is session-only')
    if (new Set(input.pages.map(value => value.url)).size !== input.pages.length) refused('INVALID_INPUT', 'Saved page URLs must be unique')
    const existing = await savedRows(input.profileId, input.kind)
    if (existing.revision !== input.expectedRevision) conflict()
    const folders = input.folders ?? existing.folders.rows.sort((a, b) => Number(a.position) - Number(b.position)).map(normalizeSavedFolder).filter((value): value is SavedFolder => value !== null)
    const parents = new Map(folders.map(value => [value.id, value.parentId]))
    if (parents.size !== folders.length) refused('INVALID_INPUT', 'Saved folder IDs must be unique')
    for (const value of folders) {
      const seen = new Set<string>()
      for (let at: string | undefined = value.id; at !== undefined; at = parents.get(at)) {
        if (seen.has(at) || !parents.has(at)) refused('INVALID_INPUT', 'Saved folders must form a tree')
        seen.add(at)
      }
    }
    if (input.pages.some(value => value.folderId !== undefined && !parents.has(value.folderId))) refused('INVALID_INPUT', 'Saved page folder is unavailable')
    const pageKeys = existing.pages.rows.map(row => keyFor(row, ['profileId', 'kind', 'url'])), folderKeys = existing.folders.rows.map(row => keyFor(row, ['id']))
    if (!pageKeys.length && !folderKeys.length && !input.pages.length && !folders.length) return { pages: [], folders: [], revision: existing.revision }
    const scope = { profileId: input.profileId, kind: input.kind }
    const result = await transact([
      ...(pageKeys.length ? [{ dataset: 'saved_pages', operation: 'delete-many' as const, keys: pageKeys }] : []),
      ...(folderKeys.length ? [{ dataset: 'saved_folders', operation: 'delete-many' as const, keys: folderKeys }] : []),
      { dataset: 'saved_folders', operation: 'upsert', values: folders.map((value, position) => ({ id: value.id, name: value.name, parentId: value.parentId ?? null, ...scope, position })) },
      { dataset: 'saved_pages', operation: 'upsert', values: input.pages.map((value, position) => ({ url: value.url, title: value.title, ts: value.ts, folderId: value.folderId ?? null, ...scope, position })) }
    ], { expected: [{ dataset: 'saved_pages', revision: existing.pages.revision }, { dataset: 'saved_folders', revision: existing.folders.revision }, { dataset: 'profiles', revision: current.revisions.profiles }] })
    api.rpc.emit('data.changed', { domains: ['saved'], profileId: input.profileId })
    return { pages: input.pages, folders, revision: result.revision }
  }
  const clearVisits = async (input: { profileId: string; expectedRevision: number }) => {
    const { current, selected } = await profileFor(input.profileId)
    if (selected.private) refused('ACTION_UNAVAILABLE', 'Private profile data is session-only')
    const existing = await rows('visits', { profileId: input.profileId })
    if (existing.revision !== input.expectedRevision) conflict()
    if (!existing.rows.length) return { pages: [], revision: existing.revision }
    const result = await transact([{ dataset: 'visits', operation: 'delete-many', keys: existing.rows.map(row => keyFor(row, ['id'])) }], { expected: [{ dataset: 'visits', revision: input.expectedRevision }, { dataset: 'profiles', revision: current.revisions.profiles }] })
    api.rpc.emit('data.changed', { domains: ['history'], profileId: input.profileId })
    return { pages: [], revision: result.revision }
  }
  // Deleting named visits cannot discard a visit the caller never saw, so it needs no list revision.
  const deleteVisits = async (input: { profileId: string; ids: string[] }) => {
    const { current, selected } = await profileFor(input.profileId)
    if (selected.private) refused('ACTION_UNAVAILABLE', 'Private profile data is session-only')
    const wanted = new Set(input.ids), existing = await rows('visits', { profileId: input.profileId })
    const keys = existing.rows.filter(row => wanted.has(String(row.id))).map(row => keyFor(row, ['id']))
    if (!keys.length) return { deleted: 0 }
    await transact([{ dataset: 'visits', operation: 'delete-many', keys }], { expected: [{ dataset: 'visits', revision: existing.revision }, { dataset: 'profiles', revision: current.revisions.profiles }] })
    api.rpc.emit('data.changed', { domains: ['history'], profileId: input.profileId })
    return { deleted: keys.length }
  }
  const retitleVisit = async (input: { profileId: string; id: string; title: string }) => {
    const { selected } = await profileFor(input.profileId)
    if (selected.private) return { updated: false }
    const existing = await rows('visits', { id: input.id })
    const row = existing.rows.find(value => value.profileId === input.profileId)
    if (!row || row.title === input.title) return { updated: false }
    await transact([{ dataset: 'visits', operation: 'upsert', values: [{ ...row, title: input.title }] }], { expected: [{ dataset: 'visits', revision: existing.revision }] })
    return { updated: true }
  }
  return {
    'profiles.list': async (raw: unknown) => { parsed(dataSchemas['profiles.list'], raw); return list() },
    'profiles.set': replace,
    'profiles.create': async (raw: unknown) => { const input = parsed(dataSchemas['profiles.create'], raw), current = await list(); return replace({ expected: input.expected, profiles: [...current.profiles, { id: newProfileId(), name: input.name, createdAt: Date.now(), assistant: true, ...normalizeProfileAdblock({}) }] }) },
    'profiles.patch': async (raw: unknown) => {
      const input = parsed(dataSchemas['profiles.patch'], raw), { current, selected } = await profileFor(input.id)
      if (selected.id === INCOGNITO_PROFILE_ID && ['name', 'icon', 'private', 'assistant'].some(key => Object.hasOwn(input.patch, key))) refused('ACTION_UNAVAILABLE', 'Private profile identity cannot change')
      return replace({ expected: input.expected, profiles: current.profiles.map(value => value.id === input.id ? { ...value, ...input.patch } : value) })
    },
    'profiles.delete': async (raw: unknown) => { const input = parsed(dataSchemas['profiles.delete'], raw), current = await list(); if (!current.profiles.some(value => value.id === input.id)) refused('TARGET_NOT_FOUND', 'Browser profile is unavailable'); if (!canDeleteProfile(current.profiles, input.id)) refused('ACTION_UNAVAILABLE', 'Profile cannot be deleted'); return replace({ expected: input.expected, profiles: current.profiles.filter(value => value.id !== input.id) }) },
    'saved.list': (raw: unknown) => savedList(parsed(dataSchemas['saved.list'], raw)),
    'saved.set': (raw: unknown) => replaceSaved(parsed(dataSchemas['saved.set'], raw)),
    'history.list': (raw: unknown) => visitList(parsed(dataSchemas['history.list'], raw)),
    'history.clear': (raw: unknown) => clearVisits(parsed(dataSchemas['history.clear'], raw)),
    'history.delete': (raw: unknown) => deleteVisits(parsed(dataSchemas['history.delete'], raw)),
    'history.retitle': (raw: unknown) => retitleVisit(parsed(dataSchemas['history.retitle'], raw)),
    'history.append': async (raw: unknown) => {
      const input = parsed(dataSchemas['history.append'], raw), remembered = known && known.profiles.find(value => value.id === input.profileId)
      const { current, selected } = remembered ? { current: known!, selected: remembered } : await profileFor(input.profileId)
      if (selected.private) return { recorded: false }
      if (!/^https?:/i.test(input.page.url)) refused('INVALID_INPUT', 'History accepts HTTP(S) URLs only')
      // The session owner's IDs come from its own store, and the primary key still refuses a duplicate.
      if (!session && (await rows('visits', { id: input.id })).rows.length) refused('INVALID_INPUT', 'History entry ID already exists')
      const insert = (profiles: number) => transact([{ dataset: 'visits', operation: 'insert', values: [{ ...input.page, id: input.id, profileId: input.profileId }] }], { expected: [{ dataset: 'profiles', revision: profiles }] })
      await insert(current.revisions.profiles).catch(async (error: unknown) => {
        if (!remembered || (error as { code?: unknown } | null)?.code !== 'REVISION_CONFLICT') throw error
        known = undefined
        await insert((await profileFor(input.profileId)).current.revisions.profiles)
      })
      return { recorded: true }
    }
  }
}
export type ProfilesSnapshot = z.infer<typeof dataOutputSchemas.profiles>
export type PagesSnapshot = z.infer<typeof dataOutputSchemas.pages>
export type SavedSnapshot = z.infer<typeof dataOutputSchemas.saved>
export function registerDataOwner(api: PluginBackendApi): () => void {
  const ui = createDataOwner(api, undefined, true)
  const disposers = Object.keys(dataSchemas).flatMap(method => [
    api.rpc.handle(`data.${method}`, input => ui[method as keyof typeof ui](input)),
    api.rpc.handleOperation(`command.${method}`, (input, context) => createDataOwner(context.api, () => context.cancellation.throwIfAborted())[method as keyof typeof ui](input))
  ])
  return () => disposers.forEach(dispose => dispose())
}
