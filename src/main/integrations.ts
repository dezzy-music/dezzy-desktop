/**
 * Integraciones: estado en Discord (por su IPC local, sin SDK), scrobbles a Last.fm (cuenta
 * conectada en el navegador del sistema) y a ListenBrainz (token pegado por el usuario).
 * Los secretos se guardan cifrados con `safeStorage`; nunca salen del proceso principal.
 */
import { app, safeStorage, shell } from 'electron'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { connect as netConnect, type Socket } from 'node:net'
import { join } from 'node:path'
import type { IntegrationsState, NowPlayingInfo, ScrobbleInfo } from '@shared/desktop'
import type { Track } from '@shared/music'
import { jsonFile } from './jsonFile'

/** Aplicación pública de Dezzy en Discord (la misma que usa la app del móvil). */
const DISCORD_CLIENT_ID = '1165706613961789445'
const LASTFM_KEY = import.meta.env.MAIN_VITE_LASTFM_API_KEY ?? ''
const LASTFM_SECRET = import.meta.env.MAIN_VITE_LASTFM_SECRET ?? ''
const LASTFM_API = 'https://ws.audioscrobbler.com/2.0/'
const LB_API = 'https://api.listenbrainz.org/1'

interface Prefs {
  discord: boolean
  discordCover: boolean
  lastfmUser: string | null
  lbUser: string | null
}
interface Secrets {
  lastfm?: string
  listenbrainz?: string
}

const prefsFile = jsonFile<Prefs>('integrations.json', () => ({ discord: false, discordCover: true, lastfmUser: null, lbUser: null }))
const secretsPath = (): string => join(app.getPath('userData'), 'integrations.bin')
let secretsCache: Secrets | null = null

function secrets(): Secrets {
  if (secretsCache) return secretsCache
  secretsCache = {}
  try {
    if (existsSync(secretsPath()) && safeStorage.isEncryptionAvailable()) {
      secretsCache = JSON.parse(safeStorage.decryptString(readFileSync(secretsPath()))) as Secrets
    }
  } catch {
    secretsCache = {}
  }
  return secretsCache
}

function saveSecrets(next: Secrets): void {
  secretsCache = next
  if (!safeStorage.isEncryptionAvailable()) return
  if (!next.lastfm && !next.listenbrainz) rmSync(secretsPath(), { force: true })
  else writeFileSync(secretsPath(), safeStorage.encryptString(JSON.stringify(next)))
}

let emit: (state: IntegrationsState) => void = () => undefined
let lastfmScrobbles: number | null = null
let lastfmConnecting = false
let lastfmError: string | null = null
let lbError: string | null = null

export function integrationsState(): IntegrationsState {
  const p = prefsFile.read()
  return {
    discord: { enabled: p.discord, showCover: p.discordCover, connected: discord.ready },
    lastfm: { available: Boolean(LASTFM_KEY && LASTFM_SECRET), user: p.lastfmUser, scrobbles: lastfmScrobbles, connecting: lastfmConnecting, error: lastfmError },
    listenbrainz: { user: p.lbUser, error: lbError },
  }
}

const changed = (): void => emit(integrationsState())

export function initIntegrations(onState: (state: IntegrationsState) => void): void {
  emit = onState
  if (prefsFile.read().discord) discord.start()
  if (prefsFile.read().lastfmUser) void refreshLastfmCount()
}

export function closeIntegrations(): void {
  discord.stop()
}

// ── Discord ────────────────────────────────────────────────────────────────────

