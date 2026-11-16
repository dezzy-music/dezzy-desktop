/**
 * «Escuchar juntos» contra el mismo servidor que usa Android (`listentogether/`): salas con
 * código, anfitrión que manda la reproducción, aprobación de invitados, cola y chat.
 *
 * Mensajes: sobre JSON `{type, payload: [bytes del JSON], compressed}`; si `compressed`, el
 * payload va en gzip. El servidor detecta el formato de cada cliente.
 */
import { gunzipSync } from 'node:zlib'
import type { Track } from '@shared/music'
import type {
  RoomChat,
  RoomPlayback,
  RoomSettings,
  RoomSnapshot,
  RoomTrack,
  RoomUser,
  TogetherEvent,
  TogetherState,
} from '@shared/sections'

const SERVERS = ['wss://dezzyyyy-listen-together.hf.space/ws', 'wss://metroserver.meowery.eu/ws']
const PING_MS = 25_000
const MAX_CHAT = 200
const ROOM_CODE_RE = /^[A-Z0-9]{4,12}$/

type Json = Record<string, unknown>

let socket: WebSocket | null = null
let serverIndex = 0
let state: TogetherState = { status: 'idle', error: null }
let session: { token: string; me: string; code: string } | null = null
let username = 'Dezzy Desktop'
let pingTimer: NodeJS.Timeout | null = null
let retryTimer: NodeJS.Timeout | null = null
let retries = 0
let wantOpen = false
let pendingFirst: (() => void) | null = null
let listener: (event: TogetherEvent) => void = () => undefined

function setState(next: TogetherState): void {
  state = next
  listener({ type: 'state', state })
}

export function togetherState(): TogetherState {
  return state
}

export function initTogether(onEvent: (event: TogetherEvent) => void): void {
  listener = onEvent
}

// ── Conversión ─────────────────────────────────────────────────────────────────

const str = (v: unknown, max = 300): string => (typeof v === 'string' ? v.slice(0, max) : '')
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

function toTrack(raw: unknown): RoomTrack | null {
  const t = raw as Json | null | undefined
  if (!t || typeof t.id !== 'string' || !t.id) return null
  const thumb = str(t.thumbnail, 1000)
  return {
    id: t.id.slice(0, 64),
    title: str(t.title) || 'Canción',
    artist: str(t.artist),
    album: str(t.album) || null,
    duration: num(t.duration),
    thumbnail: thumb.startsWith('https://') ? thumb : null,
    suggestedBy: str(t.suggested_by, 80) || null,
  }
}

function toUser(raw: unknown): RoomUser | null {
  const u = raw as Json | null | undefined
  if (!u || typeof u.user_id !== 'string') return null
  return { id: u.user_id, name: str(u.username, 80) || 'Invitado', isHost: u.is_host === true, connected: u.is_connected !== false }
}

function toSettings(raw: unknown): RoomSettings {
  const s = (raw ?? {}) as Json
  return {
    allowGuestsToControlPlayback: s.allowGuestsToControlPlayback === true,
    allowGuestsToAddTracks: s.allowGuestsToAddTracks !== false,
    requireHostApprovalToJoin: s.requireHostApprovalToJoin === true,
    isPublic: s.isPublic === true,
  }
}

function toRoom(raw: unknown): RoomSnapshot | null {
  const r = raw as Json | null | undefined
  if (!r || typeof r.room_code !== 'string') return null
  return {
    code: r.room_code,
    hostId: str(r.host_id, 80),
    users: (Array.isArray(r.users) ? r.users : []).map(toUser).filter((u): u is RoomUser => u !== null),
    track: toTrack(r.current_track),
    playing: r.is_playing === true,
    position: num(r.position),
    at: Date.now(),
    queue: (Array.isArray(r.queue) ? r.queue : []).map(toTrack).filter((t): t is RoomTrack => t !== null),
    settings: toSettings(r.settings),
  }
}

/** Canción de Dezzy → TrackInfo del servidor (sólo las que tienen videoId). */
export function trackInfo(track: Track): Json | null {
  if (!track.videoId) return null
  return {
    id: track.videoId,
    title: track.title.slice(0, 300),
    artist: (track.artists ?? '').slice(0, 300),
    album: track.album ?? null,
    duration: Math.round((track.duration ?? 0) * 1000),
    thumbnail: track.thumbnail ?? null,
  }
}

// ── Conexión ───────────────────────────────────────────────────────────────────

