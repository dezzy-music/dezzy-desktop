/**
 * IPC de las secciones (historial, rankings, mapa, descargas, social y «Escuchar juntos»).
 * Todo lo que llega de la interfaz se valida aquí antes de tocar nada.
 */
import { ipcMain, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron'
import { VIDEO_ID_RE, type Track } from '@shared/music'
import { recordPlay, recentTracks, topTracks } from './history'
import { chartGenres, countryChart, songStats } from './charts'
import { mapListeners } from './p2pmap'
import * as downloads from './downloads'
import * as social from './social'
import * as together from './together'

const HEX64 = /^[0-9a-f]{64}$/

/** Canción que llega de la interfaz: se copia campo a campo con límites. */
function cleanTrack(raw: unknown): Track | null {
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

  // Rankings y mapa
  handle('charts:country', (code, force) => countryChart(/^[A-Z]{2}$/.test(text(code, 2)) ? text(code, 2) : 'ZZ', force === true))
  handle('charts:songStats', (title, artist) => songStats(text(title, 200), text(artist, 200)), { kind: 'network-error' })
  handle('charts:genres', (tracks) => chartGenres(cleanTracks(tracks, 60)).catch(() => []), [])
  handle('charts:mapListeners', () => mapListeners().catch(() => []), [])

  // Descargas
  handle('downloads:get', () => downloads.downloadsState())
  handle('downloads:add', (tracks) => downloads.enqueue(cleanTracks(tracks, 500)))
  handle('downloads:remove', (id) => downloads.remove(text(id, 11)))
  handle('downloads:clearFinished', () => downloads.clearFinished())
  handle('downloads:openFolder', () => downloads.openFolder())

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
  handle('social:messages', (peer) => social.chatMessages(hex(peer)), [])
  handle('social:send', (peer, body, track) => social.sendMessage(hex(peer), text(body, 5000), cleanTrack(track)).catch(() => false), false)
  listen('social:markRead', (peer) => social.markRead(hex(peer)))

  // Escuchar juntos
  handle('together:get', () => together.togetherState())
  handle('together:create', (name) => together.createRoom(text(name, 40)))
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
}
