/**
 * Dezzy Connect en la interfaz: decide qué hace este ordenador con los dispositivos conectados.
 *
 * Estrella: el «centro» es quien conectó a los demás (hasta 3 a la vez).
 * - «leader»: centro y suena aquí; los demás («follower») siguen nuestro reloj.
 * - «remote»: centro, pero suena en un anfitrión («host»); aquí se calla y hacemos de mando. Lo
 *   que manda el anfitrión se reenvía a los demás que suenan.
 * - «host»: suena aquí y nos maneja el centro.
 * - «follower»: suena aquí a la vez que el centro (salto si se va más de 250 ms, un pelo más rápido
 *   o lento si es menos).
 *
 * Control compartido: con «Todos» (`ctl: 'all'`) cualquiera puede cambiar la música. Las órdenes de
 * los demás van al centro, que es el único que decide: gana la última y nunca chocan. El centro
 * avisa a todos de quién tocó la música (`ctrl`).
 */
import { create } from 'zustand'
import type { Track } from '@shared/music'
import type {
  ConnectCommand,
  ConnectMessage,
  ConnectMode,
  ConnectPlayback,
  ConnectState,
  ConnectTrack,
  ControlScope,
} from '@shared/connect'
import {
  asRemote,
  audioLoaded,
  audioTime,
  onPlayerAction,
  setRateNudge,
  setRelay,
  unloadAudio,
  usePlayer,
  type RelayOp,
} from './player'

export type Role = 'remote' | 'host' | 'leader' | 'follower'

export interface Member {
  id: string
  name: string
  kind: string
  /** Suena sólo allí (este ordenador hace de mando). */
  host: boolean
  drift: number | null
  volume: number | null
  offset: number
}

export interface Hub {
  id: string
  name: string
  /** Si nosotros (no centro) podemos cambiar la música. */
  controlAll: boolean
}

const OFFSET_KEY = 'dezzy.connect.offset'
const CONTROL_KEY = 'dezzy.connect.controlAll'
const QUEUE_WINDOW = 200
const MAX_LINKS = 3
/** Tras mandar una orden como mando, se ignora el estado viejo que aún llegue. */
const HOLD_MS = 700

interface ConnectStore {
  conn: ConnectState
  role: Role | null
  /** Los nuestros cuando somos centro. */
  members: Member[]
  /** Nuestro centro cuando somos anfitrión o seguidor. */
  hub: Hub | null
  /** «Quién puede controlar»: todos o sólo este ordenador (cuando es centro). */
  controlAll: boolean
  /** Diferencia medida con el centro, en ms (como seguidor). */
  drift: number | null
  /** Ajuste de sincronía que nos marcó el centro, en ms. */
  offset: number
  /** Dispositivo al que se está conectando. */
  busy: string | null
  notice: string | null
  /** Aviso corto: «Móvil de Ana cambió de canción». */
  toast: string | null
  init(): () => void
  search(): void
  /** Tocar un dispositivo: la música pasa a sonar sólo allí (como en Spotify). */
  moveTo(id: string): Promise<void>
  /** Entrar como mando a la reproducción que ya está puesta en ese dispositivo. */
  joinRemote(id: string): Promise<void>
  /** Traer a este ordenador la canción y cola que ya están sonando en ese dispositivo. */
  pullFrom(id: string): Promise<void>
  /** Sumarse a escuchar en sincronía la reproducción que ya suena en ese dispositivo. */
  followDevice(id: string): Promise<void>
  /** Casilla de un dispositivo: que suene también allí, o que deje de sonar. */
  setPlaying(id: string, on: boolean): Promise<void>
  /** Casilla «Este ordenador». */
  setHere(on: boolean): void
  /** Compatibilidad: conectar eligiendo el modo de antes. */
  connectTo(id: string, mode: ConnectMode): Promise<void>
  /** «Este ordenador»: la música vuelve sólo aquí. */
  bringHere(): void
  alsoHere(): void
  /** Deja de sonar aquí. */
  stopHere(): void
  /** Quita a todos; aquí sigue sonando. */
  dropPeer(): void
  /** Nos controlaba otro: se corta y la música sigue aquí. */
  release(): void
  forget(id: string): void
  setOffset(id: string, ms: number): void
  setMemberVolume(id: string, v: number): void
  setControlAll(all: boolean): void
  clearNotice(): void
}

const EMPTY: ConnectState = {
  ready: false,
  searching: false,
  self: { id: '', name: 'Este ordenador' },
  devices: [],
  peers: [],
  peer: null,
  rtt: null,
  error: null,
}

/* ── Conversión ── */

function toWire(t: Track): ConnectTrack {
  return {
    id: t.videoId ?? '',
    title: t.title,
    artists: t.artists,
    album: t.album,
    thumb: t.thumbnail,
    dur: t.duration,
  }
}

function fromWire(t: ConnectTrack): Track {
  return {
    videoId: t.id || null,
    title: t.title,
    artists: t.artists,
    album: t.album,
    thumbnail: t.thumb,
    duration: t.dur,
    spotifyId: null,
  }
}

const str = (v: unknown, max: number): string | null => (typeof v === 'string' ? v.slice(0, max) : null)
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

function parseTrack(raw: unknown): ConnectTrack | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const title = str(r['title'], 300)
  const id = str(r['id'], 11) ?? ''
  if (!title || (id && !/^[A-Za-z0-9_-]{11}$/.test(id))) return null
  const thumb = str(r['thumb'], 2000)
  return {
    id,
    title,
    artists: str(r['artists'], 300) ?? '',
    album: str(r['album'], 300),
    thumb: thumb?.startsWith('https://') ? thumb : null,
    dur: num(r['dur']),
  }
}

