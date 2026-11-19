/**
 * Dezzy Connect en la interfaz: decide qué hace este ordenador con el dispositivo conectado.
 *
 * Papeles:
 * - «remote»: suena allí y aquí hacemos de mando. El reproductor local se calla, refleja lo que
 *   manda el otro y le reenvía cada orden.
 * - «host»: suena aquí y el otro nos controla. Mandamos nuestro estado y obedecemos sus órdenes.
 * - «leader» / «follower»: suena en los dos. Quien lo pidió marca el paso; el otro le sigue con el
 *   mismo reloj (salto si se va más de 250 ms, un pelo más rápido o lento si es menos).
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
} from '@shared/connect'
import {
  asRemote,
  audioTime,
  onPlayerAction,
  setRateNudge,
  setRelay,
  unloadAudio,
  usePlayer,
  type RelayOp,
} from './player'

export type Role = 'remote' | 'host' | 'leader' | 'follower'

const REMEMBER_KEY = 'dezzy.connect.remember'
const OFFSET_KEY = 'dezzy.connect.offset'
const QUEUE_WINDOW = 200

interface ConnectStore {
  conn: ConnectState
  role: Role | null
  /** Diferencia medida entre los dos, en ms (sólo «En ambos»). */
  drift: number | null
  /** Volumen del otro en «En ambos». */
  peerVolume: number | null
  /** Ajuste manual de sincronía en ms (positivo: el que sigue va por delante). */
  offset: number
  /** Dispositivo al que se está conectando. */
  busy: string | null
  notice: string | null
  init(): () => void
  search(): void
  connectTo(id: string, mode: ConnectMode, remember?: boolean): Promise<void>
  /** «Este ordenador»: la música vuelve aquí. */
  bringHere(): void
  /** «Sonar también aquí»: de «Sólo allí» a «En ambos». */
  alsoHere(): void
  /** En «En ambos», deja de sonar aquí y el otro sigue solo. */
  stopHere(): void
  /** Quita el otro dispositivo; aquí sigue sonando. */
  dropPeer(): void
  /** El otro nos controlaba: se corta y la música sigue aquí. */
  release(): void
  forget(id: string): void
  setOffset(ms: number): void
  setPeerVolume(v: number): void
  clearNotice(): void
}

const EMPTY: ConnectState = {
  ready: false,
  searching: false,
  self: { id: '', name: 'Este ordenador' },
  devices: [],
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

export function rememberedMode(id: string): ConnectMode | null {
  return readJson<Record<string, ConnectMode>>(REMEMBER_KEY, {})[id] ?? null
}

/* ── Estado interno ── */

const send = (message: ConnectMessage): void => window.dezzy.connect.send(message)

/** Último estado del otro (como mando o como seguidor). */
let theirs: ConnectPlayback | null = null
/** Canción cargada a petición del otro: se coloca en su sitio cuando esté lista. */
let pendingSeek: { pb: ConnectPlayback; until: number } | null = null
/** Volumen de este ordenador antes de hacer de mando. */
let ownVolume: number | null = null
let lastKey = ''
let lastDriftSent = 0
let tick = 0
/** Corte pedido por nosotros: no se avisa como pérdida de conexión. */
let leaving = false

function set(partial: Partial<ConnectStore>): void {
  useConnect.setState(partial)
}

function role(): Role | null {
  return useConnect.getState().role
}

function peerName(): string {
  return useConnect.getState().conn.peer?.name ?? 'el otro dispositivo'
}

/** Carga la cola del otro aquí y salta a su posición en cuanto se pueda. */
function playFrom(pb: ConnectPlayback): void {
  pendingSeek = { pb, until: Date.now() + 20_000 }
  const player = usePlayer.getState()
  asRemote(() => player.playTracks(pb.queue.map(fromWire), pb.index))
}

/** Sigue al otro: misma canción, misma cola, mismo punto. */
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
  if (Date.now() - lastDriftSent > 900) {
    lastDriftSent = Date.now()
    send({ t: 'drift', ms, vol: player.muted ? 0 : player.volume })
  }
}

/** El reproductor local refleja lo que suena allí, sin tocar el audio. */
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

/** Aplica una orden del otro como si la hubiera dado el usuario aquí. */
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
        if (num(cmd.v) !== null) player.setVolume(cmd.v)
        break
      case 'playAt':
        if (num(cmd.index) !== null && player.queue[cmd.index]) player.playAt(cmd.index)
        break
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
    }
  })
  broadcast(true)
}

/** Como anfitrión o líder, cuenta al otro lo que suena aquí. */
function broadcast(force = false): void {
  const r = role()
  if (r !== 'host' && r !== 'leader') return
  const pb = localPlayback()
  if (!pb) return
  const key = `${pb.index}|${pb.playing}|${pb.vol}|${pb.queue.map((t) => t.id || t.title).join(',')}`
  if (!force && key === lastKey) return
  lastKey = key
  send({ t: 'state', pb })
}

