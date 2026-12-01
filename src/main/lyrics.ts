/**
 * Letras, con los mismos proveedores y orden que Android (LyricsHelper): LRCLIB, SimpMusic,
 * BetterLyrics (TTML), KuGou y, al final, la letra sin tiempos del catálogo. Se para en la
 * primera letra sincronizada; si sólo hay letras sin tiempos se queda con la primera.
 * Sólo se envían título, artista, álbum, duración y (a SimpMusic) el id del vídeo.
 */
import type { LyricLine, LyricsCandidate, LyricsResult } from '@shared/music'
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

type Query = { videoId: string | null; title: string; artist: string; album: string | null; duration: number | null }

async function fromLrclib(q: Query): Promise<LyricsResult | null> {
  const params: Record<string, string> = { track_name: q.title, artist_name: q.artist }
  if (q.album) params.album_name = q.album
  if (q.duration) params.duration = String(Math.round(q.duration))
  const exact = fromEntry((await lrclib('get', params)) as LrcLibEntry | null)
  if (exact) return exact
  // Sin coincidencia exacta: se busca y se elige la de duración más parecida.
  const list = ((await lrclib('search', { track_name: q.title, artist_name: q.artist })) ?? []) as LrcLibEntry[]
  const scored = list
    .filter((e) => e.syncedLyrics || e.plainLyrics)
    .sort((a, b) => {
      const da = q.duration && a.duration ? Math.abs(a.duration - q.duration) : 99
      const db = q.duration && b.duration ? Math.abs(b.duration - q.duration) : 99
      return Number(!b.syncedLyrics) - Number(!a.syncedLyrics) || da - db
    })
  const best = scored[0]
  if (best && (!q.duration || !best.duration || Math.abs(best.duration - q.duration) <= 8)) return fromEntry(best)
  return null
}

/** Quita las marcas por palabra («<00:01.23>») de una letra sin tiempos de línea. */
const stripWordStamps = (text: string) =>
  text.replace(/<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g, '').replace(/[ \t]+/g, ' ').trim()

function fromText(text: string | null | undefined, source: string): LyricsResult | null {
  const t = text?.trim()
  if (!t) return null
  const synced = parseLrc(t)
  if (synced.length >= 3) return { ok: true, synced, plain: null, source }
  const plain = stripWordStamps(t)
  return plain ? { ok: true, synced: null, plain, source } : null
}

interface SimpEntry {
  durationSeconds?: number | null
  syncedLyrics?: string | null
  plainLyric?: string | null
}

async function fromSimpMusic(q: Query): Promise<LyricsResult | null> {
  if (!q.videoId) return null
  const res = await fetch(`https://api-lyrics.simpmusic.org/v1/${encodeURIComponent(q.videoId)}`, {
    headers: { accept: 'application/json', 'user-agent': 'SimpMusicLyrics/1.0' },
    signal: AbortSignal.timeout(10_000),
  })
  if (!res.ok) return null
  const body = (await res.json()) as { type?: string; data?: SimpEntry[] }
  if (body.type !== 'success' || !body.data?.length) return null
  const d = q.duration
  const list = [...body.data]
  if (d) list.sort((a, b) => Math.abs((a.durationSeconds ?? 0) - d) - Math.abs((b.durationSeconds ?? 0) - d))
  const best = list[0]
  if (d && best.durationSeconds && Math.abs(best.durationSeconds - d) > 8) return null
  return fromText(best.syncedLyrics, 'SimpMusic') ?? fromText(best.plainLyric, 'SimpMusic')
}

/** «27.395», «1:02.3» o «00:01:02.345» → segundos. */
function ttmlTime(value: string | undefined): number | null {
  if (!value) return null
  const parts = value.trim().replace(/s$/, '').split(':').map(Number)
  if (parts.some((n) => !Number.isFinite(n))) return null
  return parts.reduce((acc, n) => acc * 60 + n, 0)
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
function decodeEntities(s: string): string {
  return s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e: string) => {
    if (e[0] !== '#') return ENTITIES[e] ?? m
    const hex = e[1] === 'x' || e[1] === 'X'
    const code = parseInt(e.slice(hex ? 2 : 1), hex ? 16 : 10)
    return Number.isFinite(code) ? String.fromCodePoint(code) : m
  })
}

/** Líneas de un TTML (el formato de BetterLyrics): un <p begin> por línea. */
export function parseTtml(ttml: string): LyricLine[] {
  const lines: LyricLine[] = []
  for (const m of ttml.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/g)) {
    const time = ttmlTime(/\bbegin="([^"]+)"/.exec(m[1])?.[1])
    if (time === null) continue
    // Los coros de fondo (x-bg) van entre paréntesis, como en Android.
    const body = m[2].replace(/<span[^>]*ttm:role="x-bg"[^>]*>([\s\S]*?<\/span>)\s*<\/span>/g, (_x, inner: string) =>
      ` (${inner.replace(/<[^>]+>/g, '')}) `,
    )
    const text = decodeEntities(body.replace(/<br\s*\/?>/g, ' ').replace(/<[^>]+>/g, ''))
      .replace(/\(\s+/g, '(')
      .replace(/\s+\)/g, ')')
      .replace(/\s+/g, ' ')
      .trim()
    lines.push({ time, text })
  }
  return lines.sort((a, b) => a.time - b.time)
}

