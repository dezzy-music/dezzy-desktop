/**
 * Traducción de letras con el endpoint público `gtx` de Google Translate (sin clave; el idioma
 * de origen se detecta solo). Igual que SimpleTranslator.kt en Android. Sólo viaja la letra.
 */
import { net } from 'electron'

const MAX_CHARS = 4500
const cache = new Map<string, string[]>()

async function translateChunk(text: string, lang: string): Promise<string> {
  const url = new URL('https://translate.googleapis.com/translate_a/single')
  url.searchParams.set('client', 'gtx')
  url.searchParams.set('sl', 'auto')
  url.searchParams.set('tl', lang)
  url.searchParams.set('dt', 't')
  const res = await net.fetch(url.toString(), {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded;charset=UTF-8' },
    body: `q=${encodeURIComponent(text)}`,
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const data = (await res.json()) as [Array<[string | null, ...unknown[]]>]
  return (data?.[0] ?? []).map((part) => part?.[0] ?? '').join('')
}

/** Traduce línea a línea; devuelve tantas líneas como entran (las vacías se quedan vacías). */
export async function translateLines(lines: string[], lang: string): Promise<string[]> {
  const key = `${lang}\u0000${lines.join('\n')}`
  const hit = cache.get(key)
  if (hit) return hit
  // Se agrupan en trozos por debajo del límite, separados por saltos de línea.
  const out: string[] = new Array(lines.length).fill('')
  let chunk: number[] = []
  let size = 0
  const flush = async () => {
    const idx = chunk.filter((i) => lines[i].trim())
    chunk = []
    size = 0
    if (!idx.length) return
    const translated = (await translateChunk(idx.map((i) => lines[i].replace(/\n/g, ' ')).join('\n'), lang)).split('\n')
    idx.forEach((i, k) => (out[i] = (translated[k] ?? '').trim()))
  }
  for (let i = 0; i < lines.length; i++) {
    if (size + lines[i].length + 1 > MAX_CHARS) await flush()
    chunk.push(i)
    size += lines[i].length + 1
  }
  await flush()
  if (cache.size > 50) cache.delete(cache.keys().next().value as string)
  cache.set(key, out)
  return out
}
