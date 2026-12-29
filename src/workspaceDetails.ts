import type { ValleyPluginApi } from '@valley/plugin-sdk'
import type { WebStore, WebTabState } from './store'
import { uiText } from './localization'

export interface SurfingFileBookmarkState { path: string; search: string; page: number; selected: string | null }
const fileBookmarks = (api: ValleyPluginApi) => api.runtime.getOrCreate('surfing.fileBookmarks', () => ({ values: new Map<string, SurfingFileBookmarkState>(), listeners: new Set<() => void>() }))
export function readSurfingFileBookmark(api: ValleyPluginApi, path: string): SurfingFileBookmarkState {
  const runtime = fileBookmarks(api)
  if (!runtime.values.has(path)) runtime.values.set(path, { path, search: '', page: 0, selected: null })
  return runtime.values.get(path)!
}
export function updateSurfingFileBookmark(api: ValleyPluginApi, path: string, patch: Partial<SurfingFileBookmarkState>): void {
  const runtime = fileBookmarks(api)
  runtime.values.set(path, { ...readSurfingFileBookmark(api, path), ...patch, path })
  runtime.listeners.forEach(listener => listener())
}
export function subscribeSurfingFileBookmarks(api: ValleyPluginApi, listener: () => void): () => void {
  const runtime = fileBookmarks(api)
  runtime.listeners.add(listener)
  return () => { runtime.listeners.delete(listener) }
}

/** The longest text Valley takes in one published detail. */
export const DETAIL_TEXT = 4096
const DETAIL_IMAGE = 32_768

type FooterItems = Record<string, { text: string; imageUrl?: string }>

/** The status bar details of a website tab or a shortcut file. A private profile's page gives only its connection and profile. */
export function footerItems(store: WebStore, tab: WebTabState | undefined): FooterItems {
  if (!tab) return {}
  const items: FooterItems = {}
  const add = (id: string, text: string | undefined): void => { if (text) items[id] = { text: text.slice(0, DETAIL_TEXT) } }
  const profile = store.getSnapshot().profiles.find(entry => entry.id === tab.profileId)
  add('connection', uiText(`details.connection.${tab.connection?.status ?? 'unavailable'}`))
  add('profile', profile?.name)
  if (!profile || profile.private) return items
  const url = tab.connection?.url || tab.url, icon = tab.metadata?.icon
  try { add('hostname', new URL(url).hostname) } catch { /* A blank tab has no site. */ }
  add('url', url)
  add('title', tab.title)
  add('siteName', tab.metadata?.siteName)
  add('language', tab.metadata?.language)
  if (icon && icon.length <= DETAIL_IMAGE && /^(https?:|data:image\/)/i.test(icon)) items.favicon = { imageUrl: icon, text: (tab.metadata?.siteName || tab.title).slice(0, DETAIL_TEXT) }
  return items
}