function parseQueue(raw: unknown): ConnectTrack[] | null {
  if (!Array.isArray(raw) || raw.length > 400) return null
  const out = raw.map(parseTrack)
  return out.every((t) => t !== null) ? (out as ConnectTrack[]) : null
}

function parsePlayback(raw: unknown): ConnectPlayback | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const queue = parseQueue(r['queue'])
  const index = num(r['index'])
  if (!queue?.length || index === null || index < 0 || index >= queue.length) return null
  return {
    queue,
    index: Math.floor(index),
    pos: Math.max(0, num(r['pos']) ?? 0),
    playing: r['playing'] === true,
    at: num(r['at']) ?? Date.now(),
    vol: Math.min(1, Math.max(0, num(r['vol']) ?? 0.8)),
  }
}

/** Posición del otro ahora mismo, en segundos. */
function livePos(pb: ConnectPlayback): number {
  return pb.pos + (pb.playing ? Math.max(0, Date.now() - pb.at) / 1000 : 0)
}

function fresh(pb: ConnectPlayback): ConnectPlayback {
  return { ...pb, pos: livePos(pb), at: Date.now() }
}

function sameTrack(a: Track | undefined, b: ConnectTrack | undefined): boolean {
  if (!a || !b) return false
  return a.videoId && b.id ? a.videoId === b.id : a.title === b.title && a.artists === b.artists
}

function sameQueue(local: Track[], wire: ConnectTrack[]): boolean {
  return local.length === wire.length && local.every((t, i) => sameTrack(t, wire[i]))
}

/** Lo que suena aquí, recortado alrededor de la canción actual. */
function localPlayback(): ConnectPlayback | null {
  const p = usePlayer.getState()
  if (p.index < 0 || !p.queue.length) return null
  const from = Math.max(0, p.index - 20)
  const slice = p.queue.slice(from, from + QUEUE_WINDOW)
  const mirrored = useConnect.getState().role === 'remote'
  return {
    queue: slice.map(toWire),
    index: p.index - from,
    pos: mirrored ? p.position : audioTime() || p.position,
    playing: p.status === 'playing' || p.status === 'loading',
    at: Date.now(),
    vol: p.muted ? 0 : p.volume,
  }
}

function readJson<T>(key: string, fallback: T): T {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? 'null') as T) ?? fallback
  } catch {
    return fallback
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Sin almacenamiento: no se recuerda.
  }
}

/* ── Estado interno ── */

const send = (message: ConnectMessage, to?: string, except?: string): void =>
  window.dezzy.connect.send(message, to, except)

interface MemberInfo {
  host: boolean
  drift: number | null
  volume: number | null
  offset: number
  /** Ya recibió su «take» (si se sumó sin nada sonando, se le manda al empezar). */
  taken: boolean
}

/** Los nuestros cuando somos centro, por id. */
const memberInfo = new Map<string, MemberInfo>()
/** Mandos silenciosos que entraron a controlar nuestra sesión sin reproducir audio. */
const controllerIds = new Set<string>()
/** De los nuestros, en el que suena sólo allí (como mando). */
let hostId: string | null = null
/** Cortes pedidos por nosotros: no se avisan como pérdida de conexión. */
const leavingIds = new Set<string>()
/** Último estado del anfitrión (como mando). */
let theirs: ConnectPlayback | null = null
/** Canción cargada a petición del otro: se coloca en su sitio cuando esté lista. */
let pendingSeek: { pb: ConnectPlayback; until: number } | null = null
/** Volumen de este ordenador antes de hacer de mando. */
let ownVolume: number | null = null
let holdUntil = 0
let lastKey = ''
let lastDriftSent = 0
let lastAnnounce = ''
let lastAnnounceAt = 0
let toastTimer: number | undefined
let tick = 0

/** ¿Hay una canción cargada o sonando aquí (no una cola en frío de ayer)? */
export function hasLivePlayback(): boolean {
  if (role() === 'remote') return false
  const p = usePlayer.getState()
  const track = p.queue[p.index]
  return Boolean(track && (p.status === 'playing' || p.status === 'loading' || audioLoaded()))
}

let lastNowKey = ''

/** Publica en la red local qué canción está puesta aquí para que otros dispositivos puedan entrar. */
function publishNow(): void {
  if (!hasLivePlayback()) {
    if (lastNowKey !== '') {
      lastNowKey = ''
      window.dezzy.connect.setNow(null)
    }
    return
  }
  const p = usePlayer.getState()
  const track = p.queue[p.index]
  if (!track) {
    if (lastNowKey !== '') {
      lastNowKey = ''
      window.dezzy.connect.setNow(null)
    }
    return
  }
  const playing = p.status === 'playing' || p.status === 'loading'
  const key = `${track.videoId ?? ''}|${track.title}|${track.artists}|${playing}`
  if (key === lastNowKey) return
  lastNowKey = key
  window.dezzy.connect.setNow({
    id: track.videoId ?? '',
    title: track.title,
    artists: track.artists,
    playing,
  })
}

function set(partial: Partial<ConnectStore>): void {
  useConnect.setState(partial)
  if ('role' in partial) publishNow()
}

function role(): Role | null {
  return useConnect.getState().role
}

const isCenter = (r: Role | null = role()): boolean => r === 'leader' || r === 'remote'

