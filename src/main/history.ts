/**
 * Historial de reproducción de este ordenador. Da «Mi top 50» de la Biblioteca, igual que en
 * Android (que lo saca de su base de datos de eventos). Sólo vive en este equipo.
 */
import type { Track } from '@shared/music'
import type { DayListen, PlayCount, StatsPeriod, StatsResult } from '@shared/sections'
import { jsonFile } from './jsonFile'

const MAX_TRACKS = 2000

const file = jsonFile<Record<string, PlayCount>>('history.json', () => ({}))

function clean(track: Track): Track {
  return {
    videoId: track.videoId,
    title: String(track.title).slice(0, 300),
    artists: String(track.artists ?? '').slice(0, 300),
    album: track.album ? String(track.album).slice(0, 300) : null,
    thumbnail: typeof track.thumbnail === 'string' && track.thumbnail.startsWith('https://') ? track.thumbnail : null,
    duration: typeof track.duration === 'number' ? track.duration : null,
    spotifyId: track.spotifyId ?? null,
  }
}

export function recordPlay(track: Track): void {
  if (!track.videoId) return
  const all = { ...file.read() }
  const prev = all[track.videoId]
  all[track.videoId] = { track: clean(track), plays: (prev?.plays ?? 0) + 1, lastPlayed: Date.now() }
  const keys = Object.keys(all)
  if (keys.length > MAX_TRACKS) {
    keys
      .sort((a, b) => all[a].lastPlayed - all[b].lastPlayed)
      .slice(0, keys.length - MAX_TRACKS)
      .forEach((k) => delete all[k])
  }
  file.write(all)
}

/** Las más escuchadas; empate: la última escuchada primero. */
export function topTracks(limit = 50): PlayCount[] {
  return Object.values(file.read())
    .sort((a, b) => b.plays - a.plays || b.lastPlayed - a.lastPlayed)
    .slice(0, limit)
}

export function recentTracks(limit = 50): PlayCount[] {
  return Object.values(file.read())
    .sort((a, b) => b.lastPlayed - a.lastPlayed)
    .slice(0, limit)
}

/** Días que se guarda el historial; 0 = sin límite. Lo fija Ajustes › Reproductor y audio. */
export function setHistoryDuration(days: number): void {
  if (!days) return
  const cutoff = Date.now() - days * 86_400_000
  const all = file.read()
  const kept = Object.fromEntries(Object.entries(all).filter(([, v]) => v.lastPlayed >= cutoff))
  if (Object.keys(kept).length !== Object.keys(all).length) file.write(kept)
  pruneListens(cutoff)
}

export function clearHistory(): void {
  file.write({})
  listens.write({ tracks: {}, events: [] })
}

// ── Escuchas con tiempo real (Estadísticas y Máquina del tiempo) ──────────────

/** [videoId, inicio en ms, segundos escuchados] */
type ListenEvent = [string, number, number]

interface Listens {
  tracks: Record<string, Track>
  events: ListenEvent[]
}

const MAX_EVENTS = 60_000
const HEAT_DAYS = 371
const listens = jsonFile<Listens>('listens.json', () => ({ tracks: {}, events: [] }))

/** Día local como número entero (días desde 1970 en la zona horaria del equipo). */
function dayOf(ms: number): number {
  return Math.floor((ms - new Date(ms).getTimezoneOffset() * 60_000) / 86_400_000)
}

export function splitArtists(artists: string): string[] {
  return artists
    .split(/,|&| y | feat\.? | ft\.? | x /i)
    .map((a) => a.trim())
    .filter(Boolean)
}

/** Suma un rato escuchado de verdad (no cuenta saltos de menos de 5 s). */
export function recordListen(track: Track, seconds: number): void {
  if (!track.videoId || !Number.isFinite(seconds) || seconds < 5) return
  const secs = Math.min(Math.round(seconds), 3600)
  const data = listens.read()
  const events = data.events.length >= MAX_EVENTS ? data.events.slice(-MAX_EVENTS + 1) : data.events.slice()
  events.push([track.videoId, Date.now() - secs * 1000, secs])
  const tracks = { ...data.tracks, [track.videoId]: clean(track) }
  if (events.length !== data.events.length + 1) {
    const used = new Set(events.map((e) => e[0]))
    for (const id of Object.keys(tracks)) if (!used.has(id)) delete tracks[id]
  }
  listens.write({ tracks, events })
}

