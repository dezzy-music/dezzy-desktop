/**
 * Letras. Como en Android (LrcLibLyricsProvider): primero LRCLIB, que da letra sincronizada,
 * y si no hay, la letra sin tiempos del catálogo. Sólo se envían título, artista, álbum y duración.
 */
import type { LyricLine, LyricsResult } from '@shared/music'
import { catalogLyrics } from './music'

const LRCLIB = 'https://lrclib.net/api'
const HEADERS = { 'user-agent': 'Dezzy-Desktop/0.1 (lrclib client)' }
const cache = new Map<string, LyricsResult>()

interface LrcLibEntry {
  trackName?: string
  artistName?: string
  duration?: number
  instrumental?: boolean
  plainLyrics?: string | null
  syncedLyrics?: string | null
}

/** «[01:02.34] texto» → líneas con tiempo; las líneas vacías se quedan como pausas. */
export function parseLrc(lrc: string): LyricLine[] {
  const lines: LyricLine[] = []
  for (const raw of lrc.split(/\r?\n/)) {
    const stamps = [...raw.matchAll(/\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g)]
    if (!stamps.length) continue
    // Las marcas por palabra del LRC mejorado («<00:01.23>») no se pintan.
    const text = raw.replace(/\[[^\]]*\]/g, '').replace(/<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g, '').replace(/\s+/g, ' ').trim()
    for (const m of stamps) {
      const time = Number(m[1]) * 60 + Number(m[2].replace(':', '.'))
      if (Number.isFinite(time)) lines.push({ time, text })
    }
  }
  return lines.sort((a, b) => a.time - b.time)
}

async function lrclib(path: string, params: Record<string, string>): Promise<unknown> {
  const url = `${LRCLIB}/${path}?${new URLSearchParams(params)}`
  const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(8000) })
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`LRCLIB respondió ${res.status}`)
  return res.json()
}

function fromEntry(entry: LrcLibEntry | null | undefined): LyricsResult | null {
  if (!entry) return null
  const synced = entry.syncedLyrics ? parseLrc(entry.syncedLyrics) : null
  const plain = entry.plainLyrics?.trim() || null
  if (synced?.length || plain) return { ok: true, synced: synced?.length ? synced : null, plain, source: 'LRCLIB' }
  return null
}

export async function getLyrics(q: {
  videoId: string | null
  title: string
  artists: string
  album: string | null
  duration: number | null
}): Promise<LyricsResult> {
  const key = q.videoId ?? `${q.title}|${q.artists}`
  const hit = cache.get(key)
  if (hit) return hit
  const artist = q.artists.split(',')[0]?.trim() ?? ''
  const title = q.title.replace(/\s*[([](official|video|audio|lyric|letra)[^)\]]*[)\]]/gi, '').trim()
  let result: LyricsResult | null = null
  try {
    const params: Record<string, string> = { track_name: title, artist_name: artist }
    if (q.album) params.album_name = q.album
    if (q.duration) params.duration = String(Math.round(q.duration))
    result = fromEntry((await lrclib('get', params)) as LrcLibEntry | null)
    if (!result) {
      // Sin coincidencia exacta: se busca y se elige la de duración más parecida.
      const list = ((await lrclib('search', { track_name: title, artist_name: artist })) ?? []) as LrcLibEntry[]
      const scored = list
        .filter((e) => e.syncedLyrics || e.plainLyrics)
        .sort((a, b) => {
          const da = q.duration && a.duration ? Math.abs(a.duration - q.duration) : 99
          const db = q.duration && b.duration ? Math.abs(b.duration - q.duration) : 99
          return Number(!b.syncedLyrics) - Number(!a.syncedLyrics) || da - db
        })
      const best = scored[0]
      if (best && (!q.duration || !best.duration || Math.abs(best.duration - q.duration) <= 8)) result = fromEntry(best)
    }
  } catch {
    // LRCLIB caído: se prueba con el catálogo.
  }
  if (!result && q.videoId) {
    const plain = await catalogLyrics(q.videoId).catch(() => null)
    if (plain) result = { ok: true, synced: null, plain, source: 'Catálogo' }
  }
  if (!result) return { ok: false, message: 'Letras no encontradas' }
  cache.set(key, result)
  if (cache.size > 200) cache.delete(cache.keys().next().value as string)
  return result
}