function send(type: string, payload: Json = {}): void {
  if (!socket || socket.readyState !== WebSocket.OPEN) return
  const bytes = [...Buffer.from(JSON.stringify(payload), 'utf8')]
  socket.send(JSON.stringify({ type, payload: bytes, compressed: false }))
}

function decode(data: unknown): { type: string; payload: Json } | null {
  try {
    const text = typeof data === 'string' ? data : Buffer.from(data as ArrayBuffer).toString('utf8')
    const env = JSON.parse(text) as { type?: string; payload?: number[] | string; compressed?: boolean }
    if (typeof env.type !== 'string') return null
    let raw: Buffer =
      typeof env.payload === 'string' ? Buffer.from(env.payload, 'base64') : Buffer.from(Array.isArray(env.payload) ? env.payload : [])
    if (env.compressed && raw.length) raw = gunzipSync(raw)
    const payload = raw.length ? (JSON.parse(raw.toString('utf8')) as Json) : {}
    return { type: env.type, payload }
  } catch {
    return null
  }
}

function inRoom(): Extract<TogetherState, { status: 'in-room' }> | null {
  return state.status === 'in-room' ? state : null
}

function updateRoom(patch: (room: RoomSnapshot) => RoomSnapshot): void {
  const s = inRoom()
  if (!s) return
  const room = patch(s.room)
  setState({ ...s, room, isHost: room.hostId === s.me })
}

function enterRoom(me: string, token: string, roomRaw: unknown, code: string): void {
  session = { token, me, code }
  retries = 0
  const room = toRoom(roomRaw) ?? {
    code,
    hostId: me,
    users: [{ id: me, name: username, isHost: true, connected: true }],
    track: null,
    playing: false,
    position: 0,
    at: Date.now(),
    queue: [],
    settings: toSettings(null),
  }
  const previous = inRoom()
  setState({ status: 'in-room', me, isHost: room.hostId === me, room, chat: previous?.chat ?? [], pending: previous?.pending ?? [] })
  if (room.track) emitPlayback({ action: 'sync', trackId: room.track.id, position: room.position, track: room.track, queue: room.queue })
}

function emitPlayback(playback: RoomPlayback): void {
  listener({ type: 'playback', playback })
}

function onMessage(type: string, p: Json): void {
  switch (type) {
    case 'room_created':
      enterRoom(str(p.user_id, 80), str(p.session_token, 500), null, str(p.room_code, 12))
      break
    case 'join_request': {
      const s = inRoom()
      if (!s || !s.isHost) break
      const id = str(p.user_id, 80)
      if (id && !s.pending.some((x) => x.id === id)) {
        setState({ ...s, pending: [...s.pending, { id, name: str(p.username, 80) || 'Invitado' }] })
      }
      break
    }
    case 'join_approved':
      enterRoom(str(p.user_id, 80), str(p.session_token, 500), p.state, str(p.room_code, 12))
      break
    case 'join_rejected':
      leave(str(p.reason, 200) || 'El anfitrión no te ha dejado entrar')
      break
    case 'reconnected':
      if (session) enterRoom(session.me, session.token, p.state, str(p.room_code, 12) || session.code)
      break
    case 'sync_state': {
      const room = toRoom(p.state ?? p)
      if (room && inRoom()) {
        updateRoom(() => room)
        emitPlayback({ action: 'sync', trackId: room.track?.id ?? null, position: room.position, track: room.track, queue: room.queue })
      }
      break
    }
    case 'user_joined':
    case 'user_reconnected': {
      const id = str(p.user_id, 80)
      updateRoom((room) => ({
        ...room,
        users: [
          ...room.users.filter((u) => u.id !== id),
          { id, name: str(p.username, 80) || 'Invitado', isHost: id === room.hostId, connected: true },
        ],
      }))
      const s = inRoom()
      if (s) setState({ ...s, pending: s.pending.filter((x) => x.id !== id) })
      break
    }
    case 'user_left':
      updateRoom((room) => ({ ...room, users: room.users.filter((u) => u.id !== str(p.user_id, 80)) }))
      break
    case 'user_disconnected':
      updateRoom((room) => ({ ...room, users: room.users.map((u) => (u.id === str(p.user_id, 80) ? { ...u, connected: false } : u)) }))
      break
    case 'host_changed': {
      const hostId = str(p.new_host_id ?? p.host_id ?? p.user_id, 80)
      if (hostId) updateRoom((room) => ({ ...room, hostId, users: room.users.map((u) => ({ ...u, isHost: u.id === hostId })) }))
      break
    }
    case 'kicked':
      leave(str(p.reason, 200) || 'El anfitrión te ha sacado de la sala')
      break
    case 'room_settings_updated':
      updateRoom((room) => ({ ...room, settings: toSettings(p.settings ?? p) }))
      break
    case 'sync_playback':
      applyPlayback(p)
      break
    case 'chat': {
      const s = inRoom()
      if (!s) break
      const msg: RoomChat = {
        id: str(p.message_id, 80) || `${Date.now()}`,
        userId: str(p.user_id, 80),
        name: str(p.username, 80) || 'Invitado',
        text: str(p.message, 1000),
        at: num(p.timestamp) || Date.now(),
      }
      if (!msg.text || s.chat.some((c) => c.id === msg.id)) break
      setState({ ...s, chat: [...s.chat, msg].slice(-MAX_CHAT) })
      break
    }
    case 'error': {
      const message = str(p.message, 300) || 'El servidor de «Escuchar juntos» ha dado un error'
      if (state.status !== 'in-room') leave(message)
      break
    }
    default:
      break
  }
}