const ctl = (): ControlScope => (useConnect.getState().controlAll ? 'all' : 'one')

function nameOf(id: string): string {
  const conn = useConnect.getState().conn
  return conn.peers.find((p) => p.id === id)?.name ?? conn.devices.find((d) => d.id === id)?.name ?? 'otro dispositivo'
}

function kindOf(id: string): string {
  const conn = useConnect.getState().conn
  return conn.peers.find((p) => p.id === id)?.kind ?? conn.devices.find((d) => d.id === id)?.kind ?? 'pc'
}

function savedOffset(id: string): number {
  return readJson<Record<string, number>>(OFFSET_KEY, {})[id] ?? 0
}

function emitMembers(): void {
  set({
    members: [...memberInfo].map(([id, m]) => ({
      id,
      name: nameOf(id),
      kind: kindOf(id),
      host: m.host,
      drift: m.drift,
      volume: m.volume,
      offset: m.offset,
    })),
  })
}

/** Carga la cola del otro aquí y salta a su posición en cuanto se pueda. */
function playFrom(pb: ConnectPlayback): void {
  pendingSeek = { pb, until: Date.now() + 20_000 }
  const player = usePlayer.getState()
  asRemote(() => player.playTracks(pb.queue.map(fromWire), pb.index))
}

/** Sigue al centro: misma canción, misma cola, mismo punto. */
function follow(pb: ConnectPlayback): void {
  const player = usePlayer.getState()
  const target = pb.queue[pb.index]
  if (pendingSeek && Date.now() < pendingSeek.until) {
    pendingSeek.pb = pb
    return
  }
  if (!sameTrack(player.queue[player.index], target)) {
    playFrom(pb)
    return
  }
  if (!sameQueue(player.queue, pb.queue)) {
    usePlayer.setState({ queue: pb.queue.map(fromWire), index: pb.index })
  }
  const playing = player.status === 'playing' || player.status === 'loading'
  if (pb.playing !== playing) asRemote(() => player.setPlaying(pb.playing))
  const offset = useConnect.getState().offset / 1000
  const goal = livePos(pb) + offset
  const drift = audioTime() - goal
  if (!pb.playing || player.status !== 'playing') {
    setRateNudge(1)
    if (Math.abs(drift) > 0.5) asRemote(() => player.seek(goal))
    return
  }
  if (Math.abs(drift) > 0.25) {
    setRateNudge(1)
    // Un poco por delante: el salto tarda en sonar.
    asRemote(() => player.seek(goal + 0.04))
  } else {
    setRateNudge(Math.abs(drift) > 0.03 ? 1 - Math.max(-0.01, Math.min(0.01, drift * 0.5)) : 1)
  }
  const ms = Math.round(drift * 1000)
  set({ drift: ms })
  const hub = useConnect.getState().hub
  if (hub && Date.now() - lastDriftSent > 900) {
    lastDriftSent = Date.now()
    send({ t: 'drift', ms, vol: player.muted ? 0 : player.volume }, hub.id)
  }
}

/** El reproductor local refleja lo que suena en el anfitrión, sin tocar el audio. */
function mirror(pb: ConnectPlayback): void {
  const player = usePlayer.getState()
  const track = pb.queue[pb.index]
  usePlayer.setState({
    ...(sameQueue(player.queue, pb.queue) ? {} : { queue: pb.queue.map(fromWire) }),
    index: pb.index,
    status: pb.playing ? 'playing' : 'paused',
    position: livePos(pb),
    duration: track?.dur ?? 0,
    volume: pb.vol,
    muted: false,
  })
}

/** Aplica una orden como si la hubiera dado el usuario aquí. */
function obey(cmd: ConnectCommand): void {
  const player = usePlayer.getState()
  asRemote(() => {
    switch (cmd.op) {
      case 'toggle':
        player.toggle()
        break
      case 'play':
      case 'pause':
        player.setPlaying(cmd.op === 'play')
        break
      case 'next':
        player.next()
        break
      case 'prev':
        player.prev()
        break
      case 'seek':
        if (num(cmd.pos) !== null) player.seek(cmd.pos)
        break
      case 'vol':
        if (num(cmd.v) !== null) player.setVolume(Math.min(1, Math.max(0, cmd.v)))
        break
      case 'playAt':
        if (num(cmd.index) !== null && player.queue[cmd.index]) player.playAt(cmd.index)
        break
      case 'playTrack': {
        // Saltar a una canción concreta (lo que tocó otro en su cola). Si ya suena, nada.
        const id = str(cmd.id, 11)
        if (!id || player.queue[player.index]?.videoId === id) break
        let found = -1
        player.queue.forEach((t, i) => {
          if (t.videoId === id && (found < 0 || Math.abs(i - player.index) < Math.abs(found - player.index))) found = i
        })
        if (found >= 0) player.playAt(found)
        break
      }
      case 'load': {
        const queue = parseQueue(cmd.queue)
        if (queue?.length && queue[cmd.index]) player.playTracks(queue.map(fromWire), cmd.index)
        break
      }
      case 'radio': {
        const track = parseTrack(cmd.track)
        if (track) player.playRadio(fromWire(track))
        break
      }
      case 'queue': {
        const queue = parseQueue(cmd.queue)
        // Sólo se acepta si lo que suena sigue siendo lo mismo; si no, lo manda el estado.
        if (queue?.length && queue[cmd.index] && sameTrack(player.queue[player.index], queue[cmd.index])) {
          usePlayer.setState({ queue: queue.map(fromWire), index: cmd.index })
        }
        break
      }
      // «sync» sólo pide nuestro estado.
    }
  })
  broadcast(true)
}

