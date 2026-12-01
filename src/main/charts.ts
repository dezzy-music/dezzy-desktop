/**
 * Rankings y Mapa musical, sacados igual que en Android y sin servidor propio:
 *
 * - Top por país (`musicmap/MusicMapCharts.kt`): YouTube Music ya no da canciones en
 *   `FEmusic_charts`, da las playlists oficiales de chart. El país se elige con
 *   `formData.selectedValues`. Se prefiere «Daily Top Music Videos», luego «Trending» y luego
 *   «Top 100 Music Videos». Caché de 6 h; el id de playlist de cada país, 7 días.
 * - Estadísticas de una canción (`SongChartStats.kt`): página de kworb de la canción en Spotify.
 * - Géneros del top (`MusicMapGenres.kt`): género del artista en la tienda de iTunes.
 */
import type { Track } from '@shared/music'
import {
  COUNTRY_CODES,
  GLOBAL,
  countryName,
  CHART_GENRES,
  type ChartEntry,
  type ChartGenre,
  type ChartResult,
  type CountryStats,
  type GenreShare,
  type SongStats,
  type SongStatsResult,
  type WeekPoint,
} from '@shared/sections'
import { Constants } from 'youtubei.js'
import { jsonFile } from './jsonFile'
import { getCollection, getCollectionMore, youtubeClient } from './music'
import { spotifySearchTrackId } from './providers/spotifyApi'

const BROWSE_URL = 'https://music.youtube.com/youtubei/v1/browse?prettyPrint=false'
const CHARTS_PARAMS = 'ggMGCgQIgAQ%3D'
const SONGS_PER_COUNTRY = 50
const LOCAL_TTL_MS = 6 * 60 * 60 * 1000
const PLAYLIST_ID_TTL_MS = 7 * 24 * 60 * 60 * 1000
const SNAPSHOT_MIN_AGE_MS = 20 * 60 * 60 * 1000
const STATS_TTL_MS = 12 * 60 * 60 * 1000
const GENRE_TTL_MS = 30 * 24 * 60 * 60 * 1000

interface ChartCache {
  playlists: Record<string, { id: string; at: number }>
  charts: Record<string, { title: string; tracks: Track[]; at: number }>
  /** Foto anterior de cada país para las flechas de subida y bajada. */
  snapshots: Record<string, { ranks: Record<string, number>; at: number }>
}

const cacheFile = jsonFile<ChartCache>('charts.json', () => ({ playlists: {}, charts: {}, snapshots: {} }))
const inFlight = new Map<string, Promise<ChartResult>>()

function validCode(code: string): boolean {
  return code === GLOBAL || COUNTRY_CODES.has(code)
}

async function chartPlaylistId(code: string): Promise<string | null> {
  const cache = cacheFile.read()
  const cached = cache.playlists[code]
  if (cached && Date.now() - cached.at < PLAYLIST_ID_TTL_MS) return cached.id

  const yt = await youtubeClient()
  const ctx = yt.session.context.client
  const body = {
    context: { client: { clientName: 'WEB_REMIX', clientVersion: Constants.CLIENTS.YTMUSIC.VERSION, hl: 'en', gl: code === GLOBAL ? 'US' : code } },
    browseId: 'FEmusic_charts',
    params: CHARTS_PARAMS,
    formData: { selectedValues: [code] },
  }
  const res = await fetch(BROWSE_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'https://music.youtube.com',
      Referer: 'https://music.youtube.com/',
      'User-Agent': ctx.userAgent ?? 'Mozilla/5.0',
    },
    body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error(`El top no responde (${res.status})`)
  const json = (await res.json()) as any

  const playlists: [string, string][] = []
  const sections: any[] =
    json?.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents ?? []
  for (const section of sections) {
    for (const entry of section?.musicCarouselShelfRenderer?.contents ?? []) {
      const item = entry?.musicTwoRowItemRenderer
      const browse = item?.navigationEndpoint?.browseEndpoint
      const pageType = browse?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType
      if (pageType !== 'MUSIC_PAGE_TYPE_PLAYLIST') continue
      const title = String(item?.title?.runs?.[0]?.text ?? '').toLowerCase()
      const id = String(browse?.browseId ?? '').replace(/^VL/, '')
      if (id) playlists.push([title, id])
    }
  }
  // Si no hay top de ese país YouTube devuelve el mundial: eso no vale para el país.
  const usable = code === GLOBAL ? playlists : playlists.filter(([t]) => !t.includes('global'))
  const prefer = [
    (t: string) => t.startsWith('daily top music videos'),
    (t: string) => t.startsWith('trending'),
    (t: string) => t.startsWith('top 100 music videos'),
  ]
  let chosen: string | null = null
  for (const match of prefer) {
    chosen = usable.find(([t]) => match(t))?.[1] ?? null
    if (chosen) break
  }
  chosen ??= usable.find(([t]) => !t.includes('live'))?.[1] ?? null
  if (chosen) {
    cacheFile.write({ ...cache, playlists: { ...cache.playlists, [code]: { id: chosen, at: Date.now() } } })
  }
  return chosen ?? cached?.id ?? null
}