async function fromBetterLyrics(q: Query): Promise<LyricsResult | null> {
  for (const path of ['getLyrics', 'kugou/getLyrics']) {
    const params = new URLSearchParams({ s: q.title, a: q.artist })
    if (q.album) params.set('al', q.album)
    if (q.duration) params.set('d', String(Math.round(q.duration)))
    try {
      const res = await fetch(`https://lyrics-api.boidu.dev/${path}?${params}`, { signal: AbortSignal.timeout(15_000) })
      if (!res.ok) continue
      const raw = (await res.text()).trim()
      const ttml = raw.startsWith('<') ? raw : ((JSON.parse(raw) as { ttml?: string }).ttml ?? '')
      const synced = ttml.trim().startsWith('<') ? parseTtml(ttml) : parseLrc(ttml)
      if (synced.length >= 3) return { ok: true, synced, plain: null, source: 'BetterLyrics' }
    } catch {
      // Se prueba el siguiente punto de la API.
    }
  }
  return null
}

/** Líneas de créditos de KuGou («[00:01.00]作词：…»). */
const KUGOU_CREDIT = /^.+\].+[:：].+$/

/** Quita los créditos del principio y del final, como hace Android. */
function cleanKugou(lrc: string): string {
  const lines = lrc
    .replace(/&apos;/g, "'")
    .split(/\r?\n/)
    .filter((l) => /^\[\d\d:\d\d\.\d{2,3}\].*/.test(l))
  let head = 0
  for (let i = Math.min(30, lines.length - 1); i >= 0; i--) {
    if (KUGOU_CREDIT.test(lines[i])) {
      head = i + 1
      break
    }
  }
  let tail = 0
  for (let i = Math.min(lines.length - 30, lines.length - 1); i >= 0; i--) {
    if (KUGOU_CREDIT.test(lines[lines.length - 1 - i])) {
      tail = i + 1
      break
    }
  }
  return lines.slice(head, tail ? -tail : undefined).join('\n')
}

async function kugouJson<T>(url: string): Promise<T | null> {
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) })
  if (!res.ok) return null
  // KuGou a veces antepone texto antes del JSON.
  const text = await res.text()
  const at = text.indexOf('{')
  return at < 0 ? null : (JSON.parse(text.slice(at)) as T)
}

interface KugouCandidate {
  id: number | string
  accesskey: string
}

async function fromKuGou(q: Query): Promise<LyricsResult | null> {
  const title = q.title.replace(/\(.*?\)|（.*?）|「.*?」|『.*?』|<.*?>|《.*?》|〈.*?〉|＜.*?＞/g, '').trim()
  const artist = q.artist.replace(/, | & /g, '、').replace(/\./g, '').replace(/\(.*?\)|（.*?）/g, '').trim()
  const keyword = encodeURIComponent(`${title} - ${artist}`)
  const dur = q.duration ? Math.round(q.duration) : null
  let candidate: KugouCandidate | undefined
  const songs = await kugouJson<{ data?: { info?: { duration: number; hash: string }[] } }>(
    `https://mobileservice.kugou.com/api/v3/search/song?version=9108&plat=0&pagesize=8&showtype=0&keyword=${keyword}`,
  ).catch(() => null)
  for (const song of songs?.data?.info ?? []) {
    if (dur && Math.abs(song.duration - dur) > 8) continue
    const byHash = await kugouJson<{ candidates?: KugouCandidate[] }>(
      `https://lyrics.kugou.com/search?ver=1&man=yes&client=pc&hash=${encodeURIComponent(song.hash)}`,
    ).catch(() => null)
    candidate = byHash?.candidates?.[0]
    if (candidate) break
  }
  if (!candidate) {
    const byWord = await kugouJson<{ candidates?: KugouCandidate[] }>(
      `https://lyrics.kugou.com/search?ver=1&man=yes&client=pc${dur ? `&duration=${dur * 1000}` : ''}&keyword=${keyword}`,
    )
    candidate = byWord?.candidates?.[0]
  }
  if (!candidate) return null
  const dl = await kugouJson<{ content?: string }>(
    `https://lyrics.kugou.com/download?fmt=lrc&charset=utf8&client=pc&ver=1&id=${encodeURIComponent(String(candidate.id))}&accesskey=${encodeURIComponent(candidate.accesskey)}`,
  )
  if (!dl?.content) return null
  const synced = parseLrc(cleanKugou(Buffer.from(dl.content, 'base64').toString('utf8')))
  return synced.length >= 3 ? { ok: true, synced, plain: null, source: 'KuGou' } : null
}

