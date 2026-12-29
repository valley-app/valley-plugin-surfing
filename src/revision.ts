/** Valley ties an approval to at most 8,192 bytes of revision: a longer one is answered as a mark of itself. */
const LONGEST = 2048

function mark(text: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index)
    a = Math.imul(a ^ code, 2654435761)
    b = Math.imul(b ^ code, 1597334677)
  }
  a = Math.imul(a ^ a >>> 16, 2246822507) ^ Math.imul(b ^ b >>> 13, 3266489909)
  b = Math.imul(b ^ b >>> 16, 2246822507) ^ Math.imul(a ^ a >>> 13, 3266489909)
  return `${text.length.toString(36)}-${(b >>> 0).toString(36)}${(a >>> 0).toString(36)}`
}

export function shortRevision(value: unknown): unknown {
  const text = JSON.stringify(value) ?? 'null'
  return text.length > LONGEST ? { mark: mark(text) } : value ?? null
}