function stateMessage(pb: ConnectPlayback): ConnectMessage {
  return { t: 'state', pb, ctl: ctl() }
}

function takeMessage(mode: ConnectMode, pb: ConnectPlayback, id: string): ConnectMessage {
  return { t: 'take', mode, pb, ctl: ctl(), offset: memberInfo.get(id)?.offset ?? 0 }
}

/** Como centro o anfitrión, cuenta a los demás lo que suena aquí. */
function broadcast(force = false): void {
  const r = role()
  if (r !== 'host' && r !== 'leader') return
  const pb = localPlayback()
  if (!pb) return
  if (r === 'leader') {
    // Los que se sumaron cuando aún no sonaba nada.
    for (const [id, info] of memberInfo) {
      if (info.taken) continue
      info.taken = true
      send(takeMessage('both', pb, id), id)
    }
  }
  const key = `${pb.index}|${pb.playing}|${Math.round(pb.vol * 100)}|${pb.queue.map((t) => t.id || t.title).join(',')}`
  if (!force && key === lastKey) return
  lastKey = key
  if (r === 'leader') send(stateMessage(pb))
  else {
    const hub = useConnect.getState().hub
    if (hub) send(stateMessage(pb), hub.id)
  }
}

/** Haciendo de mando: pasa lo que dice el anfitrión a los demás que suenan. */
function relayState(pb: ConnectPlayback, except: string): void {
  if (memberInfo.size <= 1) return
  send(stateMessage(pb), undefined, except)
}

/* ── Control compartido ── */

function opText(op: string | null): string | null {
  switch (op) {
    case 'play':
      return 'reanudó la música'
    case 'pause':
      return 'pausó la música'
    case 'toggle':
      return 'pausó o reanudó la música'
    case 'next':
    case 'prev':
    case 'playAt':
    case 'playTrack':
      return 'cambió de canción'
    case 'seek':
      return 'movió la canción'
    case 'load':
    case 'radio':
      return 'puso otra música'
    default:
      return null
  }
}

/** Aviso corto, sólo con la ventana a la vista. */
function showToast(text: string): void {
  if (document.visibilityState !== 'visible') return
  window.clearTimeout(toastTimer)
  set({ toast: text })
  toastTimer = window.setTimeout(() => set({ toast: null }), 3500)
}

/** Como centro, cuenta a todos quién acaba de tocar la música. */
function announce(byId: string, byName: string, op: string | null): void {
  if (!op || opText(op) === null) return
  const key = `${byId}|${op}`
  if (key === lastAnnounce && Date.now() - lastAnnounceAt < 1500) return
  lastAnnounce = key
  lastAnnounceAt = Date.now()
  send({ t: 'ctrl', by: byId, name: byName.slice(0, 60), op }, undefined, byId)
  if (byId !== useConnect.getState().conn.self.id) showToast(`${byName} ${opText(op)}`)
}

/** Pone en el reproductor lo que acabamos de pedir sin esperar al anfitrión. */
function optimistic(cmd: ConnectCommand): void {
  if (!theirs) return
  const now = Date.now()
  switch (cmd.op) {
    case 'play':
    case 'pause':
      theirs = { ...theirs, pos: livePos(theirs), at: now, playing: cmd.op === 'play' }
      break
    case 'toggle':
      theirs = { ...theirs, pos: livePos(theirs), at: now, playing: !theirs.playing }
      break
    case 'seek':
      theirs = { ...theirs, pos: cmd.pos, at: now }
      break
    case 'vol':
      theirs = { ...theirs, vol: Math.min(1, Math.max(0, cmd.v)) }
      break
    default:
      return
  }
  mirror(theirs)
}

function wireQueue(): { queue: ConnectTrack[]; index: number } {
  const p = usePlayer.getState()
  const from = Math.max(0, p.index - 20)
  return { queue: p.queue.slice(from, from + QUEUE_WINDOW).map(toWire), index: p.index - from }
}

/** Orden del reproductor local, tal como viaja. */
function toCommand(op: RelayOp): ConnectCommand {
  switch (op.op) {
    case 'toggle': {
      const playing = role() === 'remote' ? Boolean(theirs?.playing) : usePlayer.getState().status === 'playing'
      return { op: playing ? 'pause' : 'play' }
    }
    case 'next':
    case 'prev':
      return { op: op.op }
    case 'seek':
      return { op: 'seek', pos: op.pos }
    case 'vol':
      return { op: 'vol', v: op.v }
    case 'playAt':
      return { op: 'playAt', index: op.index }
    case 'load': {
      const from = Math.max(0, op.index - 20)
      return { op: 'load', queue: op.tracks.slice(from, from + QUEUE_WINDOW).map(toWire), index: op.index - from }
    }
    case 'radio':
      return { op: 'radio', track: toWire(op.track) }
    case 'queue':
      return { op: 'queue', ...wireQueue() }
  }
}

