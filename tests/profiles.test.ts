import { describe, expect, it } from 'vitest'
import {
  canDeleteProfile,
  DEFAULT_ADBLOCK_FREQUENCY,
  DEFAULT_ADBLOCK_RULES,
  DEFAULT_PROFILE_ID,
  DEFAULT_SETTINGS,
  formatHistoryTimestamp,
  groupHistory,
  INCOGNITO_PROFILE_ID,
  incognitoProfile,
  isIncognito,
  normalizeProfile,
  normalizeSettings,
  normalProfiles,
  partitionFor,
  profilePartitions,
  reconcileProfiles,
  type WebProfile
} from '../src/profiles'

const profile = (id: string, patch: Partial<WebProfile> = {}): WebProfile => ({
  id,
  name: id.toUpperCase(),
  createdAt: 1,
  assistant: true,
  adblockEnabled: true,
  adblockRules: DEFAULT_ADBLOCK_RULES,
  adblockFrequency: DEFAULT_ADBLOCK_FREQUENCY,
  ...patch
})

describe('reconcileProfiles', () => {
  it('carries icon, Private and Assistant through a round trip', () => {
    const [fungi, spores] = reconcileProfiles([
      profile('fungi', { icon: 'leaf', private: true }),
      profile('spores', { assistant: false })
    ])
    expect(fungi).toMatchObject({ icon: 'leaf', private: true, assistant: true })
    expect(spores.assistant).toBe(false)
    expect(spores.private).toBeUndefined()
  })

  it('omits the optional flags when they are unset and has no hidden flag', () => {
    const [fungi] = reconcileProfiles([{ ...profile('fungi'), hidden: true } as WebProfile])
    expect(fungi).toEqual({
      id: 'fungi',
      name: 'FUNGI',
      createdAt: 1,
      assistant: true,
      adblockEnabled: true,
      adblockRules: DEFAULT_ADBLOCK_RULES,
      adblockFrequency: DEFAULT_ADBLOCK_FREQUENCY
    })
  })

  it('still pins Default as the fallback and Incognito last, private and without the assistant', () => {
    const profiles = reconcileProfiles([])
    expect(profiles.map((p) => p.id)).toEqual([DEFAULT_PROFILE_ID, INCOGNITO_PROFILE_ID])
    expect(profiles[1]).toMatchObject({ private: true, assistant: false })
  })

  it('never lets a stored Incognito row turn its Assistant on', () => {
    const profiles = reconcileProfiles([profile('fungi'), { ...incognitoProfile(), assistant: true, private: false }])
    expect(profiles.find(isIncognito)).toMatchObject({ private: true, assistant: false })
  })

  it('preserves a customized Default alongside additional profiles', () => {
    const profiles = reconcileProfiles([
      profile(DEFAULT_PROFILE_ID, { name: 'Canopy', icon: 'leaf' }),
      profile('fungi')
    ])
    expect(profiles.map((entry) => entry.id)).toEqual([DEFAULT_PROFILE_ID, 'fungi', INCOGNITO_PROFILE_ID])
    expect(profiles[0]).toMatchObject({ name: 'Canopy', icon: 'leaf' })
  })
})

describe('canDeleteProfile', () => {
  it('protects the last normal profile but allows deleting Default when another remains', () => {
    const onlyDefault = reconcileProfiles([])
    expect(canDeleteProfile(onlyDefault, DEFAULT_PROFILE_ID)).toBe(false)
    const withAnother = reconcileProfiles([...onlyDefault, profile('fungi')])
    expect(canDeleteProfile(withAnother, DEFAULT_PROFILE_ID)).toBe(true)
    expect(canDeleteProfile(withAnother, 'fungi')).toBe(true)
    expect(canDeleteProfile(withAnother, INCOGNITO_PROFILE_ID)).toBe(false)
  })

  it('counts a private normal profile as a normal profile', () => {
    const profiles = reconcileProfiles([profile('fungi'), profile('spores', { private: true })])
    expect(canDeleteProfile(profiles, 'fungi')).toBe(true)
    expect(canDeleteProfile(profiles, 'spores')).toBe(true)
  })
})

describe('normalizeProfile', () => {
  it('reads icon, Private and Assistant tolerantly and drops a stored hidden flag', () => {
    expect(normalizeProfile({ id: 'fungi', name: 'Fungi', icon: ' leaf ', hidden: true, private: true, assistant: false })).toEqual({
      id: 'fungi',
      name: 'Fungi',
      createdAt: 0,
      icon: 'leaf',
      private: true,
      assistant: false,
      adblockEnabled: true,
      adblockRules: DEFAULT_ADBLOCK_RULES,
      adblockFrequency: DEFAULT_ADBLOCK_FREQUENCY
    })
  })

  it('drops a blank icon, defaults Assistant on and ignores a non-boolean Private', () => {
    const p = normalizeProfile({ id: 'fungi', icon: '   ', private: 'yes' })
    expect(p).not.toBeNull()
    expect(p?.icon).toBeUndefined()
    expect(p?.private).toBeUndefined()
    expect(p?.assistant).toBe(true)
  })
})