/** Orden de reproducción del anfitrión: se guarda en la sala y se pasa al reproductor. */
function applyPlayback(p: Json): void {
  const action = str(p.action, 40)
  const track = toTrack(p.track_info)
  const queue = Array.isArray(p.queue) && p.queue.length ? p.queue.map(toTrack).filter((t): t is RoomTrack => t !== null) : null
  const position = num(p.position)
  updateRoom((room) => {
    switch (action) {
      case 'play':
        return { ...room, playing: true, position, at: Date.now() }
      case 'pause':
        return { ...room, playing: false, position, at: Date.now() }
      case 'seek':
        return { ...room, position, at: Date.now() }
      case 'change_track':
        return { ...room, track: track ?? room.track, playing: false, position: 0, at: Date.now() }
      case 'queue_add':
        if (!track) return room
        return { ...room, queue: p.insert_next === true ? [track, ...room.queue] : [...room.queue, track] }
      case 'queue_remove':
        return { ...room, queue: room.queue.filter((t) => t.id !== str(p.track_id, 64)) }
      case 'queue_clear':
        return { ...room, queue: [] }
      case 'sync_queue':
        return { ...room, queue: queue ?? [] }
      default:
        return room
    }
  })
  emitPlayback({ action, trackId: str(p.track_id, 64) || track?.id || null, position, track, queue })
}

function clearTimers(): void {
  if (pingTimer) clearInterval(pingTimer)
  if (retryTimer) clearTimeout(retryTimer)
  pingTimer = null
  retryTimer = null
}

function connect(onOpen: () => void): void {
  clearTimers()
  socket?.close()
  const ws = new WebSocket(SERVERS[serverIndex % SERVERS.length])
  ws.binaryType = 'arraybuffer'
  socket = ws
  let opened = false
  ws.onopen = () => {
    opened = true
    pingTimer = setInterval(() => send('ping', { client_time: Date.now() }), PING_MS)
    onOpen()
  }
  ws.onmessage = (event) => {
    const msg = decode(event.data)
    if (msg) onMessage(msg.type, msg.payload)
  }
  ws.onclose = () => {
    if (socket !== ws) return
    socket = null
    clearTimers()
    if (!wantOpen) return
    if (!opened) serverIndex++ // Si no abrió, se prueba el otro servidor.
    if (retries++ > 6) {
      leave('No se pudo conectar con el servidor de «Escuchar juntos»')
      return
    }
    retryTimer = setTimeout(
      () => connect(() => (session ? send('reconnect', { session_token: session.token }) : pendingFirst?.())),
      Math.min(1000 * 2 ** retries, 15_000),
    )
  }
}

// ── Acciones ───────────────────────────────────────────────────────────────────

export function createRoom(name: string): TogetherState {
  username = name.trim().slice(0, 40) || 'Dezzy Desktop'
  wantOpen = true
  session = null
  retries = 0
  setState({ status: 'connecting' })
  pendingFirst = () => send('create_room', { username, is_public: false, theme: 'MIXED' })
  connect(pendingFirst)
  return state
}