const discord = {
  socket: null as Socket | null,
  ready: false,
  retry: null as NodeJS.Timeout | null,
  buffer: Buffer.alloc(0),
  wanted: false,

  start(): void {
    this.wanted = true
    if (this.socket) return
    this.tryPipe(0)
  },

  stop(): void {
    this.wanted = false
    if (this.retry) clearTimeout(this.retry)
    this.retry = null
    if (this.socket) {
      try {
        this.write(1, { cmd: 'SET_ACTIVITY', args: { pid: process.pid, activity: null }, nonce: String(Date.now()) })
      } catch {
        /* sin conexión */
      }
      this.socket.destroy()
    }
    this.socket = null
    this.ready = false
  },

  tryPipe(n: number): void {
    if (!this.wanted) return
    if (n > 9) {
      // Discord no está abierto: se vuelve a probar en un rato.
      this.retry = setTimeout(() => {
        this.retry = null
        this.tryPipe(0)
      }, 20_000)
      return
    }
    const path = process.platform === 'win32' ? `\\\\?\\pipe\\discord-ipc-${n}` : join(process.env['XDG_RUNTIME_DIR'] ?? process.env['TMPDIR'] ?? '/tmp', `discord-ipc-${n}`)
    const socket = netConnect(path)
    let opened = false
    socket.once('connect', () => {
      opened = true
      this.socket = socket
      this.buffer = Buffer.alloc(0)
      this.write(0, { v: 1, client_id: DISCORD_CLIENT_ID })
    })
    socket.on('data', (chunk: Buffer) => this.onData(chunk))
    socket.on('error', () => {
      if (!opened) this.tryPipe(n + 1)
    })
    socket.on('close', () => {
      if (!opened) return
      const was = this.ready
      this.socket = null
      this.ready = false
      if (was) changed()
      if (this.wanted && !this.retry) {
        this.retry = setTimeout(() => {
          this.retry = null
          this.tryPipe(0)
        }, 20_000)
      }
    })
  },

  write(op: number, body: unknown): void {
    const json = Buffer.from(JSON.stringify(body))
    const head = Buffer.alloc(8)
    head.writeInt32LE(op, 0)
    head.writeInt32LE(json.length, 4)
    this.socket?.write(Buffer.concat([head, json]))
  },

  onData(chunk: Buffer): void {
    this.buffer = Buffer.concat([this.buffer, chunk])
    while (this.buffer.length >= 8) {
      const op = this.buffer.readInt32LE(0)
      const len = this.buffer.readInt32LE(4)
      if (len < 0 || len > 1_000_000) {
        this.socket?.destroy()
        return
      }
      if (this.buffer.length < 8 + len) return
      const body = this.buffer.subarray(8, 8 + len).toString('utf8')
      this.buffer = this.buffer.subarray(8 + len)
      if (op === 2) {
        this.socket?.destroy()
        return
      }
      if (op === 3) this.write(4, JSON.parse(body))
      if (op === 1 && !this.ready) {
        try {
          if ((JSON.parse(body) as { evt?: string }).evt === 'READY') {
            this.ready = true
            changed()
            sendActivity()
          }
        } catch {
          /* mensaje raro */
        }
      }
    }
  },
}

let now: NowPlayingInfo | null = null
let activityKey = ''

function sendActivity(): void {
  if (!discord.ready) return
  const t = now?.track
  const p = prefsFile.read()
  let activity: Record<string, unknown> | null = null
  if (t && now?.playing) {
    const startMs = Date.now() - now.position * 1000
    activity = {
      type: 2,
      details: t.title.slice(0, 128).padEnd(2, ' '),
      state: (t.artists || 'Dezzy').slice(0, 128).padEnd(2, ' '),
      timestamps: now.duration > 0 ? { start: Math.round(startMs), end: Math.round(startMs + now.duration * 1000) } : { start: Math.round(startMs) },
      assets: p.discordCover && t.thumbnail?.startsWith('https://') ? { large_image: t.thumbnail, large_text: (t.album || t.title).slice(0, 128).padEnd(2, ' ') } : undefined,
      buttons: p.discordCover && t.videoId ? [{ label: 'Escuchar', url: `https://music.youtube.com/watch?v=${t.videoId}` }] : undefined,
      instance: false,
    }
  }
  discord.write(1, { cmd: 'SET_ACTIVITY', args: { pid: process.pid, activity }, nonce: String(Date.now()) })
}

export function setDiscord(patch: { enabled?: boolean; showCover?: boolean }): IntegrationsState {
  const p = prefsFile.read()
  const next = { ...p }
  if (typeof patch.enabled === 'boolean') next.discord = patch.enabled
  if (typeof patch.showCover === 'boolean') next.discordCover = patch.showCover
  prefsFile.write(next)
  if (next.discord) {
    discord.start()
    sendActivity()
  } else discord.stop()
  return integrationsState()
}