const PERIOD_DAYS: Record<StatsPeriod, number> = { week: 7, month: 30, year: 365, all: 0 }

export function stats(period: StatsPeriod): StatsResult {
  const { tracks, events } = listens.read()
  const today = dayOf(Date.now())
  const n = PERIOD_DAYS[period] ?? 7
  const from = n ? today - n + 1 : -Infinity
  const prevFrom = n ? today - 2 * n + 1 : 0

  let seconds = 0
  let prevSeconds = 0
  let plays = 0
  const weekdays = [0, 0, 0, 0, 0, 0, 0]
  const heat = new Array<number>(HEAT_DAYS).fill(0)
  const byTrack = new Map<string, { plays: number; seconds: number }>()
  const byArtist = new Map<string, { name: string; seconds: number; plays: number; thumbnail: string | null }>()
  const days = new Set<number>()

  for (const [id, start, secs] of events) {
    const day = dayOf(start)
    days.add(day)
    const h = HEAT_DAYS - 1 - (today - day)
    if (h >= 0 && h < HEAT_DAYS) heat[h] += secs
    if (n && day >= prevFrom && day < from) prevSeconds += secs
    if (day < from) continue
    seconds += secs
    plays++
    weekdays[(new Date(start).getDay() + 6) % 7] += secs
    const t = byTrack.get(id) ?? { plays: 0, seconds: 0 }
    t.plays++
    t.seconds += secs
    byTrack.set(id, t)
    const track = tracks[id]
    for (const name of splitArtists(track?.artists ?? '')) {
      const key = name.toLowerCase()
      const a = byArtist.get(key) ?? { name, seconds: 0, plays: 0, thumbnail: track?.thumbnail ?? null }
      a.seconds += secs
      a.plays++
      byArtist.set(key, a)
    }
  }

  let streak = 0
  let d = days.has(today) ? today : today - 1
  while (days.has(d)) {
    streak++
    d--
  }

  return {
    period,
    seconds,
    prevSeconds: n ? prevSeconds : null,
    plays,
    weekdays,
    topArtists: [...byArtist.values()].sort((a, b) => b.seconds - a.seconds).slice(0, 5),
    topTracks: [...byTrack.entries()]
      .filter(([id]) => tracks[id])
      .sort((a, b) => b[1].seconds - a[1].seconds)
      .slice(0, 5)
      .map(([id, v]) => ({ track: tracks[id], ...v })),
    heat,
    streak,
    since: events.length ? events[0][1] : null,
  }
}

/** Lo que sonó hace `daysAgo` días (0 = hoy), lo último primero. */
export function listensOfDay(daysAgo: number): DayListen[] {
  const { tracks, events } = listens.read()
  const day = dayOf(Date.now()) - Math.max(0, Math.floor(daysAgo))
  return events
    .filter(([id, start]) => tracks[id] && dayOf(start) === day)
    .map(([id, at, seconds]) => ({ track: tracks[id], at, seconds }))
    .reverse()
}

/** Lo que más escuchaste en un año (para la Máquina del tiempo). */
export function topOfYear(year: number, limit = 15): Track[] {
  const { tracks, events } = listens.read()
  const total = new Map<string, number>()
  for (const [id, start, secs] of events) {
    if (new Date(start).getFullYear() === year && tracks[id]) total.set(id, (total.get(id) ?? 0) + secs)
  }
  return [...total.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([id]) => tracks[id])
}

function pruneListens(cutoff: number): void {
  const data = listens.read()
  const events = data.events.filter((e) => e[1] >= cutoff)
  if (events.length === data.events.length) return
  const used = new Set(events.map((e) => e[0]))
  listens.write({ tracks: Object.fromEntries(Object.entries(data.tracks).filter(([id]) => used.has(id))), events })
}
