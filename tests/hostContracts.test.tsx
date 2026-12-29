import { readdirSync, readFileSync as readStyleFile } from 'node:fs'
import { join as joinStylePath } from 'node:path'
import { DEFAULT_PALETTE } from '@valley/plugin-sdk/palette'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PLUGIN_SURFACE_V1 } from '@valley/plugin-sdk'
import { createMockValleyApi } from './mock'
import * as plugin from '../src/index'
import config from '../config.json'
import { getStore } from '../src/store'
import { injectStyles } from '../src/styles'

afterEach(() => { document.head.querySelectorAll('style[id]').forEach((style) => style.remove()); delete document.documentElement.dataset.theme })

describe('package host contracts', () => {
  it('provides a surface for each declared slot, exports each declared view and reads no index', async () => {
    const mock = createMockValleyApi({ indexEntries: [{ relPath: 'Unrelated.md', title: 'Unrelated', kind: 'note', mtimeMs: 1 }] })
    const observe = vi.spyOn(mock.api.index, 'observe')
    const dispose = plugin.register(mock.api)
    try {
      await getStore()!.loadConfig()
      const providers = mock.api.interop.extensions.providers(PLUGIN_SURFACE_V1)
      expect(providers.map(({ extension }) => extension.surface).sort()).toEqual(Object.keys(config.uiSlots).sort())
      const snapshots = providers.map(({ extension }) => extension.getSnapshot())
      mock.emitState({ indexEntries: [{ relPath: 'Changed.md', title: 'Changed', kind: 'note', mtimeMs: 2 }] })
      expect(providers.map(({ extension }) => extension.getSnapshot())).toEqual(snapshots)
      expect(observe).not.toHaveBeenCalled()
      const views = config.ui.views as Record<string, { export: string }>
      for (const { export: name } of Object.values(views)) expect((plugin as unknown as Record<string, unknown>)[name], name).toBeTypeOf('function')
      const published = new Set(config.ui.published.map(({ id }) => id))
      for (const { capture, route } of config.ui.bookmarks) {
        expect(published.has(capture), capture).toBe(true)
        expect(Object.keys(config.ui.routes)).toContain(route)
      }
    } finally { await dispose() }
  })
  it('owns and disposes its stylesheet in every theme', () => {
    for (const theme of ['dark', 'light']) {
      document.documentElement.dataset.theme = theme
      for (let pass = 0; pass < 2; pass++) {
        const dispose = injectStyles()
        expect(document.querySelectorAll('#notes-web-styles')).toHaveLength(1)
        dispose()
        expect(document.querySelectorAll('#notes-web-styles')).toHaveLength(0)
      }
    }
  })
})



function styleSources(root: string): string[] {
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isSymbolicLink() || /claude/i.test(entry.name) || ['tests', '__tests__', 'node_modules'].includes(entry.name)) return []
    const file = joinStylePath(root, entry.name)
    return entry.isDirectory() ? styleSources(file) : /\.(?:css|ts|tsx)$/.test(entry.name) ? [file] : []
  })
}

it('keeps package styles tokenized, scalable, and consistent with SDK drop markers', () => {
  const hexes = new Set(DEFAULT_PALETTE.flatMap((color) => [color.light, color.dark]))
  hexes.delete('#3b82f6')
  const fixedGlyph = new RegExp('web-(?:profile-chevron|profile-mark|icon-btn|list-remove)')
  const retired = /var\(--(?:pink-color|danger-color|red-color|red|monospace-font|font-monospace|font-mono|code-font|ui-font|tint-blue-(?:bg|text))\b|--(?:pink-color|danger-color|red-color|red|monospace-font|font-monospace|font-mono|code-font|ui-font|tint-blue-(?:bg|text))\s*:/
  for (const file of styleSources(joinStylePath(process.cwd(), 'src'))) {
    const source = readStyleFile(file, 'utf8')
    expect(source, file).not.toMatch(retired)
    for (const hex of hexes) expect(source.toLowerCase(), file).not.toContain(hex)
    for (const [, selector, body] of source.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
      if (/\.drop-(?:before|after)\b|\[data-drop-position|is-drop-target/.test(selector) && /\bheight:/.test(body)) expect(body, `${file}: ${selector}`).toContain('var(--drop-indicator-fill)')
      if (/(?<![-\w])font-size:\s*[0-9.]+px/.test(body)) expect(selector, file).toMatch(fixedGlyph)
    }
  }
})
