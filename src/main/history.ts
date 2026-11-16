/**
 * Historial de reproducción de este ordenador. Da «Mi top 50» de la Biblioteca, igual que en
 * Android (que lo saca de su base de datos de eventos). Sólo vive en este equipo.
 */
import type { Track } from '@shared/music'
import type { PlayCount } from '@shared/sections'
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
}

export function clearHistory(): void {
  file.write({})
}