/* ── Mando a distancia y seguidor ── */

function sendCmd(cmd: ConnectCommand): void {
  send({ t: 'cmd', cmd })
}

function wireQueue(): { queue: ConnectTrack[]; index: number } {
  const p = usePlayer.getState()
  const from = Math.max(0, p.index - 20)
  return { queue: p.queue.slice(from, from + QUEUE_WINDOW).map(toWire), index: p.index - from }
}

/** Cuando suena allí, cada orden del reproductor local va al otro. */
function remoteRelay(op: RelayOp): boolean {
  const r = role()
  if (r !== 'remote' && r !== 'follower') return false
  switch (op.op) {
    case 'toggle':
      sendCmd({ op: 'toggle' })
      if (r === 'remote' && theirs) {
        theirs = { ...theirs, pos: livePos(theirs), at: Date.now(), playing: !theirs.playing }
        mirror(theirs)
      }
      return true
    case 'next':
    case 'prev':
      sendCmd({ op: op.op })
      return true
    case 'seek':
      sendCmd({ op: 'seek', pos: op.pos })
      if (r === 'remote' && theirs) {
        theirs = { ...theirs, pos: op.pos, at: Date.now() }
        mirror(theirs)
      }
      return true
    case 'vol':
      // En «En ambos» cada uno tiene su volumen.
      if (r === 'follower') return false
      sendCmd({ op: 'vol', v: op.v })
      usePlayer.setState({ volume: op.v, muted: op.v === 0 })
      return true
    case 'playAt':
      sendCmd({ op: 'playAt', index: op.index })
      return true
    case 'load': {
      const from = Math.max(0, op.index - 20)
      const queue = op.tracks.slice(from, from + QUEUE_WINDOW).map(toWire)
      sendCmd({ op: 'load', queue, index: op.index - from })
      return true
    }
    case 'radio':
      sendCmd({ op: 'radio', track: toWire(op.track) })
      return true
    case 'queue':
      sendCmd({ op: 'queue', ...wireQueue() })
      return true
  }
}

/** Pasa a hacer de mando: aquí se calla y se refleja lo de allí. */
function becomeRemote(pb: ConnectPlayback | null): void {
  const player = usePlayer.getState()
  ownVolume ??= player.muted ? 0.8 : player.volume
  setRateNudge(1)
  asRemote(() => player.setPlaying(false))
  unloadAudio()
  theirs = pb
  set({ role: 'remote', drift: null })
  if (pb) mirror(pb)
}