/** Cada orden del reproductor local pasa por aquí: va al anfitrión, al centro o se avisa. */
function remoteRelay(op: RelayOp): boolean {
  const r = role()
  const self = useConnect.getState().conn.self
  switch (r) {
    case 'remote': {
      const cmd = toCommand(op)
      if (!hostId) return true
      if (cmd.op === 'vol') {
        useConnect.getState().setMemberVolume(hostId, cmd.v)
        return true
      }
      holdUntil = Date.now() + HOLD_MS
      send({ t: 'cmd', cmd }, hostId)
      optimistic(cmd)
      announce(self.id, self.name, cmd.op)
      return true
    }
    case 'follower': {
      // Cada uno tiene su volumen.
      if (op.op === 'vol') return false
      const hub = useConnect.getState().hub
      if (!hub) return false
      if (!hub.controlAll) {
        showToast(`Sólo ${hub.name} puede cambiar la música`)
        return true
      }
      // Lo aplica el centro y nos llega con su estado.
      send({ t: 'cmd', cmd: toCommand(op) }, hub.id)
      return true
    }
    case 'leader':
      announce(self.id, self.name, toCommand(op).op)
      return false
    default:
      // Como anfitrión somos quien suena: el estado ya sale solo.
      return false
  }
}

/* ── Papeles ── */

/** Pasa a hacer de mando: aquí se calla y se refleja lo de allí. */
function becomeRemote(pb: ConnectPlayback | null): void {
  const player = usePlayer.getState()
  if (role() !== 'remote') {
    ownVolume ??= player.muted ? 0.8 : player.volume
    setRateNudge(1)
    asRemote(() => player.setPlaying(false))
    unloadAudio()
  }
  theirs = pb
  set({ role: 'remote', drift: null })
  if (pb) mirror(pb)
}

/** Deja de hacer de mando. Con `resume`, la música sigue aquí desde donde iba. */
function leaveRemote(resume: boolean): void {
  const pb = theirs
  theirs = null
  set({ role: null, drift: null })
  const player = usePlayer.getState()
  if (ownVolume !== null) {
    usePlayer.setState({ volume: ownVolume, muted: false })
    player.setVolume(ownVolume)
    ownVolume = null
  }
  if (!pb) return
  const pos = livePos(pb)
  // Sin audio cargado, `seek` guarda dónde empezar y `toggle` carga desde ahí.
  asRemote(() => player.seek(pos))
  usePlayer.setState({ status: 'paused', position: pos })
  if (resume && pb.playing) asRemote(() => usePlayer.getState().toggle())
}

function becomeMember(id: string, name: string, r: Role, controlAll: boolean): void {
  const previous = useConnect.getState().hub
  set({ hub: { id, name, controlAll }, role: r, ...(previous?.id !== id ? { offset: 0 } : {}) })
}

/** Suelta a todos los nuestros (otro pasa a repartir, o se acabó). */
function releaseMembers(except?: string): void {
  for (const id of [...memberInfo.keys()]) {
    if (id === except) continue
    memberInfo.delete(id)
    leavingIds.add(id)
    send({ t: 'stop' }, id)
    window.dezzy.connect.close(id)
  }
  for (const id of [...controllerIds]) {
    if (id === except) continue
    controllerIds.delete(id)
    leavingIds.add(id)
    send({ t: 'stop' }, id)
    window.dezzy.connect.close(id)
  }
  if (hostId && !memberInfo.has(hostId)) hostId = null
  emitMembers()
}

/** Dejamos de seguir a nuestro centro (le avisamos) y seguimos por libre. */
function leaveHub(): void {
  const hub = useConnect.getState().hub
  if (!hub) return
  leavingIds.add(hub.id)
  send({ t: 'stop' }, hub.id)
  window.dezzy.connect.close(hub.id)
  setRateNudge(1)
  set({ hub: null, drift: null, role: null })
}

function endSession(reason: string | null): void {
  pendingSeek = null
  setRateNudge(1)
  if (role() === 'remote') leaveRemote(false)
  memberInfo.clear()
  controllerIds.clear()
  hostId = null
  holdUntil = 0
  set({ role: null, hub: null, drift: null, ...(reason ? { notice: reason } : {}) })
  emitMembers()
}

/**
 * Uno de los nuestros se fue. Si era el anfitrión, otro de los que suenan toma su sitio; si no
 * queda nadie, `resumeHere` decide si la música vuelve aquí.
 */
function removeMember(id: string, resumeHere: boolean, reason: string | null): void {
  if (!memberInfo.delete(id)) return
  if (role() === 'remote' && id === hostId) {
    hostId = null
    const next = memberInfo.keys().next().value as string | undefined
    if (next && theirs) {
      const info = memberInfo.get(next)
      if (info) info.host = true
      hostId = next
      send(takeMessage('there', fresh(theirs), next), next)
    } else {
      memberInfo.clear()
      if (resumeHere) leaveRemote(true)
      else endSession(null)
    }
  }
  if (memberInfo.size === 0 && isCenter()) {
    if (role() === 'remote') leaveRemote(resumeHere)
    set({ role: null })
  }
  emitMembers()
  if (reason) set({ notice: reason })
}

function onPeerLost(id: string, name: string): void {
  const quiet = leavingIds.delete(id)
  controllerIds.delete(id)
  const hub = useConnect.getState().hub
  if (hub?.id === id) {
    endSession(quiet ? null : `Se perdió la conexión con ${name}.`)
    return
  }
  if (!memberInfo.has(id)) return
  const wasHost = id === hostId
  removeMember(
    id,
    false,
    quiet
      ? null
      : wasHost && memberInfo.size <= 1
        ? `Se perdió la conexión con ${name}. Allí la música sigue sonando.`
        : `Se perdió la conexión con ${name}.`,
  )
}

/* ── Mensajes ── */

