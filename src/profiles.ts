import { z } from 'zod'
import { parseDatePattern, type DateToken } from '@valley/plugin-sdk/datePattern'

/**
 * Pure profile + settings helpers (unit-tested). A *profile* is an isolated
 * persistent browser session: its `partition` keys Electron's cookie/cache/storage
 * store, so two profiles never share a login. History is kept per profile.
 */
export interface WebProfile {
  id: string
  name: string
  createdAt: number
  /** Private browsing (always on for Incognito): an in-memory session, no Timeline, a fixed tab label. */
  private?: boolean
  /** The assistant may list, open and drive this profile's tabs (never for Incognito). */
  assistant: boolean
  /** Glyph id from `PROFILE_GLYPHS` (icons.tsx); empty → the name's first letter. */
  icon?: string
  adblockEnabled: boolean
  adblockRules: string
  adblockFrequency: number
}

export const profileSettingsPatchSchema = z.object({
  name: z.string().trim().min(1).max(500).optional(), icon: z.string().max(128).optional(), private: z.boolean().optional(), assistant: z.boolean().optional(),
  adblockEnabled: z.boolean().optional(), adblockRules: z.string().max(65536).optional(), adblockFrequency: z.number().int().min(0).max(3650).optional()
}).strict().refine(value => Object.keys(value).length > 0)

export interface HistoryEntry {
  url: string
  title: string
  ts: number
  /** The stored visit's record ID (Timeline entries only). */
  id?: string
}

/** A saved page entry — used for history (timeline), favorites and the reading
 *  list. Favorites and reading-list pages may sit in a folder. */
export interface SavedPage extends HistoryEntry {
  folderId?: string
}

/** A favorites or reading-list folder; `parentId` nests it under another folder. */
export interface SavedFolder {
  id: string
  name: string
  parentId?: string
}

export type SearchEngineId = 'google' | 'bing' | 'duckduckgo' | 'baidu' | 'yahoo'

export interface WebSettings {
  homepage: string
  searchEngine: SearchEngineId
  openExternalInApp: boolean
  openWebsiteOnNewTab: boolean
}

export const DEFAULT_PROFILE_ID = 'default'
export const INCOGNITO_PROFILE_ID = 'incognito'
export const DEFAULT_ADBLOCK_RULES = 'https://easylist.to/easylist/easylist.txt\nhttps://easylist.to/easylist/easyprivacy.txt'
export const DEFAULT_ADBLOCK_FREQUENCY = 7

export const DEFAULT_SETTINGS: WebSettings = {
  homepage: '',
  searchEngine: 'google',
  openExternalInApp: false,
  openWebsiteOnNewTab: true
}

function defaultProfile(): WebProfile {
  return {
    id: DEFAULT_PROFILE_ID,
    name: 'Default',
    createdAt: 0,
    assistant: true,
    adblockEnabled: true,
    adblockRules: DEFAULT_ADBLOCK_RULES,
    adblockFrequency: DEFAULT_ADBLOCK_FREQUENCY
  }
}

/** The pre-seeded private profile: an isolated session that records no history. */
export function incognitoProfile(): WebProfile {
  return {
    id: INCOGNITO_PROFILE_ID,
    name: 'Incognito',
    createdAt: 0,
    private: true,
    assistant: false,
    adblockEnabled: true,
    adblockRules: DEFAULT_ADBLOCK_RULES,
    adblockFrequency: DEFAULT_ADBLOCK_FREQUENCY
  }
}

export function normalizeProfileAdblock(r: {
  adblockEnabled?: unknown
  adblockRules?: unknown
  adblockFrequency?: unknown
}): Pick<WebProfile, 'adblockEnabled' | 'adblockRules' | 'adblockFrequency'> {
  return {
    adblockEnabled: typeof r.adblockEnabled === 'boolean' ? r.adblockEnabled : true,
    adblockRules: typeof r.adblockRules === 'string' ? r.adblockRules : DEFAULT_ADBLOCK_RULES,
    adblockFrequency:
      typeof r.adblockFrequency === 'number' && Number.isInteger(r.adblockFrequency) && r.adblockFrequency >= 0
        ? r.adblockFrequency
        : DEFAULT_ADBLOCK_FREQUENCY
  }
}

export function reconcileProfiles(profiles: WebProfile[]): WebProfile[] {
  const seen = new Set<string>()
  const incognitoAdblock = normalizeProfileAdblock(profiles.find((profile) => profile.id === INCOGNITO_PROFILE_ID) ?? {})
  const normal = profiles
    .filter((profile) => {
      if (profile.id === INCOGNITO_PROFILE_ID || seen.has(profile.id)) return false
      seen.add(profile.id)
      return true
    })
    .map(({ id, name, createdAt, icon, private: isPrivate, assistant, ...adblock }) => {
      const profile: WebProfile = { id, name, createdAt, assistant: assistant !== false, ...normalizeProfileAdblock(adblock) }
      if (isPrivate) profile.private = true
      if (icon) profile.icon = icon
      return profile
    })
  return [...(normal.length > 0 ? normal : [defaultProfile()]), { ...incognitoProfile(), ...incognitoAdblock }]
}