function withMovement(code: string, title: string, tracks: Track[], at: number): ChartResult {
  const cache = cacheFile.read()
  const snap = cache.snapshots[code]
  const entries: ChartEntry[] = tracks.map((track, i) => ({
    track,
    rank: i + 1,
    previous: track.videoId && snap ? (snap.ranks[track.videoId] ?? null) : null,
  }))
  // La foto se renueva como mucho una vez al día, para que las flechas comparen con ayer.
  if (!snap || Date.now() - snap.at > SNAPSHOT_MIN_AGE_MS) {
    const ranks: Record<string, number> = {}
    tracks.forEach((t, i) => t.videoId && (ranks[t.videoId] = i + 1))
    const fresh = cacheFile.read()
    // La primera vez no hay con qué comparar: se guarda y la próxima foto ya da flechas.
    cacheFile.write({ ...fresh, snapshots: { ...fresh.snapshots, [code]: { ranks, at: Date.now() } } })
  }
  return { ok: true, code, title, entries, updatedAt: at }
}

async function fetchChart(code: string): Promise<ChartResult> {
  const playlistId = await chartPlaylistId(code)
  if (!playlistId) return { ok: false, message: 'Este país no tiene top ahora mismo' }
  const page = await getCollection('playlist', playlistId)
  if (!page.ok) return { ok: false, message: page.message }
  const rawTracks = [...page.tracks]
  let cursor = page.cursor ?? null
  for (let i = 0; i < 3 && rawTracks.length < SONGS_PER_COUNTRY && cursor; i++) {
    const more = await getCollectionMore(cursor)
    if (!more.ok) break
    rawTracks.push(...more.tracks)
    cursor = more.cursor
  }
  const seen = new Set<string>()
  const tracks = rawTracks
    .filter((t) => t.videoId && !seen.has(t.videoId) && seen.add(t.videoId))
    .slice(0, SONGS_PER_COUNTRY)
  const cache = cacheFile.read()
  const at = Date.now()
  cacheFile.write({ ...cache, charts: { ...cache.charts, [code]: { title: page.title, tracks, at } } })
  return withMovement(code, page.title, tracks, at)
}

export function countryChart(code: string, force = false): Promise<ChartResult> {
  if (!validCode(code)) return Promise.resolve({ ok: false, message: 'País no válido' })
  const cached = cacheFile.read().charts[code]
  if (!force && cached && Date.now() - cached.at < LOCAL_TTL_MS) {
    return Promise.resolve(withMovement(code, cached.title, cached.tracks, cached.at))
  }
  let pending = inFlight.get(code)
  if (!pending) {
    pending = fetchChart(code)
      .catch((error): ChartResult => {
        // Sin red: mejor el último top guardado que nada.
        if (cached) return withMovement(code, cached.title, cached.tracks, cached.at)
        return { ok: false, message: error instanceof Error ? error.message : String(error) }
      })
      .finally(() => inFlight.delete(code))
    inFlight.set(code, pending)
  }
  return pending
}

// ── Estadísticas de una canción (kworb) ────────────────────────────────────────

const statsFile = jsonFile<Record<string, { result: SongStatsResult; at: number }>>('song-stats.json', () => ({}))

function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Mn}+/gu, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function cleanTitle(title: string): string {
  return title
    .replace(/\s*[([][^)\]]*(feat|ft\.|with|remaster|version|versión|live|en vivo|official|video|audio)[^)\]]*[)\]]/gi, '')
    .replace(/\s+-\s+.*(remaster|version|live).*$/i, '')
    .trim()
}

const ROW = /<tr[^>]*>(.*?)<\/tr>/gs
const CELL = /<td[^>]*>(.*?)<\/td>/gs
const HEAD = /<th[^>]*>(.*?)<\/th>/gs
const POS = /class="p">(\d+)</
const STREAMS = /class="s">([\d,]+)</
const DATE = /^\d{4}\/\d{2}\/\d{2}$/