function onTake(from: string, name: string, message: Extract<ConnectMessage, { t: 'take' }>): void {
  const pb = parsePlayback(message.pb)
  if (!pb) return
  const r = role()
  // Otro pasa a repartir: dejamos de ser centro.
  if (isCenter(r)) {
    if (r === 'remote') leaveRemote(false)
    releaseMembers(from)
    memberInfo.clear()
    hostId = null
    emitMembers()
  }
  // Nos llevaba otro centro: le avisamos de que nos vamos.
  const old = useConnect.getState().hub
  if (old && old.id !== from) {
    leavingIds.add(old.id)
    send({ t: 'stop' }, old.id)
    window.dezzy.connect.close(old.id)
  }
  const all = message.ctl !== 'one'
  if (message.mode === 'both') {
    becomeMember(from, name, 'follower', all)
    const offset = num(message.offset)
    if (offset !== null) set({ offset: Math.max(-500, Math.min(500, Math.round(offset))) })
    set({ drift: null })
    follow(pb)
    return
  }
  becomeMember(from, name, 'host', all)
  set({ drift: null })
  setRateNudge(1)
  const player = usePlayer.getState()
  // Ya sonaba lo mismo (veníamos de «En ambos»): no se vuelve a cargar.
  if (sameTrack(player.queue[player.index], pb.queue[pb.index]) && player.status !== 'error') {
    if (!sameQueue(player.queue, pb.queue)) usePlayer.setState({ queue: pb.queue.map(fromWire), index: pb.index })
    asRemote(() => player.setPlaying(pb.playing))
  } else {
    playFrom(pb)
  }
  broadcast(true)
}

function onMessage(message: ConnectMessage, from: string, name: string): void {
  const r = role()
  const hub = useConnect.getState().hub
  switch (message.t) {
    case 'take':
      onTake(from, name, message)
      return
    case 'state': {
      const pb = parsePlayback(message.pb)
      if (!pb) return
      if (hub && from === hub.id) {
        const all = message.ctl !== 'one'
        if (all !== hub.controlAll) set({ hub: { ...hub, controlAll: all } })
        if (r === 'follower') follow(pb)
      } else if (r === 'remote' && from === hostId) {
        relayState(pb, from)
        if (Date.now() < holdUntil) return
        theirs = pb
        mirror(pb)
      }
      return
    }
    case 'cmd': {
      const cmd = message.cmd
      if (!cmd || typeof cmd !== 'object') return
      if (hub && from === hub.id) {
        if (r === 'host') obey(cmd)
        // El centro sólo nos toca el volumen.
        else if (r === 'follower' && cmd.op === 'vol' && num(cmd.v) !== null) {
          asRemote(() => usePlayer.getState().setVolume(Math.min(1, Math.max(0, cmd.v))))
        }
        return
      }
      if (isCenter(r) && (memberInfo.has(from) || controllerIds.has(from))) {
        // El anfitrión ya manda su estado; los demás piden permiso al centro.
        if (from === hostId || !useConnect.getState().controlAll) return
        if (r === 'leader') obey(cmd)
        else if (hostId) {
          send({ t: 'cmd', cmd }, hostId)
          holdUntil = Date.now() + HOLD_MS
          optimistic(cmd)
        }
        announce(from, name, cmd.op)
        return
      }
      if (r === null) {
        // Nos maneja sin «take» (p. ej. el móvil): hacemos de anfitrión.
        becomeMember(from, name, 'host', true)
        obey(cmd)
      }
      return
    }
    case 'join': {
      const mode = message.mode
      if (mode === 'remote') {
        const pb = localPlayback()
        if (r === null || r === 'host') {
          if (r === null) becomeMember(from, name, 'host', true)
          else if (hub && hub.id !== from) {
            leaveHub()
            becomeMember(from, name, 'host', true)
          }
          if (pb) send(stateMessage(pb), from)
          broadcast(true)
        } else if (r === 'leader') {
          controllerIds.add(from)
          if (pb) send(stateMessage(pb), from)
        }
        return
      }
      if (mode === 'pull') {
        const pb = r === 'remote' ? (theirs ? fresh(theirs) : null) : localPlayback()
        if (!pb) return
        const handoffPb: ConnectPlayback = { ...pb, playing: true }
        send({ t: 'handoff', pb: handoffPb }, from)
        if (hub && hub.id !== from) leaveHub()
        releaseMembers(from)
        memberInfo.clear()
        controllerIds.clear()
        memberInfo.set(from, { host: true, drift: null, volume: null, offset: savedOffset(from), taken: true })
        hostId = from
        becomeRemote(handoffPb)
        emitMembers()
        return
      }
      if (mode === 'follow') {
        const pb = localPlayback()
        if (!pb || r === 'remote' || r === 'host') return
        controllerIds.delete(from)
        const info: MemberInfo = { host: false, drift: null, volume: null, offset: savedOffset(from), taken: true }
        memberInfo.set(from, info)
        if (r !== 'leader') set({ role: 'leader' })
        emitMembers()
        send(takeMessage('both', pb, from), from)
        broadcast(true)
      }
      return
    }
    case 'handoff': {
      const pb = parsePlayback(message.pb)
      if (!pb) return
      if (isCenter(r)) {
        if (r === 'remote') leaveRemote(false)
        releaseMembers(from)
        memberInfo.clear()
        controllerIds.clear()
        hostId = null
        emitMembers()
      }
      if (hub && hub.id !== from) leaveHub()
      becomeMember(from, name, 'host', true)
      set({ drift: null })
      setRateNudge(1)
      playFrom(pb)
      broadcast(true)
      publishNow()
      return
    }
    case 'stop': {
      if (controllerIds.delete(from)) {
        leavingIds.add(from)
        window.dezzy.connect.close(from)
        return
      }
      if (hub && from === hub.id) {
        leavingIds.add(from)
        if (r !== 'remote') asRemote(() => usePlayer.getState().setPlaying(false))
        endSession(null)
        window.dezzy.connect.close(from)
      } else if (memberInfo.has(from)) {
        const wasHost = from === hostId
        leavingIds.add(from)
        removeMember(
          from,
          false,
          wasHost && memberInfo.size <= 1 ? `${name} dejó de compartir. Allí la música sigue sonando.` : null,
        )
        window.dezzy.connect.close(from)
      }
      return
    }
    case 'drift': {
      const info = memberInfo.get(from)
      if (!info) return
      const ms = num(message.ms)
      const vol = num(message.vol)
      info.drift = ms === null ? null : Math.round(ms)
      if (vol !== null) info.volume = Math.min(1, Math.max(0, vol))
      emitMembers()
      return
    }
    case 'offset': {
      const ms = num(message.ms)
      if (r === 'follower' && hub?.id === from && ms !== null) set({ offset: Math.max(-500, Math.min(500, Math.round(ms))) })
      return
    }
    case 'ctrl': {
      if (!hub || from !== hub.id) return
      if (str(message.by, 16) === useConnect.getState().conn.self.id) return
      const text = opText(str(message.op, 20))
      if (text) showToast(`${str(message.name, 60) ?? hub.name} ${text}`)
      return
    }
  }
}