/** Lo que suena ahora (cada cambio de canción, pausa o salto). */
export function integrationsNowPlaying(info: NowPlayingInfo, leader: boolean): void {
  const prev = now
  now = info
  const key = info.track ? `${info.track.videoId ?? info.track.title}|${info.playing}|${Math.round(info.duration)}` : ''
  // Un salto dentro de la misma canción también mueve el contador de Discord.
  const jumped = prev && info.track && prev.track?.videoId === info.track.videoId && Math.abs(prev.position - info.position) > 5
  if (key !== activityKey || jumped) {
    const trackChanged = !prev?.track || prev.track.videoId !== info.track?.videoId || prev.track.title !== info.track?.title
    activityKey = key
    sendActivity()
    if (trackChanged && info.track && info.playing && leader) void nowPlayingScrobblers(info.track, info.duration)
  }
}

// ── Last.fm ────────────────────────────────────────────────────────────────────

function sign(params: Record<string, string>): string {
  const base = Object.keys(params)
    .filter((k) => k !== 'format')
    .sort()
    .map((k) => k + params[k])
    .join('')
  return createHash('md5').update(base + LASTFM_SECRET, 'utf8').digest('hex')
}

async function lastfm(method: string, params: Record<string, string>, post = false): Promise<Record<string, unknown>> {
  const all: Record<string, string> = { ...params, method, api_key: LASTFM_KEY }
  const body = new URLSearchParams({ ...all, api_sig: sign(all), format: 'json' })
  const res = post
    ? await fetch(LASTFM_API, { method: 'POST', body, headers: { 'content-type': 'application/x-www-form-urlencoded' } })
    : await fetch(`${LASTFM_API}?${body.toString()}`)
  const json = (await res.json()) as Record<string, unknown>
  if (typeof json['error'] === 'number') throw new Error(typeof json['message'] === 'string' ? json['message'] : 'Error de Last.fm')
  return json
}

let pollTimer: NodeJS.Timeout | null = null

/** Abre la página de Last.fm en el navegador y espera a que el usuario dé permiso. */
export async function connectLastfm(): Promise<IntegrationsState> {
  if (!LASTFM_KEY || !LASTFM_SECRET || lastfmConnecting) return integrationsState()
  lastfmError = null
  try {
    const { token } = (await lastfm('auth.getToken', {})) as { token?: string }
    if (!token) throw new Error('Sin token')
    lastfmConnecting = true
    await shell.openExternal(`https://www.last.fm/api/auth/?api_key=${encodeURIComponent(LASTFM_KEY)}&token=${encodeURIComponent(token)}`)
    const started = Date.now()
    const poll = async (): Promise<void> => {
      pollTimer = null
      if (!lastfmConnecting) return
      try {
        const res = (await lastfm('auth.getSession', { token })) as { session?: { name?: string; key?: string } }
        if (res.session?.key && res.session.name) {
          saveSecrets({ ...secrets(), lastfm: res.session.key })
          prefsFile.write({ ...prefsFile.read(), lastfmUser: res.session.name.slice(0, 64) })
          lastfmConnecting = false
          changed()
          void refreshLastfmCount()
          return
        }
      } catch {
        /* aún no ha aceptado */
      }
      if (Date.now() - started > 5 * 60_000) {
        lastfmConnecting = false
        lastfmError = 'No se completó la conexión. Vuelve a intentarlo.'
        changed()
        return
      }
      pollTimer = setTimeout(() => void poll(), 3000)
    }
    pollTimer = setTimeout(() => void poll(), 3000)
  } catch {
    lastfmConnecting = false
    lastfmError = 'No se pudo conectar con Last.fm'
  }
  return integrationsState()
}

export function disconnectLastfm(): IntegrationsState {
  if (pollTimer) clearTimeout(pollTimer)
  pollTimer = null
  lastfmConnecting = false
  lastfmError = null
  lastfmScrobbles = null
  const { lastfm: _drop, ...rest } = secrets()
  saveSecrets(rest)
  prefsFile.write({ ...prefsFile.read(), lastfmUser: null })
  return integrationsState()
}