/** Mismo orden que `baseProviders` de Android con LRCLIB (su preferido por defecto) delante. */
const PROVIDERS: [string, (q: Query) => Promise<LyricsResult | null>][] = [
  ['LRCLIB', fromLrclib],
  ['SimpMusic', fromSimpMusic],
  ['BetterLyrics', fromBetterLyrics],
  ['KuGou', fromKuGou],
]

export function clearLyricsCache(key?: string): void {
  if (!key) {
    cache.clear()
    return
  }
  cache.delete(key)
}

export async function searchLyricsCandidates(q: {
  videoId?: string | null
  title: string
  artist: string
  album?: string | null
  duration?: number | null
}): Promise<LyricsCandidate[]> {
  const query: Query = {
    videoId: q.videoId ?? null,
    title: q.title.replace(/\s*[([](official|video|audio|lyric|letra)[^)\]]*[)\]]/gi, '').trim(),
    artist: q.artist.split(',')[0]?.trim() ?? '',
    album: q.album ?? null,
    duration: q.duration ?? null,
  }
  const out: LyricsCandidate[] = []
  const seen = new Set<string>()
  const push = (c: LyricsCandidate | null) => {
    if (!c) return
    const sig = `${c.provider}|${c.synced ? c.synced.length : 0}|${c.preview.slice(0, 80)}`
    if (seen.has(sig)) return
    seen.add(sig)
    out.push(c)
  }

  const tasks = [
    (async () => {
      const params: Record<string, string> = { track_name: query.title }
      if (query.artist) params.artist_name = query.artist
      const list = ((await lrclib('search', params)) ?? []) as LrcLibEntry[]
      for (const [idx, e] of list.slice(0, 6).entries()) {
        const parsed = fromEntry(e)
        if (!parsed || !parsed.ok) continue
        const preview = (parsed.synced ? parsed.synced.map((l) => l.text).join('\n') : parsed.plain ?? '').trim()
        if (!preview) continue
        push({
          id: `lrclib-${idx}`,
          provider: 'LRCLIB',
          title: e.trackName || query.title,
          artist: e.artistName || query.artist,
          duration: e.duration ?? null,
          synced: parsed.synced,
          plain: parsed.plain,
          preview,
        })
      }
    })().catch(() => undefined),
    ...PROVIDERS.filter(([name]) => name !== 'LRCLIB').map(async ([name, fn]) => {
      const r = await fn(query).catch(() => null)
      if (!r || !r.ok) return
      const preview = (r.synced ? r.synced.map((l) => l.text).join('\n') : r.plain ?? '').trim()
      if (!preview) return
      push({
        id: `${name}-0`,
        provider: name,
        title: query.title,
        artist: query.artist,
        duration: query.duration,
        synced: r.synced,
        plain: r.plain,
        preview,
      })
    }),
  ]

  await Promise.allSettled(tasks)
  return out.sort((a, b) => Number(Boolean(b.synced)) - Number(Boolean(a.synced)))
}

export async function getLyrics(q: {
  videoId: string | null
  title: string
  artists: string
  album: string | null
  duration: number | null
  force?: boolean
  provider?: string
}): Promise<LyricsResult> {
  const key = q.videoId ?? `${q.title}|${q.artists}`
  if (!q.force && !q.provider) {
    const hit = cache.get(key)
    if (hit) return hit
  }
  const query: Query = {
    videoId: q.videoId,
    title: q.title.replace(/\s*[([](official|video|audio|lyric|letra)[^)\]]*[)\]]/gi, '').trim(),
    artist: q.artists.split(',')[0]?.trim() ?? '',
    album: q.album,
    duration: q.duration,
  }
  const orderedProviders = q.provider
    ? [...PROVIDERS.filter(([n]) => n === q.provider), ...PROVIDERS.filter(([n]) => n !== q.provider)]
    : PROVIDERS
  let result: LyricsResult | null = null
  let plainOnly: LyricsResult | null = null
  for (const [name, provider] of orderedProviders) {
    try {
      const r = await provider(query)
      if (r?.ok && r.synced?.length) {
        result = r
        break
      }
      if (r?.ok && !plainOnly) plainOnly = r
    } catch (error) {
      console.error(`[lyrics:${name}]`, error instanceof Error ? error.message : error)
    }
  }
  result ??= plainOnly
  if (!result && q.videoId) {
    const plain = await catalogLyrics(q.videoId).catch(() => null)
    if (plain) result = { ok: true, synced: null, plain, source: 'Catálogo' }
  }
  if (!result) return { ok: false, message: 'Letras no encontradas' }
  cache.set(key, result)
  if (cache.size > 200) cache.delete(cache.keys().next().value as string)
  return result
}