export function joinRoom(code: string, name: string): TogetherState {
  const clean = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (!ROOM_CODE_RE.test(clean)) {
    setState({ status: 'idle', error: 'Ese código no parece de una sala' })
    return state
  }
  username = name.trim().slice(0, 40) || 'Dezzy Desktop'
  wantOpen = true
  session = null
  retries = 0
  setState({ status: 'waiting', code: clean })
  pendingFirst = () => send('join_room', { room_code: clean, username })
  connect(pendingFirst)
  return state
}

export function leave(error: string | null = null): TogetherState {
  wantOpen = false
  if (session) send('leave_room', { reason: 'left' })
  session = null
  pendingFirst = null
  clearTimers()
  const ws = socket
  socket = null
  setTimeout(() => ws?.close(), 200)
  setState({ status: 'idle', error })
  return state
}

export function approve(userId: string, ok: boolean): void {
  const s = inRoom()
  if (!s?.isHost) return
  send(ok ? 'approve_join' : 'reject_join', { user_id: userId })
  setState({ ...s, pending: s.pending.filter((x) => x.id !== userId) })
}

export function kick(userId: string): void {
  if (inRoom()?.isHost) send('kick_user', { user_id: userId })
}

export function transferHost(userId: string): void {
  if (inRoom()?.isHost) send('transfer_host', { new_host_id: userId })
}

export function chat(text: string): void {
  const clean = text.trim().slice(0, 1000)
  if (clean && inRoom()) send('chat', { message: clean, type: 'text' })
}

export function updateSettings(settings: Partial<RoomSettings>): void {
  const s = inRoom()
  if (!s?.isHost) return
  const next = { ...s.room.settings, ...settings }
  send('update_room_settings', { settings: { ...next, djModeEnabled: false, theme: 'MIXED' } })
  updateRoom((room) => ({ ...room, settings: next }))
}

/**
 * Orden de reproducción. El anfitrión controla la sala; un invitado sólo puede añadir a la
 * cola (o controlar si el anfitrión lo permite).
 */
export function playback(action: string, data: { track?: Track | null; position?: number; trackId?: string; insertNext?: boolean; queue?: Track[] }): void {
  const s = inRoom()
  if (!s) return
  const guestCanControl = s.room.settings.allowGuestsToControlPlayback
  const isQueue = action.startsWith('queue_')
  if (!s.isHost && !(isQueue && s.room.settings.allowGuestsToAddTracks) && !guestCanControl) return
  const info = data.track ? trackInfo(data.track) : null
  if ((action === 'change_track' || action === 'queue_add') && !info) return
  if (!s.isHost && action === 'queue_add' && info) {
    send('suggest_track', { track_info: info })
    return
  }
  const payload: Json = {
    action,
    position: Math.max(0, Math.round(data.position ?? 0)),
    ...(info ? { track_info: info, track_id: info.id } : {}),
    ...(data.trackId ? { track_id: data.trackId } : {}),
    ...(data.insertNext ? { insert_next: true } : {}),
    queue: (data.queue ?? []).map(trackInfo).filter(Boolean),
  }
  send('playback_action', payload)
  // El servidor no reenvía al que lo manda: la sala local se actualiza aquí.
  applyLocal(action, payload)
}

function applyLocal(action: string, p: Json): void {
  const track = toTrack(p.track_info)
  const position = num(p.position)
  updateRoom((room) => {
    switch (action) {
      case 'play':
        return { ...room, playing: true, position, at: Date.now() }
      case 'pause':
        return { ...room, playing: false, position, at: Date.now() }
      case 'seek':
        return { ...room, position, at: Date.now() }
      case 'change_track':
        return { ...room, track: track ?? room.track, playing: false, position: 0, at: Date.now() }
      case 'queue_add':
        return track ? { ...room, queue: p.insert_next === true ? [track, ...room.queue] : [...room.queue, track] } : room
      case 'queue_remove':
        return { ...room, queue: room.queue.filter((t) => t.id !== str(p.track_id, 64)) }
      case 'queue_clear':
        return { ...room, queue: [] }
      default:
        return room
    }
  })
}

/** El invitado avisa de que ya tiene la canción cargada. */
export function bufferReady(trackId: string): void {
  if (inRoom() && trackId) send('buffer_ready', { track_id: trackId.slice(0, 64) })
}

export function requestSync(): void {
  if (inRoom()) send('request_sync', {})
}

export function closeTogether(): void {
  if (state.status !== 'idle') leave()
}
