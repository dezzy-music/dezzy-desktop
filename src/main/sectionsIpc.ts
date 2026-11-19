/**
 * IPC de las secciones (historial, rankings, mapa, descargas, social y «Escuchar juntos»).
 * Todo lo que llega de la interfaz se valida aquí antes de tocar nada.
 */
import { ipcMain, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron'
import { VIDEO_ID_RE, type Track } from '@shared/music'
import { ROOM_THEMES, isChartGenre, type PlaylistPrivacy, type RoomTheme, type StatsPeriod } from '@shared/sections'
import { listensOfDay, recordListen, recordPlay, recentTracks, stats, topTracks } from './history'
import { addToPlaylist, createPlaylist, myPlaylists, timeMachine } from './music'
import { chartGenres, countryChart, genreChart, songStats } from './charts'
import { mapListeners } from './p2pmap'
import * as downloads from './downloads'
import * as social from './social'
import * as together from './together'

const HEX64 = /^[0-9a-f]{64}$/

/** Canción que llega de la interfaz: se copia campo a campo con límites. */
export function cleanTrack(raw: unknown): Track | null {
  const t = raw as Partial<Track> | null | undefined
  if (!t || typeof t.title !== 'string') return null
  return {
    videoId: typeof t.videoId === 'string' && VIDEO_ID_RE.test(t.videoId) ? t.videoId : null,
    title: t.title.slice(0, 300),
    artists: typeof t.artists === 'string' ? t.artists.slice(0, 300) : '',
    album: typeof t.album === 'string' ? t.album.slice(0, 300) : null,
    thumbnail: typeof t.thumbnail === 'string' && t.thumbnail.startsWith('https://') ? t.thumbnail.slice(0, 2000) : null,
    duration: typeof t.duration === 'number' && Number.isFinite(t.duration) ? t.duration : null,
    spotifyId: typeof t.spotifyId === 'string' ? t.spotifyId.slice(0, 40) : null,
  }
}

function cleanTracks(raw: unknown, max: number): Track[] {
  return (Array.isArray(raw) ? raw.slice(0, max) : []).map(cleanTrack).filter((t): t is Track => t !== null)
}

const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : '')
const limit = (v: unknown): number => (typeof v === 'number' && v > 0 ? Math.min(v, 200) : 50)
const hex = (v: unknown): string => (HEX64.test(text(v, 64)) ? text(v, 64) : '')