/* ── Acciones del panel ── */

/** Lo que suena ahora en el grupo (aquí o en el anfitrión), al momento. */
function currentPlayback(): ConnectPlayback | null {
  if (role() === 'remote') return theirs ? fresh(theirs) : null
  return localPlayback()
}

async function ensureLink(id: string): Promise<boolean> {
  const state = useConnect.getState()
  if (state.conn.peers.some((p) => p.id === id)) return true
  if (state.busy) return false
  if (memberInfo.size >= MAX_LINKS) {
    set({ notice: `Ya suena en ${MAX_LINKS + 1} dispositivos, el máximo.` })
    return false
  }
  set({ busy: id, notice: null })
  const result = await window.dezzy.connect.open(id)
  set({ busy: null })
  if (!result.ok) {
    set({ notice: result.message })
    return false
  }
  return true
}

export const useConnect = create<ConnectStore>(() => ({
  conn: EMPTY,
  role: null,
  members: [],
  hub: null,
  controlAll: readJson<boolean>(CONTROL_KEY, true),
  drift: null,
  offset: 0,
  busy: null,
  notice: null,
  toast: null,

  init() {
    void window.dezzy.connect.get().then((conn) => conn && set({ conn }))
    const off = window.dezzy.connect.onEvent((event) => {
      if (event.type === 'message') {
        onMessage(event.message, event.from, event.name)
        return
      }
      const before = useConnect.getState().conn.peers
      const conn = event.state
      set({ conn })
      for (const p of before) {
        if (!conn.peers.some((q) => q.id === p.id)) onPeerLost(p.id, p.name)
      }
      if (memberInfo.size) emitMembers()
    })
    setRelay(remoteRelay)
    const offAction = onPlayerAction((action, fromRemote) => {
      if (action.type === 'ready' && pendingSeek) {
        const { pb } = pendingSeek
        pendingSeek = null
        const offset = role() === 'follower' ? useConnect.getState().offset / 1000 : 0
        const player = usePlayer.getState()
        asRemote(() => {
          player.seek(livePos(pb) + offset)
          player.setPlaying(pb.playing)
        })
      }
      if (!fromRemote && (action.type === 'seek' || action.type === 'ready')) broadcast(true)
    })
    const offPlayer = usePlayer.subscribe(() => {
      broadcast()
      publishNow()
    })
    publishNow()
    const timer = window.setInterval(() => {
      tick++
      const r = role()
      if (r === 'leader' || (r === 'host' && tick % 2 === 0)) broadcast(true)
    }, 1000)
    const fast = window.setInterval(() => {
      if (role() === 'remote' && theirs?.playing) {
        usePlayer.setState({ position: Math.min(livePos(theirs), usePlayer.getState().duration || Infinity) })
      }
    }, 250)
    return () => {
      off()
      offAction()
      offPlayer()
      setRelay(null)
      window.clearInterval(timer)
      window.clearInterval(fast)
    }
  },

  search() {
    window.dezzy.connect.search()
  },

  async moveTo(id) {
    if (role() === 'remote' && hostId === id && memberInfo.size === 1) return
    if (!(await ensureLink(id))) return
    const pb = currentPlayback()
    if (useConnect.getState().hub) leaveHub()
    releaseMembers(id)
    const wasRemote = role() === 'remote'
    memberInfo.clear()
    memberInfo.set(id, { host: true, drift: null, volume: null, offset: savedOffset(id), taken: true })
    hostId = id
    emitMembers()
    if (!pb) {
      // Nada que pasar: se hace de mando de lo que suene allí.
      becomeRemote(null)
      send({ t: 'cmd', cmd: { op: 'sync' } }, id)
      return
    }
    send(takeMessage('there', pb, id), id)
    if (wasRemote) {
      theirs = pb
      mirror(pb)
    } else becomeRemote(pb)
  },

  async joinRemote(id) {
    if (role() === 'remote' && hostId === id && memberInfo.size === 1) return
    if (!(await ensureLink(id))) return
    if (useConnect.getState().hub) leaveHub()
    releaseMembers(id)
    memberInfo.clear()
    controllerIds.clear()
    memberInfo.set(id, { host: true, drift: null, volume: null, offset: savedOffset(id), taken: true })
    hostId = id
    emitMembers()
    becomeRemote(null)
    send({ t: 'join', mode: 'remote' }, id)
  },

  async pullFrom(id) {
    if (!(await ensureLink(id))) return
    send({ t: 'join', mode: 'pull' }, id)
  },

  async followDevice(id) {
    if (!(await ensureLink(id))) return
    if (useConnect.getState().hub) leaveHub()
    releaseMembers(id)
    memberInfo.clear()
    controllerIds.clear()
    hostId = null
    emitMembers()
    send({ t: 'join', mode: 'follow' }, id)
  },

  async setPlaying(id, on) {
    if (!on) {
      if (!memberInfo.has(id)) return
      leavingIds.add(id)
      send({ t: 'stop' }, id)
      removeMember(id, true, null)
      window.dezzy.connect.close(id)
      return
    }
    if (memberInfo.has(id)) return
    const remoteHasNow = Boolean(useConnect.getState().conn.devices.find((d) => d.id === id)?.now)
    if (!hasLivePlayback() && remoteHasNow) {
      await useConnect.getState().followDevice(id)
      return
    }
    if (!(await ensureLink(id))) return
    if (useConnect.getState().hub) leaveHub()
    const info: MemberInfo = { host: false, drift: null, volume: null, offset: savedOffset(id), taken: false }
    memberInfo.set(id, info)
    emitMembers()
    const pb = currentPlayback()
    if (role() !== 'remote') set({ role: 'leader' })
    if (pb) {
      info.taken = true
      send(takeMessage('both', pb, id), id)
    }
    broadcast(true)
  },

  setHere(on) {
    const r = role()
    if (on) {
      if (r !== 'remote') return
      const pb = theirs
      leaveRemote(true)
      set({ role: 'leader' })
      hostId = null
      if (!pb) return
      const now = fresh(pb)
      for (const [id, info] of memberInfo) {
        info.host = false
        info.taken = true
        send(takeMessage('both', now, id), id)
      }
      emitMembers()
      return
    }
    if (r !== 'leader') return
    const first = memberInfo.keys().next().value as string | undefined
    const pb = localPlayback()
    if (!first || !pb) return
    const info = memberInfo.get(first)
    if (info) info.host = true
    hostId = first
    send(takeMessage('there', pb, first), first)
    becomeRemote(pb)
    emitMembers()
  },

  async connectTo(id, mode) {
    if (mode === 'there') await useConnect.getState().moveTo(id)
    else await useConnect.getState().setPlaying(id, true)
  },

  bringHere() {
    if (role() !== 'remote') return
    releaseMembers()
    memberInfo.clear()
    hostId = null
    leaveRemote(true)
    emitMembers()
  },

  alsoHere() {
    useConnect.getState().setHere(true)
  },

  stopHere() {
    const r = role()
    if (r === 'leader') useConnect.getState().setHere(false)
    else if (r === 'follower') {
      asRemote(() => usePlayer.getState().setPlaying(false))
      leaveHub()
    }
  },

  dropPeer() {
    const r = role()
    if (r === 'remote') useConnect.getState().bringHere()
    else if (isCenter(r)) {
      releaseMembers()
      memberInfo.clear()
      set({ role: null })
      emitMembers()
    } else useConnect.getState().release()
  },

  release() {
    leaveHub()
    endSession(null)
  },

  forget(id) {
    const offsets = readJson<Record<string, number>>(OFFSET_KEY, {})
    delete offsets[id]
    writeJson(OFFSET_KEY, offsets)
    if (useConnect.getState().conn.peers.some((p) => p.id === id)) leavingIds.add(id)
    if (memberInfo.has(id)) removeMember(id, true, null)
    window.dezzy.connect.forget(id)
  },

  setOffset(id, ms) {
    const value = Math.max(-500, Math.min(500, Math.round(ms)))
    const info = memberInfo.get(id)
    if (info) info.offset = value
    writeJson(OFFSET_KEY, { ...readJson<Record<string, number>>(OFFSET_KEY, {}), [id]: value })
    emitMembers()
    send({ t: 'offset', ms: value }, id)
  },

  setMemberVolume(id, v) {
    const value = Math.min(1, Math.max(0, v))
    const info = memberInfo.get(id)
    if (info) info.volume = value
    emitMembers()
    send({ t: 'cmd', cmd: { op: 'vol', v: value } }, id)
    if (id === hostId && theirs) {
      theirs = { ...theirs, vol: value }
      usePlayer.setState({ volume: value, muted: value === 0 })
    }
  },

  setControlAll(all) {
    set({ controlAll: all })
    writeJson(CONTROL_KEY, all)
    const r = role()
    if (r === 'leader') broadcast(true)
    else if (r === 'remote' && theirs && hostId) relayState(fresh(theirs), hostId)
  },

  clearNotice() {
    set({ notice: null })
  },
}))

/** Texto para la franja y el panel. */
export function describe(): string | null {
  const { role: r, members, hub } = useConnect.getState()
  const names = members.map((m) => m.name).join(', ')
  switch (r) {
    case 'remote':
      return `Sonando en ${names}`
    case 'leader':
      return `Sonando en este ordenador y ${names}`
    case 'follower':
      return hub ? `Sonando a la vez que ${hub.name}` : null
    case 'host':
      return hub ? `Lo controla ${hub.name}` : null
    default:
      return null
  }
}