/** The built-in Incognito profile (fixed identity, session-only lists, never the assistant's). */
export function isIncognito(profile: Pick<WebProfile, 'id'> | undefined): boolean {
  return profile?.id === INCOGNITO_PROFILE_ID
}

/** The user's own profiles (every one except Incognito): the switcher, the toolbar menu and the deletable set. */
export function normalProfiles(profiles: WebProfile[]): WebProfile[] {
  return profiles.filter((p) => !isIncognito(p))
}

export function canDeleteProfile(profiles: WebProfile[], id: string): boolean {
  return id !== INCOGNITO_PROFILE_ID && profiles.some((entry) => entry.id === id) && normalProfiles(profiles).length > 1
}

/** Electron partition for a profile. A private profile (Incognito included) gets a
 *  bare (non-`persist:`) partition name — Electron keeps those in memory only, so
 *  its cookies/cache/storage never touch disk and vanish with the session. Every
 *  other profile gets a `persist:` partition (isolated, durable cookies/storage). */
export function partitionFor(profile: Pick<WebProfile, 'id' | 'private'>): string {
  if (isIncognito(profile)) return 'web-incognito'
  const name = profile.id === DEFAULT_PROFILE_ID ? 'web-default' : `web_${profile.id}`
  return profile.private ? name : `persist:${name}`
}

/** Both partitions a profile can run in (its durable one and its private in-memory one). */
export function profilePartitions(id: string): string[] {
  return [...new Set([partitionFor({ id }), partitionFor({ id, private: true })])]
}

export function newProfileId(): string {
  return `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

const SEARCH: Record<SearchEngineId, (q: string) => string> = {
  google: (q) => `https://www.google.com/search?q=${encodeURIComponent(q)}`,
  bing: (q) => `https://www.bing.com/search?q=${encodeURIComponent(q)}`,
  duckduckgo: (q) => `https://duckduckgo.com/?q=${encodeURIComponent(q)}`,
  baidu: (q) => `https://www.baidu.com/s?wd=${encodeURIComponent(q)}`,
  yahoo: (q) => `https://search.yahoo.com/search?p=${encodeURIComponent(q)}`
}

export function searchUrl(engine: SearchEngineId, query: string): string {
  return (SEARCH[engine] ?? SEARCH.google)(query)
}

/** Normalize a loaded record into a WebProfile (tolerant of partial data). */
export function normalizeProfile(r: Record<string, unknown>): WebProfile | null {
  const id = typeof r.id === 'string' ? r.id.trim() : ''
  if (!id) return null
  const name = typeof r.name === 'string' && r.name.trim() ? r.name : id
  const createdAt = typeof r.createdAt === 'number' ? r.createdAt : 0
  const profile: WebProfile = { id, name, createdAt, assistant: r.assistant !== false, ...normalizeProfileAdblock(r) }
  if (r.private === true) profile.private = true
  if (typeof r.icon === 'string' && r.icon.trim()) profile.icon = r.icon.trim()
  return profile
}

/** Normalize a loaded record into a SavedPage (favorites / reading list / history). */
export function normalizeSavedPage(r: Record<string, unknown>): SavedPage | null {
  const url = typeof r.url === 'string' ? r.url : ''
  if (!url) return null
  return {
    url,
    title: typeof r.title === 'string' ? r.title : '',
    ts: typeof r.ts === 'number' ? r.ts : 0,
    ...(typeof r.id === 'string' && r.id ? { id: r.id } : {}),
    ...(typeof r.folderId === 'string' && r.folderId ? { folderId: r.folderId } : {})
  }
}

export function normalizeSavedFolder(r: Record<string, unknown>): SavedFolder | null {
  const id = typeof r.id === 'string' ? r.id : ''
  const name = typeof r.name === 'string' ? r.name.trim() : ''
  if (!id || !name) return null
  return { id, name, ...(typeof r.parentId === 'string' && r.parentId ? { parentId: r.parentId } : {}) }
}

/** The folder IDs of `id` and everything nested below it. */
export function folderFamily(folders: SavedFolder[], id: string): Set<string> {
  const family = new Set([id])
  let grew = true
  while (grew) {
    grew = false
    for (const folder of folders) {
      if (folder.parentId && family.has(folder.parentId) && !family.has(folder.id)) { family.add(folder.id); grew = true }
    }
  }
  return family
}

/** Format a Timeline entry's timestamp using the host's General-settings
 *  date/time format (`dateFormat` pattern + 12h/24h), so history reads the same
 *  as dates shown elsewhere in the app. */
/** Hostname for a page's secondary line (falls back to the url). */
export function hostOf(url: string): string {
  try {
    return new URL(url).hostname || url
  } catch {
    return url
  }
}