export function registerSectionsIpc(allowed: (event: IpcMainInvokeEvent | IpcMainEvent) => boolean): void {
  const handle = (channel: string, fn: (...args: unknown[]) => unknown, fallback: unknown = null): void => {
    ipcMain.handle(channel, (event, ...args) => (allowed(event) ? fn(...args) : fallback))
  }
  const listen = (channel: string, fn: (...args: unknown[]) => void): void => {
    ipcMain.on(channel, (event, ...args) => {
      if (allowed(event)) fn(...args)
    })
  }

  // Historial
  listen('history:record', (track) => {
    const t = cleanTrack(track)
    if (t?.videoId) recordPlay(t)
  })
  handle('history:top', (n) => topTracks(limit(n)), [])
  handle('history:recent', (n) => recentTracks(limit(n)), [])
  listen('history:listen', (track, seconds) => {
    const t = cleanTrack(track)
    if (t?.videoId && typeof seconds === 'number') recordListen(t, seconds)
  })
  handle('history:stats', (period) =>
    stats((['week', 'month', 'year', 'all'] as const).includes(period as StatsPeriod) ? (period as StatsPeriod) : 'week'),
  )
  handle('history:day', (n) => listensOfDay(typeof n === 'number' && n >= 0 ? Math.min(n, 400) : 0), [])
  handle('history:timeMachine', (year) => {
    const y = typeof year === 'number' ? Math.round(year) : new Date().getFullYear()
    return timeMachine(Math.min(new Date().getFullYear(), Math.max(1950, y)))
  })

  // Playlists de la cuenta vinculada
  const ids = (raw: unknown): string[] =>
    (Array.isArray(raw) ? raw.slice(0, 500) : []).filter((v): v is string => typeof v === 'string' && VIDEO_ID_RE.test(v))
  const privacy = (v: unknown): PlaylistPrivacy => (v === 'PUBLIC' || v === 'UNLISTED' ? v : 'PRIVATE')
  handle('playlists:create', (title, list, priv, desc) =>
    text(title, 150).trim()
      ? createPlaylist(text(title, 150).trim(), ids(list), privacy(priv), text(desc, 5000))
      : { ok: false, reason: 'error', message: 'Falta el nombre' },
  )
  handle('playlists:add', (id, list) => addToPlaylist(text(id, 80), ids(list)))
  handle('playlists:mine', () => myPlaylists().catch(() => []), [])

  // Rankings y mapa
  handle('charts:country', (code, force) => countryChart(/^[A-Z]{2}$/.test(text(code, 2)) ? text(code, 2) : 'ZZ', force === true))
  handle('charts:genre', (code, genre, force) =>
    genreChart(/^[A-Z]{2}$/.test(text(code, 2)) ? text(code, 2) : 'ZZ', isChartGenre(genre) ? genre : 'pop', force === true),
  )
  handle('charts:songStats', (title, artist) => songStats(text(title, 200), text(artist, 200)), { kind: 'network-error' })
  handle('charts:genres', (tracks) => chartGenres(cleanTracks(tracks, 60)).catch(() => []), [])
  handle('charts:mapListeners', () => mapListeners().catch(() => []), [])

  // Descargas
  handle('downloads:get', () => downloads.downloadsState())
  handle('downloads:add', (tracks) => downloads.enqueue(cleanTracks(tracks, 500)))
  handle('downloads:remove', (id) => downloads.remove(text(id, 11)))
  handle('downloads:clearFinished', () => downloads.clearFinished())
  handle('downloads:openFolder', () => downloads.openFolder())
  handle('downloads:setPaused', (paused) => downloads.setPaused(paused === true))
  handle('downloads:retryFailed', () => downloads.retryFailed())
  handle('downloads:setPrefs', (prefs) => {
    const p = (prefs ?? {}) as Record<string, unknown>
    return downloads.setPrefs({
      ...(typeof p.concurrency === 'number' ? { concurrency: p.concurrency } : {}),
      ...(typeof p.limitGB === 'number' ? { limitGB: p.limitGB } : {}),
    })
  })
  handle('downloads:chooseFolder', () => downloads.chooseFolder())

  // Social
  handle('social:get', () => social.socialState())
  handle('social:feed', (mode, until, author) =>
    social.feed(mode === 'following' ? 'following' : 'discover', typeof until === 'number' ? until : undefined, hex(author) || undefined),
  )
  handle('social:listening', () => social.listening().catch(() => []), [])
  handle('social:post', (body, track) => social.createPost(text(body, 2000), cleanTrack(track)).catch(() => false), false)
  handle('social:like', (id, author, liked) => social.toggleLike(hex(id), hex(author), liked === true).catch(() => liked === true), false)
  handle('social:comments', (id) => social.comments(hex(id)).catch(() => []), [])
  handle('social:comment', (id, author, body) => social.addComment(hex(id), hex(author), text(body, 2000)).catch(() => null))
  handle('social:follow', (pk, follow) => social.setFollowing(hex(pk), follow === true).catch(() => social.socialState()))
  handle('social:stats', (pk) => social.profileStats(hex(pk)).catch(() => ({ following: 0, followers: 0 })))
  handle('social:upload', (bytes, mime) => {
    const type = text(mime, 40)
    if (!(bytes instanceof Uint8Array) || bytes.length > 30 * 1024 * 1024) return null
    if (!['image/jpeg', 'image/webp', 'video/webm', 'video/mp4'].includes(type)) return null
    return social.uploadMedia(bytes, type).catch(() => null)
  })
  handle('social:banner', async (banner, video) => {
    const b = text(banner, 600)
    const v = text(video, 600)
    const okBanner = b.startsWith('https://') || /^preset:[a-z0-9_-]{1,24}$/.test(b) ? b : null
    try {
      return { ok: true, state: await social.setBanner(okBanner, v.startsWith('https://') ? v : null) }
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error) }
    }
  })
  handle('social:messages', (peer) => social.chatMessages(hex(peer)), [])
  handle('social:send', (peer, body, track) => social.sendMessage(hex(peer), text(body, 5000), cleanTrack(track)).catch(() => false), false)
  listen('social:markRead', (peer) => social.markRead(hex(peer)))

  // Escuchar juntos
  handle('together:get', () => together.togetherState())
  handle('together:create', (name, isPublic, theme) =>
    together.createRoom(text(name, 40), isPublic === true, (ROOM_THEMES as readonly unknown[]).includes(theme) ? (theme as RoomTheme) : 'MIXED'),
  )
  handle('together:rooms', () => together.publicRooms())
  handle('together:join', (code, name) => together.joinRoom(text(code, 20), text(name, 40)))
  handle('together:leave', () => together.leave())
  listen('together:approve', (id, ok) => together.approve(text(id, 80), ok === true))
  listen('together:kick', (id) => together.kick(text(id, 80)))
  listen('together:transferHost', (id) => together.transferHost(text(id, 80)))
  listen('together:chat', (body) => together.chat(text(body, 1000)))
  listen('together:settings', (settings) => {
    const s = (settings ?? {}) as Record<string, unknown>
    const pick = (k: string): Record<string, boolean> => (typeof s[k] === 'boolean' ? { [k]: s[k] as boolean } : {})
    together.updateSettings({
      ...pick('allowGuestsToControlPlayback'),
      ...pick('allowGuestsToAddTracks'),
      ...pick('requireHostApprovalToJoin'),
      ...pick('isPublic'),
      ...pick('djModeEnabled'),
      ...(typeof s.autoQueueVotes === 'number' && Number.isFinite(s.autoQueueVotes)
        ? { autoQueueVotes: Math.max(0, Math.min(20, Math.round(s.autoQueueVotes))) }
        : {}),
    })
  })
  listen('together:playback', (action, data) => {
    const d = (data ?? {}) as Record<string, unknown>
    together.playback(text(action, 40), {
      track: d.track ? cleanTrack(d.track) : null,
      position: typeof d.position === 'number' && Number.isFinite(d.position) ? d.position : 0,
      trackId: text(d.trackId, 64) || undefined,
      insertNext: d.insertNext === true,
      queue: cleanTracks(d.queue, 200),
    })
  })
  listen('together:bufferReady', (id) => together.bufferReady(text(id, 64)))
  listen('together:requestSync', () => together.requestSync())
  listen('together:report', (r) => {
    const d = (r ?? {}) as { trackId?: unknown; position?: unknown; playing?: unknown; buffering?: unknown }
    together.listenerReport({
      trackId: text(d.trackId, 64),
      position: typeof d.position === 'number' && Number.isFinite(d.position) ? d.position : 0,
      playing: d.playing === true,
      buffering: d.buffering === true,
    })
  })
  handle('together:qr', (code) => together.roomQr(text(code, 12)))
  listen('together:vote', (id, vote) => together.voteSuggestion(text(id, 80), vote === true))
  listen('together:decide', (id, ok) => together.decideSuggestion(text(id, 80), ok === true))
}