async function refreshLastfmCount(): Promise<void> {
  const user = prefsFile.read().lastfmUser
  if (!user || !LASTFM_KEY) return
  try {
    const res = (await lastfm('user.getInfo', { user })) as { user?: { playcount?: string } }
    const n = Number(res.user?.playcount)
    if (Number.isFinite(n)) {
      lastfmScrobbles = n
      changed()
    }
  } catch {
    /* sin red */
  }
}

function firstArtist(t: Track): string {
  return (t.artists.split(/,| & | y | feat\.? | ft\.? /i)[0] ?? t.artists).trim() || t.artists
}

// ── ListenBrainz ───────────────────────────────────────────────────────────────

export async function connectListenBrainz(token: string): Promise<IntegrationsState> {
  const clean = token.trim()
  lbError = null
  if (!/^[0-9a-f-]{20,64}$/i.test(clean)) {
    lbError = 'Ese token no parece válido'
    return integrationsState()
  }
  try {
    const res = await fetch(`${LB_API}/validate-token`, { headers: { Authorization: `Token ${clean}` } })
    const json = (await res.json()) as { valid?: boolean; user_name?: string }
    if (!json.valid || !json.user_name) {
      lbError = 'ListenBrainz no reconoce ese token'
      return integrationsState()
    }
    saveSecrets({ ...secrets(), listenbrainz: clean })
    prefsFile.write({ ...prefsFile.read(), lbUser: json.user_name.slice(0, 64) })
  } catch {
    lbError = 'No se pudo comprobar el token'
  }
  return integrationsState()
}

export function disconnectListenBrainz(): IntegrationsState {
  const { listenbrainz: _drop, ...rest } = secrets()
  saveSecrets(rest)
  lbError = null
  prefsFile.write({ ...prefsFile.read(), lbUser: null })
  return integrationsState()
}

function lbPayload(t: Track, duration: number, listenedAt?: number): Record<string, unknown> {
  return {
    ...(listenedAt ? { listened_at: listenedAt } : {}),
    track_metadata: {
      artist_name: t.artists || 'Desconocido',
      track_name: t.title,
      ...(t.album ? { release_name: t.album } : {}),
      additional_info: { media_player: 'Dezzy', submission_client: 'Dezzy Desktop', submission_client_version: app.getVersion(), ...(duration > 0 ? { duration_ms: Math.round(duration * 1000) } : {}) },
    },
  }
}

async function lbSubmit(type: 'playing_now' | 'single', payload: Record<string, unknown>): Promise<void> {
  const token = secrets().listenbrainz
  if (!token) return
  await fetch(`${LB_API}/submit-listens`, {
    method: 'POST',
    headers: { Authorization: `Token ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ listen_type: type, payload: [payload] }),
  })
}

// ── Scrobbles (los dos servicios) ──────────────────────────────────────────────

async function nowPlayingScrobblers(t: Track, duration: number): Promise<void> {
  const sk = secrets().lastfm
  if (sk && LASTFM_KEY) {
    void lastfm(
      'track.updateNowPlaying',
      { artist: firstArtist(t), track: t.title, sk, ...(t.album ? { album: t.album } : {}), ...(duration > 0 ? { duration: String(Math.round(duration)) } : {}) },
      true,
    ).catch(() => undefined)
  }
  void lbSubmit('playing_now', lbPayload(t, duration)).catch(() => undefined)
}

/** Una escucha completa (ya filtrada: más de la mitad o 4 minutos, y sólo quien manda). */
export async function scrobble(info: ScrobbleInfo): Promise<void> {
  const { track: t, startedAt, duration } = info
  const ts = Math.floor(startedAt / 1000)
  const sk = secrets().lastfm
  if (sk && LASTFM_KEY) {
    try {
      await lastfm(
        'track.scrobble',
        { artist: firstArtist(t), track: t.title, timestamp: String(ts), sk, ...(t.album ? { album: t.album } : {}), ...(duration > 0 ? { duration: String(Math.round(duration)) } : {}) },
        true,
      )
      if (lastfmScrobbles !== null) {
        lastfmScrobbles++
        changed()
      }
    } catch {
      /* sin red: se pierde, como en el móvil */
    }
  }
  await lbSubmit('single', lbPayload(t, duration, ts)).catch(() => undefined)
}
