import { describe, expect, it } from 'vitest'
import { createMockValleyApi, NS } from './mock'
import config from '../config.json'
import { initLocalization } from '../src/localization'
import { DETAIL_TEXT, footerItems } from '../src/workspaceDetails'
import type { WebStore, WebTabState } from '../src/store'

const store = { getSnapshot: () => ({ profiles: [{ id: 'main', name: 'Research' }, { id: 'quiet', name: 'Quiet', private: true }] }) } as unknown as WebStore

describe('website status bar details', () => {
  it('uses the trusted main-frame connection state of the tab it is asked about', () => {
    initLocalization(createMockValleyApi().api)
    const first: WebTabState = { url: 'https://good.example/page', title: 'Good', profileId: 'main' }
    const second: WebTabState = { url: 'https://old.example', title: 'Second', profileId: 'main', connection: { status: 'certificate-error', url: 'https://bad.example/page', revision: 3 } }
    expect(footerItems(store, second)).toMatchObject({ hostname: { text: 'bad.example' }, connection: { text: 'Certificate error' }, profile: { text: 'Research' } })
    expect(footerItems(store, first).connection.text).toBe('Unavailable')
    expect(footerItems(store, undefined)).toEqual({})
    second.connection = { status: 'loading', url: 'http://redirect.example/', revision: 4 }
    expect(footerItems(store, second)).toMatchObject({ hostname: { text: 'redirect.example' }, connection: { text: 'Loading' } })
    second.connection = { status: 'http', url: 'http://redirect.example/', revision: 5 }
    expect(footerItems(store, second).connection.text).toBe('HTTP')
  })

  it('gives a private page only its connection and profile, and keeps every text within Valley’s limit', () => {
    initLocalization(createMockValleyApi().api)
    const metadata = { siteName: 'Hidden site', language: 'en', icon: 'https://hidden.example/icon.png' }
    expect(footerItems(store, { url: 'https://hidden.example/', title: 'Hidden', profileId: 'quiet', metadata })).toEqual({ connection: { text: 'Unavailable' }, profile: { text: 'Quiet' } })
    const long = footerItems(store, { url: `https://long.example/${'a'.repeat(8000)}`, title: 'b'.repeat(8000), profileId: 'main', metadata })
    expect([long.url.text.length, long.title.text.length]).toEqual([DETAIL_TEXT, DETAIL_TEXT])
    expect(long.favicon).toEqual({ imageUrl: metadata.icon, text: 'Hidden site' })
  })

  it('declares each detail it can give, on the views that publish them', () => {
    const items = footerItems(store, { url: 'https://all.example/', title: 'All', profileId: 'main', metadata: { siteName: 'Site', language: 'en', icon: 'https://all.example/icon.png' } })
    expect(Object.keys(items).sort()).toEqual(config.ui.footerDetails.flatMap((detail) => detail.items.map(({ id }) => id)).filter((id, index, all) => all.indexOf(id) === index).sort())
    expect(NS).toBe('valley-app.surfing')
  })
})