describe('normalProfiles', () => {
  it('lists every normal profile in order, private ones included, never Incognito', () => {
    const profiles = [profile('fungi'), profile('spores', { private: true, assistant: false }), incognitoProfile()]
    expect(normalProfiles(profiles).map((p) => p.id)).toEqual(['fungi', 'spores'])
  })
})

describe('partitionFor', () => {
  it('names a persistent partition for a normal profile and an in-memory one while it is private', () => {
    expect(partitionFor(profile(DEFAULT_PROFILE_ID))).toBe('persist:web-default')
    expect(partitionFor(profile(DEFAULT_PROFILE_ID, { private: true }))).toBe('web-default')
    expect(partitionFor(profile('fungi'))).toBe('persist:web_fungi')
    expect(partitionFor(profile('fungi', { private: true }))).toBe('web_fungi')
    expect(partitionFor(incognitoProfile())).toBe('web-incognito')
    expect(partitionFor({ id: INCOGNITO_PROFILE_ID })).toBe('web-incognito')
  })

  it('lists both partitions a profile can run in, once each', () => {
    expect(profilePartitions('fungi')).toEqual(['persist:web_fungi', 'web_fungi'])
    expect(profilePartitions(INCOGNITO_PROFILE_ID)).toEqual(['web-incognito'])
  })
})

describe('normalizeSettings', () => {
  it('no longer carries a saved-page folder', () => {
    expect(normalizeSettings({ savedPageFolder: 'Web clips' })).toEqual(DEFAULT_SETTINGS)
    expect(DEFAULT_SETTINGS).not.toHaveProperty('savedPageFolder')
  })

  it('accepts both additional search engines and defaults website new tabs on', () => {
    expect(normalizeSettings({ searchEngine: 'baidu' }).searchEngine).toBe('baidu')
    expect(normalizeSettings({ searchEngine: 'yahoo' }).searchEngine).toBe('yahoo')
    expect(normalizeSettings({}).openWebsiteOnNewTab).toBe(true)
    expect(normalizeSettings({ openWebsiteOnNewTab: false }).openWebsiteOnNewTab).toBe(false)
  })
})

describe('groupHistory', () => {
  // The per-entry definition the boundary-based grouping must match: calendar days between local midnights.
  function reference(ts: number, now: number): string {
    const startOfDay = (t: number): number => new Date(t).setHours(0, 0, 0, 0)
    const todayStart = startOfDay(now)
    const entryStart = startOfDay(ts)
    if (entryStart === todayStart) {
      const hour = new Date(ts).getHours()
      return hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening'
    }
    const daysAgo = Math.round((todayStart - entryStart) / 86400000)
    if (daysAgo === 1) return 'yesterday'
    if (daysAgo <= 7) return 'week'
    if (daysAgo <= 31) return 'month'
    if (daysAgo <= 365) return 'year'
    if (daysAgo <= 365 * 3) return 'threeYears'
    return 'past'
  }

  it('puts every entry in the group of its calendar-day distance, around DST changes and edges', () => {
    const nows = [new Date(2026, 2, 29, 1, 30), new Date(2026, 9, 25, 2, 30), new Date(2026, 11, 11, 0, 0), new Date(2026, 11, 11, 23, 59), new Date(2027, 0, 1, 12, 0)].map(d => d.getTime())
    for (const now of nows) {
      const midnight = new Date(now).setHours(0, 0, 0, 0)
      const ts: number[] = [NaN, 0, now + 3 * 86400000]
      for (let k = -2; k < 1100; k++) for (const offset of [0, 1, 43200000 - 1, 43200000, 64800000, 86400000 - 1]) ts.push(new Date(midnight).setDate(new Date(now).getDate() - k) + offset)
      const items = ts.map((value, id) => ({ ts: value, id }))
      const expected = new Map<string, number[]>()
      for (const item of items) expected.set(reference(item.ts, now), [...expected.get(reference(item.ts, now)) ?? [], item.id])
      const groups = groupHistory(items, now)
      expect(groups.map(group => group.key)).toEqual(['morning', 'afternoon', 'evening', 'yesterday', 'week', 'month', 'year', 'threeYears', 'past'].filter(key => expected.has(key)))
      for (const group of groups) expect(group.items.map(item => item.id)).toEqual(expected.get(group.key))
    }
  })

  it('formats timestamps with the date pattern and 12h or 24h time, repeatedly', () => {
    const ts = new Date(2026, 11, 11, 15, 4).getTime()
    for (let i = 0; i < 3; i++) {
      expect(formatHistoryTimestamp(ts, 'dd.mm.yyyy', '24h')).toBe('11.12.2026 · 15:04')
      expect(formatHistoryTimestamp(ts, 'yyyy-mm-dd', '12h')).toMatch(/^2026-12-11 · 03:04\s?pm$/i)
    }
  })
})