function num(s: string): number {
  return Number(s.replace(/\D/g, '')) || 0
}

function table(html: string, cls: string): { codes: string[]; rows: string[][] } | null {
  const start = html.indexOf(`<div class="${cls}">`)
  if (start < 0) return null
  const end = html.indexOf('</table>', start)
  if (end < 0) return null
  const section = html.slice(start, end)
  const codes = [...section.matchAll(HEAD)]
    .map((m) => m[1].replace(/<[^>]+>/g, '').trim())
    .slice(1)
    .map((c) => (c.toLowerCase() === 'global' ? GLOBAL : c.toUpperCase()))
  const rows = [...section.matchAll(ROW)]
    .map((r) => [...r[1].matchAll(CELL)].map((c) => c[1]))
    .filter((r) => r.length > 0)
  return { codes, rows }
}

export function parseKworb(html: string, trackId: string): SongStats {
  const label =
    /<title>(.*?)<\/title>/s
      .exec(html)?.[1]
      ?.replace(' - Spotify Chart History', '')
      .replace(/&amp;/g, '&')
      .replace(/&#39;/g, "'")
      .replace(/&quot;/g, '"')
      .trim() ?? null
  const countries: CountryStats[] = []
  const weekly = table(html, 'weekly')
  if (weekly) {
    const first = (r: string[]) => r[0]?.replace(/<[^>]+>/g, '').trim() ?? ''
    const totals = weekly.rows.find((r) => first(r) === 'Total')
    const peaks = weekly.rows.find((r) => first(r) === 'Peak')
    const weekRows = weekly.rows.filter((r) => DATE.test(first(r)))
    weekly.codes.forEach((code, i) => {
      const col = i + 1
      const weeks: WeekPoint[] = []
      for (const row of weekRows) {
        const cell = row[col]
        const pos = cell && POS.exec(cell)?.[1]
        if (!pos) continue
        weeks.push({ date: first(row), position: Number(pos), streams: num(STREAMS.exec(cell)?.[1] ?? '') })
      }
      weeks.sort((a, b) => a.date.localeCompare(b.date))
      const peakCell = peaks?.[col] ?? ''
      const peak = Number(POS.exec(peakCell)?.[1]) || (weeks.length ? Math.min(...weeks.map((w) => w.position)) : 0)
      if (!peak) return
      const total = num(totals?.[col] ?? '') || weeks.reduce((s, w) => s + w.streams, 0)
      countries.push({ code, totalStreams: total, peak, peakStreams: num(STREAMS.exec(peakCell)?.[1] ?? ''), weeks })
    })
  }
  let today: SongStats['today'] = null
  const daily = table(html, 'daily')
  if (daily) {
    const last = [...daily.rows].reverse().find((r) => DATE.test(r[0]?.trim() ?? ''))
    if (last) {
      const date = last[0].trim()
      const age = (Date.now() - new Date(date.replace(/\//g, '-')).getTime()) / 86_400_000
      if (age <= 3) {
        const positions = daily.codes
          .map((code, i): [string, number] | null => {
            const p = POS.exec(last[i + 1] ?? '')?.[1]
            return p ? [code, Number(p)] : null
          })
          .filter((x): x is [string, number] => x !== null)
          .sort((a, b) => a[1] - b[1])
        if (positions.length) today = { date, positions }
      }
    }
  }
  return { trackId, label, countries, today }
}

export async function songStats(title: string, artist: string): Promise<SongStatsResult> {
  const key = `${normalize(cleanTitle(title))}|${normalize(artist)}`
  const cached = statsFile.read()[key]
  if (cached && Date.now() - cached.at < STATS_TTL_MS) return cached.result
  let result: SongStatsResult
  try {
    const trackId = await spotifySearchTrackId(`${cleanTitle(title)} ${artist}`)
    if (trackId === undefined) return { kind: 'no-session' }
    if (trackId === null) {
      result = { kind: 'not-found' }
    } else {
      const res = await fetch(`https://kworb.net/spotify/track/${trackId}.html`)
      if (res.status === 404) result = { kind: 'never-charted' }
      else if (!res.ok) return { kind: 'network-error' }
      else {
        const stats = parseKworb(await res.text(), trackId)
        result = stats.countries.length ? { kind: 'ok', stats } : { kind: 'never-charted' }
      }
    }
  } catch {
    return { kind: 'network-error' }
  }
  statsFile.write({ ...statsFile.read(), [key]: { result, at: Date.now() } })
  return result
}

// ── Géneros (iTunes) ───────────────────────────────────────────────────────────

const genreFile = jsonFile<Record<string, { genre: string | null; at: number }>>('genres.json', () => ({}))

/** Junta los nombres de iTunes en grupos fáciles de leer (los mismos que Android). */
export function groupGenre(raw: string): string {
  const g = normalize(raw)
  const has = (...words: string[]) => words.some((w) => g.includes(w))
  if (has('mexican', 'regional', 'banda', 'norten', 'grupera')) return 'Regional mexicano'
  if (has('urbano', 'urban', 'reggaeton', 'trap latino')) return 'Urbano latino'
  if (has('pop latino', 'latin pop')) return 'Pop latino'
  if (has('k pop', 'kpop', 'korean')) return 'K-pop'
  if (has('j pop', 'jpop', 'anime', 'japanese')) return 'J-pop'
  if (has('hip hop', 'rap')) return 'Hip-hop y rap'
  if (has('r b', 'soul')) return 'R&B y soul'
  if (has('electr', 'dance', 'house', 'techno')) return 'Electrónica'
  if (has('rock', 'alternativ', 'metal', 'indie', 'punk')) return 'Rock y alternativa'
  if (has('afro', 'african', 'amapiano')) return 'Afrobeats'
  if (has('bollywood', 'indian', 'india', 'punjabi', 'tamil')) return 'Música india'
  if (has('sertanejo', 'brasil', 'brazil', 'mpb', 'pagode', 'forro')) return 'Música brasileña'
  if (has('cumbia')) return 'Cumbia'
  if (has('salsa', 'tropical', 'bachata', 'merengue')) return 'Tropical'
  if (has('latin', 'latina', 'latino')) return 'Latina'
  if (has('country')) return 'Country'
  if (has('christian', 'cristian', 'gospel', 'worship')) return 'Cristiana'
  if (has('arab', 'khaleeji')) return 'Árabe'
  if (has('turk')) return 'Pop turco'
  if (has('pop')) return 'Pop'
  const t = raw.trim()
  return t.charAt(0).toUpperCase() + t.slice(1)
}

async function lookupGenre(artist: string): Promise<string | null> {
  const wanted = normalize(artist)
  // La tienda de México da los nombres en español; si no lo encuentra, la de EE. UU.
  for (const store of ['mx', 'us']) {
    const url = new URL('https://itunes.apple.com/search')
    url.searchParams.set('entity', 'musicArtist')
    url.searchParams.set('limit', '3')
    url.searchParams.set('country', store)
    url.searchParams.set('term', artist)
    const res = await fetch(url)
    if (res.status === 403 || res.status === 429) throw new Error('throttled')
    if (!res.ok) return null
    const json = (await res.json()) as { results?: { artistName?: string; primaryGenreName?: string }[] }
    for (const r of json.results ?? []) {
      const name = normalize(r.artistName ?? '')
      if (!name || !(name === wanted || name.includes(wanted) || wanted.includes(name))) continue
      if (r.primaryGenreName) return groupGenre(r.primaryGenreName)
    }
  }
  return null
}

/** Reparto de géneros de un top, por artista principal de cada canción. */
export async function chartGenres(tracks: Track[]): Promise<GenreShare[]> {
  const artists = tracks.map((t) => t.artists.split(/,|&| y | x | feat\.| ft\./)[0]?.trim()).filter(Boolean) as string[]
  const counts = new Map<string, number>()
  let known = 0
  const cache = { ...genreFile.read() }
  let throttled = false
  for (const artist of artists.slice(0, 30)) {
    const key = normalize(artist)
    let entry = cache[key]
    if ((!entry || Date.now() - entry.at > GENRE_TTL_MS) && !throttled) {
      try {
        entry = { genre: await lookupGenre(artist), at: Date.now() }
        cache[key] = entry
      } catch {
        throttled = true
      }
    }
    if (entry?.genre) {
      known++
      counts.set(entry.genre, (counts.get(entry.genre) ?? 0) + 1)
    }
  }
  genreFile.write(cache)
  if (!known) return []
  return [...counts.entries()]
    .map(([genre, n]) => ({ genre, share: n / known }))
    .sort((a, b) => b.share - a.share)
    .slice(0, 6)
}

// ── Top por género (tienda de iTunes) ──────────────────────────────────────────

const GENRE_IDS: Record<Exclude<ChartGenre, 'all'>, number> = {
  pop: 14,
  latino: 12,
  regional: 1123,
  rock: 21,
  hiphop: 18,
  electronica: 7,
  kpop: 51,
  alternativa: 20,
}
/** El top mundial de un género sale de sumar los tops de estos mercados (puntos por puesto). */
const WORLD_MARKETS = ['US', 'GB', 'MX', 'BR', 'ES', 'DE', 'FR', 'JP', 'KR', 'AR', 'CO', 'CA']
const genreCache = new Map<string, { title: string; tracks: Track[]; at: number }>()
const genreInFlight = new Map<string, Promise<ChartResult>>()

interface ItunesEntry {
  'im:name'?: { label?: string }
  'im:artist'?: { label?: string }
  'im:collection'?: { 'im:name'?: { label?: string } }
  'im:image'?: { label?: string }[]
}

async function itunesGenre(cc: string, id: number): Promise<Track[]> {
  const res = await fetch(`https://itunes.apple.com/${cc.toLowerCase()}/rss/topsongs/limit=${SONGS_PER_COUNTRY}/genre=${id}/json`)
  if (!res.ok) throw new Error(`Error ${res.status}`)
  const data = (await res.json()) as { feed?: { entry?: ItunesEntry | ItunesEntry[] } }
  const raw = data.feed?.entry
  const list = Array.isArray(raw) ? raw : raw ? [raw] : []
  return list
    .map((e): Track => {
      const img = e['im:image']?.at(-1)?.label ?? null
      return {
        videoId: null,
        title: e['im:name']?.label?.trim() ?? '',
        artists: e['im:artist']?.label?.trim() ?? '',
        album: e['im:collection']?.['im:name']?.label ?? null,
        thumbnail: img ? img.replace(/\/\d+x\d+bb\./, '/600x600bb.') : null,
        duration: null,
      }
    })
    .filter((t) => t.title && t.artists)
}

async function worldGenre(id: number): Promise<Track[]> {
  const lists = await Promise.allSettled(WORLD_MARKETS.map((cc) => itunesGenre(cc, id)))
  const score = new Map<string, { track: Track; points: number }>()
  for (const r of lists) {
    if (r.status !== 'fulfilled') continue
    r.value.forEach((track, i) => {
      const key = `${normalize(cleanTitle(track.title))}|${normalize(track.artists.split(/,|&/)[0] ?? '')}`
      const e = score.get(key) ?? { track, points: 0 }
      e.points += SONGS_PER_COUNTRY + 1 - i
      score.set(key, e)
    })
  }
  if (!score.size && lists.every((r) => r.status === 'rejected')) throw new Error('Sin conexión')
  return [...score.values()].sort((a, b) => b.points - a.points).slice(0, SONGS_PER_COUNTRY).map((e) => e.track)
}

function genreResult(code: string, title: string, tracks: Track[], at: number): ChartResult {
  // Sin foto anterior: no se marcan como «Nuevo».
  return { ok: true, code, title, entries: tracks.map((track, i) => ({ track, rank: i + 1, previous: i + 1 })), updatedAt: at }
}

export function genreChart(code: string, genre: ChartGenre, force = false): Promise<ChartResult> {
  if (genre === 'all') return countryChart(code, force)
  if (!validCode(code)) return Promise.resolve({ ok: false, message: 'País no válido' })
  const key = `${code}|${genre}`
  const cached = genreCache.get(key)
  if (!force && cached && Date.now() - cached.at < LOCAL_TTL_MS) return Promise.resolve(genreResult(code, cached.title, cached.tracks, cached.at))
  let pending = genreInFlight.get(key)
  if (!pending) {
    const label = CHART_GENRES.find(([g]) => g === genre)?.[1] ?? genre
    const title = `Top ${label} · ${countryName(code)}`
    const id = GENRE_IDS[genre]
    pending = (code === GLOBAL ? worldGenre(id) : itunesGenre(code, id))
      .then((tracks): ChartResult => {
        if (!tracks.length) return { ok: false, message: 'Este país no tiene top de ese género ahora mismo' }
        const at = Date.now()
        genreCache.set(key, { title, tracks, at })
        return genreResult(code, title, tracks, at)
      })
      .catch((error): ChartResult => {
        if (cached) return genreResult(code, cached.title, cached.tracks, cached.at)
        return { ok: false, message: error instanceof Error ? error.message : String(error) }
      })
      .finally(() => genreInFlight.delete(key))
    genreInFlight.set(key, pending)
  }
  return pending
}
