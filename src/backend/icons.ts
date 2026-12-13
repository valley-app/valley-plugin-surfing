import type { PluginBackendApi } from '@valley/plugin-sdk'
import { DEFAULT_PROFILE_ICONS } from '../profileIconDefaults'

/** Seeds every missing built-in glyph into `.valley/assets/icons/surfing-icon/` (never overwriting
 *  or deleting a file there) and, with `read`, returns every SVG file of the folder. */
async function profileIcons(api: Pick<PluginBackendApi, 'storage'>, read: boolean): Promise<{ icons: Record<string, string>; failed: string[] }> {
  const grant = await api.storage.open({ area: 'metadata', path: 'assets/icons/surfing-icon', kind: 'directory', mode: 'write' })
  const location = (path: string) => ({ handle: grant.handle, path })
  try {
    await api.storage.mkdir(location(''))
    for (const [name, svg] of Object.entries(DEFAULT_PROFILE_ICONS)) {
      if (!await api.storage.stat(location(`${name}.svg`))) await api.storage.write(location(`${name}.svg`), svg)
    }
    const icons: Record<string, string> = {}
    const failed: string[] = []
    if (!read) return { icons, failed }
    let bytes = 0
    for (const entry of await api.storage.list(location(''))) {
      if (!/^[^/\\]+\.svg$/i.test(entry.name)) continue
      if (entry.kind !== 'file' || entry.size > 256_000 || bytes + entry.size > 2_000_000) { failed.push(entry.name); continue }
      try { icons[entry.name.slice(0, -4)] = await api.storage.read(location(entry.name)); bytes += entry.size }
      catch { failed.push(entry.name) }
    }
    return { icons, failed }
  } finally { await api.storage.close(grant.handle) }
}

export function registerProfileIcons(api: Pick<PluginBackendApi, 'storage' | 'rpc'>): () => void {
  void profileIcons(api, false).catch(() => {})
  return api.rpc.handle('profileIcons', () => profileIcons(api, true))
}
