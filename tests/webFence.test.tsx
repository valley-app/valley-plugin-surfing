import * as React from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { createMockValleyApi } from './mock'
import { initRuntime } from '../src/runtime'
import { register } from '../src/index'
import { DEFAULT_FENCE_HEIGHT, readWebFence, WEB_FENCE_LANGUAGE } from '../src/webFence'
import { UrlFileView } from '../src/UrlFileView'

afterEach(() => { cleanup(); vi.unstubAllGlobals(); document.body.innerHTML = '' })

describe('readWebFence', () => {
  it('takes the first web address of the body and an optional height', () => {
    expect(readWebFence('https://example.com/a?b=1')).toEqual({ url: 'https://example.com/a?b=1', height: DEFAULT_FENCE_HEIGHT })
    expect(readWebFence('url: https://example.com\nheight: 640')).toEqual({ url: 'https://example.com', height: 640 })
    expect(readWebFence('height: 50\nhttps://www.youtube.com')).toEqual({ url: 'https://www.youtube.com', height: 120 })
    expect(readWebFence('height: 9000\nhttps://example.com').height).toBe(2000)
    expect(readWebFence('ftp://example.com\njavascript:alert(1)').url).toBe('')
  })
})

describe('the surfing fence', () => {
  it('claims the surfing language with URL embeds and draws the website lazily in the active profile', async () => {
    let intersect: (() => void) | undefined
    vi.stubGlobal('IntersectionObserver', class {
      constructor(callback: IntersectionObserverCallback) { intersect = () => callback([{ isIntersecting: true } as IntersectionObserverEntry], this as unknown as IntersectionObserver) }
      observe(): void {}
      disconnect(): void {}
    })
    const mock = createMockValleyApi()
    initRuntime(mock.api)
    mock.api.ui.renderReact = (element, node) => { const root = createRoot(element); act(() => root.render(node)); return () => act(() => root.unmount()) }
    const dispose = register(mock.api)
    try {
      expect(mock.codeBlockUrlEmbeds.has(WEB_FENCE_LANGUAGE)).toBe(true)
      const render = mock.codeBlockRenderers.get(WEB_FENCE_LANGUAGE)!
      const element = document.body.appendChild(document.createElement('div'))
      const off = render('https://example.com/page\nheight: 500', element, { path: 'Notes/Web.md', meta: null })
      expect(element.querySelector<HTMLElement>('.web-fence')!.style.height).toBe('500px')
      expect(element.querySelector('.web-fence-url')).toHaveTextContent('https://example.com/page')
      expect(screen.getByRole('status')).toBeInTheDocument()
      await act(async () => intersect?.())
      await waitFor(() => expect(mock.api.backend.call).toHaveBeenCalledWith('filter.prepare', { partition: expect.any(String) }))
      const reload = screen.getByRole('button', { name: 'Reload page' })
      expect(reload.previousElementSibling).toBe(screen.getByRole('button', { name: 'Open in tab' }))
      await waitFor(() => expect(reload).not.toBeDisabled())
      fireEvent.click(screen.getByRole('button', { name: 'Open in tab' }))
      expect(mock.api.workspace.openMainTab).toHaveBeenCalledWith(expect.objectContaining({ title: 'https://example.com/page', newTab: true }))
      if (typeof off === 'function') off()
      expect(element.querySelector('.web-fence')).toBeNull()
    } finally {
      await dispose()
    }
    expect(mock.codeBlockRenderers.has(WEB_FENCE_LANGUAGE)).toBe(false)
  })

  it('says so instead of loading anything when the body has no web address', () => {
    const mock = createMockValleyApi()
    initRuntime(mock.api)
    mock.api.ui.renderReact = (element, node) => { const root = createRoot(element); act(() => root.render(node)); return () => act(() => root.unmount()) }
    const dispose = register(mock.api)
    const element = document.body.appendChild(document.createElement('div'))
    mock.codeBlockRenderers.get(WEB_FENCE_LANGUAGE)!('not a link', element, { path: null, meta: null })
    expect(screen.getByRole('status')).toHaveTextContent('Enter a web address')
    expect(screen.queryByRole('button', { name: 'Open in tab' })).toBeNull()
    void dispose()
  })
})

describe('an embedded Internet shortcut', () => {
  it('shows the same website bar as a fence instead of the address editor', async () => {
    const mock = createMockValleyApi({ files: { 'Links/Site.url': '[InternetShortcut]\r\nURL=https://example.com/embed\r\n' } })
    initRuntime(mock.api)
    const element = document.body.appendChild(document.createElement('div'))
    const root = createRoot(element)
    await act(async () => root.render(<UrlFileView surfaceId="file" relPath="Links/Site.url" embedded />))
    await waitFor(() => expect(element.querySelector('.web-fence-url')).toHaveTextContent('https://example.com/embed'))
    expect(element.querySelector('.web-fence')!.getAttribute('data-fill')).toBe('true')
    expect(screen.getByRole('button', { name: 'Open in tab' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reload page' })).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: 'Shortcut URL' })).toBeNull()
    act(() => root.unmount())
  })
})
