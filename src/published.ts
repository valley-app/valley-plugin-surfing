import type { ValleyPluginApi } from '@valley/plugin-sdk'

/** Sends a mounted view's values to Valley (`ui.published`), each only when it changed. */
export function publisher(owner: ValleyPluginApi, surfaceId: string): (key: string, value: unknown) => void {
  const sent = new Map<string, string>()
  return (key, value) => {
    const text = JSON.stringify(value)
    if (sent.get(key) === text) return
    sent.set(key, text)
    const failed = (): void => { if (sent.get(key) === text) sent.delete(key) }
    void owner.published.set(key, value, surfaceId).then((result) => { if (!result.ok) failed() }, failed)
  }
}