export function formatHistoryTimestamp(ts: number, dateFormat: string, timeFormat: '24h' | '12h'): string {
  const d = new Date(ts)
  const pad = (n: number): string => String(n).padStart(2, '0')
  const values: Record<DateToken, string> = { dd: pad(d.getDate()), mm: pad(d.getMonth() + 1), yyyy: String(d.getFullYear()) }
  if (!datePatterns.has(dateFormat)) datePatterns.set(dateFormat, parseDatePattern(dateFormat))
  const parsed = datePatterns.get(dateFormat)
  const dateStr = parsed
    ? parsed.tokens.map((token, i) => values[token] + (parsed.separators[i] ?? '')).join('')
    : `${values.dd}.${values.mm}.${values.yyyy}`
  return `${dateStr} · ${timeFormatter(timeFormat).format(d)}`
}

const datePatterns = new Map<string, ReturnType<typeof parseDatePattern>>()
const timeFormatters = new Map<'24h' | '12h', Intl.DateTimeFormat>()

function timeFormatter(timeFormat: '24h' | '12h'): Intl.DateTimeFormat {
  let formatter = timeFormatters.get(timeFormat)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: timeFormat === '12h' })
    timeFormatters.set(timeFormat, formatter)
  }
  return formatter
}

export type TimelineGroupKey = 'morning' | 'afternoon' | 'evening' | 'yesterday' | 'week' | 'month' | 'year' | 'threeYears' | 'past'

const TIMELINE_GROUP_ORDER: TimelineGroupKey[] = [
  'morning',
  'afternoon',
  'evening',
  'yesterday',
  'week',
  'month',
  'year',
  'threeYears',
  'past'
]

/** Local midnight `days` calendar days before (or after, when negative) the day of `t`. */
function dayStart(t: number, days = 0): number {
  const d = new Date(t)
  if (days) d.setDate(d.getDate() - days)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/** Group boundaries for `now`: an entry in [dayStart(now, k), dayStart(now, k - 1)) is k calendar days old. */
function timelineBounds(now: number) {
  return { tomorrow: dayStart(now, -1), today: dayStart(now), yesterday: dayStart(now, 1), week: dayStart(now, 7), month: dayStart(now, 31), year: dayStart(now, 365), threeYears: dayStart(now, 365 * 3) }
}

function timelineGroupKey(ts: number, bounds: ReturnType<typeof timelineBounds>): TimelineGroupKey {
  if (ts >= bounds.tomorrow) return 'week'
  if (ts >= bounds.today) {
    const hour = new Date(ts).getHours()
    if (hour < 12) return 'morning'
    if (hour < 18) return 'afternoon'
    return 'evening'
  }
  if (ts >= bounds.yesterday) return 'yesterday'
  if (ts >= bounds.week) return 'week'
  if (ts >= bounds.month) return 'month'
  if (ts >= bounds.year) return 'year'
  if (ts >= bounds.threeYears) return 'threeYears'
  return 'past'
}

/** Changes exactly when `groupHistory` would bucket the same entries differently (a new local day). */
export function timelineKey(now = Date.now()): string {
  return Object.values(timelineBounds(now)).join()
}

/** Bucket Timeline entries into browser-style relative-time groups (This
 *  morning/afternoon/evening, Yesterday, Last week/month/year/3 years, Past) in
 *  chronological-bucket order, skipping empty buckets. `history` is expected
 *  newest-first; order within a bucket is preserved. */
export function groupHistory<T extends { ts: number }>(history: T[], now = Date.now()): { key: TimelineGroupKey; items: T[] }[] {
  const buckets = new Map<TimelineGroupKey, T[]>()
  const bounds = timelineBounds(now)
  for (const p of history) {
    const key = timelineGroupKey(p.ts, bounds)
    const list = buckets.get(key)
    if (list) list.push(p)
    else buckets.set(key, [p])
  }
  return TIMELINE_GROUP_ORDER.filter((key) => buckets.has(key)).map((key) => ({ key, items: buckets.get(key) as T[] }))
}

/** Merge a plugin-settings record onto the defaults (tolerant). */
export function normalizeSettings(s: Record<string, unknown>): WebSettings {
  const str = (v: unknown, d: string): string => (typeof v === 'string' ? v : d)
  const bool = (v: unknown, d: boolean): boolean => (typeof v === 'boolean' ? v : d)
  const eng = (v: unknown): SearchEngineId =>
    v === 'bing' || v === 'duckduckgo' || v === 'google' || v === 'baidu' || v === 'yahoo'
      ? v
      : DEFAULT_SETTINGS.searchEngine
  return {
    homepage: str(s.homepage, DEFAULT_SETTINGS.homepage),
    searchEngine: eng(s.searchEngine),
    openExternalInApp: bool(s.openExternalInApp, DEFAULT_SETTINGS.openExternalInApp),
    openWebsiteOnNewTab: bool(s.openWebsiteOnNewTab, DEFAULT_SETTINGS.openWebsiteOnNewTab)
  }
}
