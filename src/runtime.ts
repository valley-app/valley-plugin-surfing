import type { ValleyPluginApi } from '@valley/plugin-sdk'
import type { FunctionComponent, MemoExoticComponent } from 'react'

/**
 * Module-global handles to the host's React instance and plugin API, set once in
 * `register(api)` before any view renders (same pattern as music/sideNotes).
 * Components import these instead of bundling their own `react`; JSX compiles to
 * `React.createElement` (classic transform), resolving to this binding.
 */
export let React!: typeof import('react')
export let api!: ValleyPluginApi

export function initRuntime(a: ValleyPluginApi): void {
  api = a
  React = a.React
}

const memoCache = new WeakMap<object, { react: typeof import('react'); component: unknown }>()
/** `React.memo` for a module-level component; React is injected at runtime, so the wrapper is built on first use. */
export function memoized<P extends object>(component: FunctionComponent<P>): MemoExoticComponent<FunctionComponent<P>> {
  const cached = memoCache.get(component)
  if (cached?.react === React) return cached.component as MemoExoticComponent<FunctionComponent<P>>
  const value = React.memo(component as FunctionComponent<object>) as unknown as MemoExoticComponent<FunctionComponent<P>>
  memoCache.set(component, { react: React, component: value })
  return value
}