/** Deja de hacer de mando. Con `resume`, la música sigue aquí desde donde iba. */
function leaveRemote(resume: boolean): void {
  const pb = theirs
  theirs = null
  set({ role: null, drift: null, peerVolume: null })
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

function endSession(reason: string | null): void {
  const r = role()
  pendingSeek = null
  setRateNudge(1)
  if (r === 'remote') leaveRemote(false)
  set({ role: null, drift: null, peerVolume: null, notice: reason })
}

function onMessage(message: ConnectMessage): void {
  const r = role()
  switch (message.t) {
    case 'take': {
      const pb = parsePlayback(message.pb)
      if (!pb) return
      if (r === 'remote') leaveRemote(false)
      if (message.mode === 'both') {
        set({ role: 'follower', drift: null })
        follow(pb)
      } else {
        set({ role: 'host', drift: null, peerVolume: null })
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
      return
    }
    case 'state': {
      const pb = parsePlayback(message.pb)
      if (!pb) return
      if (r === 'remote') {
        theirs = pb
        mirror(pb)
      } else if (r === 'follower') {
        theirs = pb
        follow(pb)
      }
      return
    }
    case 'cmd': {
      if (r === 'remote') return
      if (r === 'follower') {
        // El líder sólo nos toca el volumen.
        if (message.cmd?.op === 'vol' && num(message.cmd.v) !== null) {
          asRemote(() => usePlayer.getState().setVolume((message.cmd as { v: number }).v))
        }
        return
      }
      if (r === null) set({ role: 'host' })
      if (message.cmd && typeof message.cmd === 'object') obey(message.cmd)
      return
    }
    case 'stop': {
      leaving = true
      if (r !== 'remote') asRemote(() => usePlayer.getState().setPlaying(false))
      endSession(null)
      window.dezzy.connect.close()
      return
    }
    case 'drift': {
      if (r !== 'leader') return
      const ms = num(message.ms)
      const vol = num(message.vol)
      set({ drift: ms === null ? null : Math.round(ms), ...(vol === null ? {} : { peerVolume: vol }) })
      return
    }
    case 'offset': {
      const ms = num(message.ms)
      if (r === 'follower' && ms !== null) set({ offset: Math.max(-500, Math.min(500, ms)) })
      return
    }
  }
}

export const useConnect = create<ConnectStore>(() => ({
  conn: EMPTY,
  role: null,
  drift: null,
  peerVolume: null,
  offset: 0,
  busy: null,
  notice: null,

  init() {
    void window.dezzy.connect.get().then((conn) => conn && set({ conn }))
    const off = window.dezzy.connect.onEvent((event) => {
      if (event.type === 'message') {
        onMessage(event.message)
        return
      }
      const before = useConnect.getState().conn.peer
      const conn = event.state
      set({ conn })
      if (conn.peer && conn.peer.id !== before?.id) {
        set({ offset: readJson<Record<string, number>>(OFFSET_KEY, {})[conn.peer.id] ?? 0 })
      }
      // Se cerró la conexión.
      if (before && !conn.peer) {
        const r = role()
        const wasLeaving = leaving
        leaving = false
        if (r) {
          endSession(
            wasLeaving
              ? null
              : r === 'remote'
                ? `Se perdió la conexión con ${before.name}. Allí la música sigue sonando.`
                : `Se perdió la conexión con ${before.name}.`,
          )
        }
      }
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
    const offPlayer = usePlayer.subscribe(() => broadcast())
    const timer = window.setInterval(() => {
      tick++
      const r = role()
      if (r === 'leader' || (r === 'host' && tick % 2 === 0)) broadcast(true)
      if (r === 'remote' && theirs?.playing) {
        const pos = Math.min(livePos(theirs), usePlayer.getState().duration || Infinity)
        usePlayer.setState({ position: pos })
      }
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

  async connectTo(id, mode, remember) {
    if (useConnect.getState().busy) return
    if (remember) writeJson(REMEMBER_KEY, { ...readJson<Record<string, ConnectMode>>(REMEMBER_KEY, {}), [id]: mode })
    set({ busy: id, notice: null })
    const result = await window.dezzy.connect.open(id)
    set({ busy: null })
    if (!result.ok) {
      set({ notice: result.message })
      return
    }
    const r = role()
    if (r === 'remote') leaveRemote(mode === 'both')
    const pb = localPlayback()
    if (!pb) {
      // Nada que pasar: queda conectado y se hace de mando de lo que suene allí.
      if (mode === 'there') becomeRemote(null)
      else set({ role: 'leader' })
      return
    }
    send({ t: 'take', mode, pb })
    if (mode === 'there') becomeRemote(pb)
    else {
      set({ role: 'leader', drift: null })
      broadcast(true)
    }
  },

  bringHere() {
    if (role() !== 'remote') return
    leaving = true
    send({ t: 'stop' })
    leaveRemote(true)
    window.dezzy.connect.close()
  },

  alsoHere() {
    if (role() !== 'remote' || !theirs) return
    const pb = theirs
    leaveRemote(true)
    set({ role: 'leader', drift: null })
    send({ t: 'take', mode: 'both', pb: { ...pb, pos: livePos(pb), at: Date.now() } })
  },

  stopHere() {
    const r = role()
    if (r !== 'leader' && r !== 'follower') return
    const pb = localPlayback()
    if (!pb) return
    // El otro pasa a sonar solo y aquí queda el mando.
    send({ t: 'take', mode: 'there', pb })
    becomeRemote(pb)
  },

  dropPeer() {
    const r = role()
    leaving = true
    if (r === 'remote') {
      useConnect.getState().bringHere()
      return
    }
    send({ t: 'stop' })
    endSession(null)
    window.dezzy.connect.close()
  },

  release() {
    leaving = true
    endSession(null)
    window.dezzy.connect.close()
  },

  forget(id) {
    const remembered = readJson<Record<string, ConnectMode>>(REMEMBER_KEY, {})
    delete remembered[id]
    writeJson(REMEMBER_KEY, remembered)
    if (useConnect.getState().conn.peer?.id === id) leaving = true
    window.dezzy.connect.forget(id)
  },

  setOffset(ms) {
    const value = Math.max(-500, Math.min(500, Math.round(ms)))
    set({ offset: value })
    const peer = useConnect.getState().conn.peer
    if (peer) writeJson(OFFSET_KEY, { ...readJson<Record<string, number>>(OFFSET_KEY, {}), [peer.id]: value })
    if (role() === 'leader') send({ t: 'offset', ms: value })
  },

  setPeerVolume(v) {
    const value = Math.min(1, Math.max(0, v))
    set({ peerVolume: value })
    sendCmd({ op: 'vol', v: value })
  },

  clearNotice() {
    set({ notice: null })
  },
}))

/** Texto para la franja y el panel. */
export function describe(roleNow: Role | null, name: string): string | null {
  switch (roleNow) {
    case 'remote':
      return `Sonando en ${name}`
    case 'leader':
    case 'follower':
      return `Sonando en este ordenador y ${name}`
    case 'host':
      return `Lo controla ${name}`
    default:
      return null
  }
}

export { peerName }
