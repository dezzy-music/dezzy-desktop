import { create } from 'zustand'
import { mediaUrl, type StreamInfo, type Track } from '@shared/music'
import { EQ_FREQUENCIES, useDsp } from './dsp'
import { settings, useSettings } from './settings'

export type PlayerStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'error'
export type RepeatMode = 'off' | 'all' | 'one'

const VOLUME_KEY = 'dezzy.player.volume'
const QUEUE_KEY = 'dezzy.player.queue'

function readVolume(): number {
  try {
    const v = Number(localStorage.getItem(VOLUME_KEY))
    return Number.isFinite(v) && v > 0 && v <= 1 ? v : 0.8
  } catch {
    return 0.8
  }
}

function saveVolume(v: number): void {
  try {
    localStorage.setItem(VOLUME_KEY, String(v))
  } catch {
    // Sin almacenamiento: el volumen vuelve al valor por defecto la próxima vez.
  }
}

function shuffled<T>(list: T[]): T[] {
  const out = [...list]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/** Canciones que el usuario metió a mano («Siguiente en la cola»). */
const manual = new WeakSet<Track>()

export function isManual(track: Track): boolean {
  return manual.has(track)
}

export interface SleepTimer {
  /** Hora (ms) a la que se pausa; null si es «al acabar la canción». */
  at: number | null
  endOfTrack: boolean
}

interface PlayerStore {
  queue: Track[]
  /** Orden original mientras el aleatorio está activo. */
  original: Track[] | null
  index: number
  status: PlayerStatus
  error: string | null
  position: number
  duration: number
  volume: number
  muted: boolean
  repeat: RepeatMode
  /** Si la cola es una radio automática, se amplía sola al acabar. */
  radio: boolean
  /** De dónde sale la cola («Desde Para manejar»). */
  source: string | null
  /** Formato de lo que suena, para la etiqueta de calidad. */
  stream: StreamInfo | null
  sleep: SleepTimer | null

  playTracks(tracks: Track[], start?: number, source?: string | null): void
  /** Una canción suelta: suena ya y detrás se añade su radio. */
  playRadio(track: Track): void
  playAt(index: number): void
  toggle(): void
  next(): void
  prev(): void
  seek(seconds: number): void
  setVolume(volume: number): void
  toggleMute(): void
  toggleShuffle(): void
  cycleRepeat(): void
  /** Reproducir o pausar sin alternar (lo usa la sala de «Escuchar juntos»). */
  setPlaying(playing: boolean): void
  playNext(track: Track): void
  addToQueue(track: Track): void
  removeAt(index: number): void
  move(from: number, to: number): void
  clearQueue(): void
  /** Cambia lo que viene después de la canción actual (el DJ al reconducir la sesión). */
  replaceUpcoming(tracks: Track[]): void
  /** Minutos, «al acabar la canción» o null para quitarlo. */
  setSleep(minutes: number | 'end' | null): void
}

/** Lo que hace el usuario con el reproductor; la sala de «Escuchar juntos» lo reenvía. */
export type PlayerAction =
  | { type: 'change_track'; track: Track; queue: Track[] }
  | { type: 'play' | 'pause' | 'seek'; position: number }
  | { type: 'ready'; videoId: string }

const listeners = new Set<(action: PlayerAction, remote: boolean) => void>()
/** Mientras vale true, las acciones vienen de la sala y no se reenvían. */
let remote = false

export function onPlayerAction(listener: (action: PlayerAction, remote: boolean) => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function emit(action: PlayerAction): void {
  for (const l of listeners) l(action, remote)
}

/** Ejecuta una orden que llega de la sala sin volver a mandarla. */
export function asRemote(fn: () => void): void {
  remote = true
  try {
    fn()
  } finally {
    remote = false
  }
}

/** Dezzy Connect: mientras suena en otro dispositivo, las órdenes del usuario van allí. */
export type RelayOp =
  | { op: 'toggle' | 'next' | 'prev' }
  | { op: 'seek'; pos: number }
  | { op: 'vol'; v: number }
  | { op: 'playAt'; index: number }
  | { op: 'load'; tracks: Track[]; index: number; source: string | null }
  | { op: 'radio'; track: Track }
  /** La cola cambió aquí (añadir, quitar, mover, aleatorio). */
  | { op: 'queue' }

let relay: ((op: RelayOp) => boolean) | null = null

/** El que devuelve true se queda la orden y el reproductor local no la ejecuta. */
export function setRelay(fn: ((op: RelayOp) => boolean) | null): void {
  relay = fn
}

function relayed(op: RelayOp): boolean {
  return !remote && relay !== null && relay(op)
}

/**
 * Google Cast: mientras se transmite, este audio sigue llevando la cola pero en silencio
 * (marca cuándo acaba cada canción) y el dispositivo suena. Lo monta store/cast.ts.
 */
export interface CastOutput {
  load(videoId: string, track: Track, at: number, playing: boolean): void
  play(): void
  pause(): void
  seek(seconds: number): void
  volume(level: number): void
}

let castOut: CastOutput | null = null

export function setCastOutput(out: CastOutput | null): void {
  castOut = out
  applyOutput()
  if (!out) return
  const track = currentTrack(usePlayer.getState())
  if (track?.videoId && audio.src) out.load(track.videoId, track, audio.currentTime, !audio.paused)
}

/** El reloj del dispositivo manda: si el audio local se ha ido más de 1,5 s, se recoloca. */
export function followCast(seconds: number): void {
  if (!castOut || !audio.src || !Number.isFinite(seconds)) return
  if (Math.abs(audio.currentTime - seconds) > 1.5) audio.currentTime = Math.max(0, seconds)
}

const audio = new Audio()

/** ¿Hay audio cargado? (La cola recuperada al abrir aún no lo tiene.) */
export function audioLoaded(): boolean {
  return !!audio.src
}
audio.preload = 'auto'
/** Velocidad base: Dezzy Connect la toca un pelo para seguir a otro dispositivo. */
let rate = 1

export function setRateNudge(value: number): void {
  // Zona muerta ±0.005 y límite ±1 % para evitar fluctuaciones de tono.
  const clamped = Math.min(1.01, Math.max(0.99, value))
  rate = Math.abs(clamped - 1) < 0.005 ? 1 : clamped
  audio.preservesPitch = rate === 1
  if (Math.abs(audio.playbackRate - rate) > 0.0001 && audio.playbackRate < 2) audio.playbackRate = rate
}
// El audio puede pasar por Web Audio (DSP, EQ, saltar silencio); el esquema de medios responde con CORS.
audio.crossOrigin = 'anonymous'

/* ── Salida: volumen, normalización, dispositivo y Web Audio DSP ── */

let normGain = 1
let normRampTimer: number | null = null
/** Fundido entre canciones: 0–1, multiplica el volumen. */
let fadeGain = 1
/** Música más baja mientras habla el DJ: 0–1, multiplica el volumen. */
let duckGain = 1
let duckTimer: number | null = null

interface DspGraph {
  ctx: AudioContext
  gain: GainNode
  analyser: AnalyserNode
  eqFilters: BiquadFilterNode[]
  bassFilter: BiquadFilterNode
  muffledFilter: BiquadFilterNode
  dryGain: GainNode
  wetGain: GainNode
  outGain: GainNode
  limiter: DynamicsCompressorNode
  vocalSplitter: ChannelSplitterNode
  vocalMerger: ChannelMergerNode
  vocalLGainL: GainNode
  vocalRGainL: GainNode
  vocalLGainR: GainNode
  vocalRGainR: GainNode
}

let graph: DspGraph | null = null

function buildImpulseResponse(ctx: AudioContext, seconds = 1.6, decay = 2.6): AudioBuffer {
  const rateHz = ctx.sampleRate
  const length = Math.max(1, Math.floor(rateHz * seconds))
  const buffer = ctx.createBuffer(2, length, rateHz)
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch)
    for (let i = 0; i < length; i++) {
      const env = Math.pow(1 - i / length, decay)
      data[i] = (Math.random() * 2 - 1) * env * 0.45
    }
  }
  return buffer
}

function applyDspParams(): void {
  if (!graph) return
  const d = useDsp.getState()
  const now = graph.ctx.currentTime

  // 1. Ecualizador paramétrico de 10 bandas
  graph.eqFilters.forEach((f, i) => {
    const target = d.eqEnabled ? (d.bands[i] ?? 0) : 0
    f.gain.setTargetAtTime(target, now, 0.02)
  })

  // 2. Bass Boost (65 Hz)
  graph.bassFilter.gain.setTargetAtTime(d.bassBoost * 8, now, 0.02)

  // 3. Atmósfera: Muffled Low-Pass + Reverb
  const cutoff = d.muffledAmount < 0.01 ? 20_000 : 20_000 * Math.pow(360 / 20_000, d.muffledAmount)
  graph.muffledFilter.frequency.setTargetAtTime(cutoff, now, 0.03)
  graph.dryGain.gain.setTargetAtTime(1 - d.reverbMix * 0.42, now, 0.03)
  graph.wetGain.gain.setTargetAtTime(d.reverbMix * 0.85, now, 0.03)

  // 4. Modo Vocal (M/S simple en WebAudio: Karaoke cancela centro L-R; Acapella enfatiza centro L+R)
  if (d.vocalMix <= -0.3) {
    // Karaoke: L_out = L - R, R_out = R - L
    graph.vocalLGainL.gain.setTargetAtTime(0.9, now, 0.02)
    graph.vocalRGainL.gain.setTargetAtTime(-0.9, now, 0.02)
    graph.vocalLGainR.gain.setTargetAtTime(-0.9, now, 0.02)
    graph.vocalRGainR.gain.setTargetAtTime(0.9, now, 0.02)
  } else if (d.vocalMix >= 0.3) {
    // Acapella: mono center (L + R) * 0.55
    graph.vocalLGainL.gain.setTargetAtTime(0.55, now, 0.02)
    graph.vocalRGainL.gain.setTargetAtTime(0.55, now, 0.02)
    graph.vocalLGainR.gain.setTargetAtTime(0.55, now, 0.02)
    graph.vocalRGainR.gain.setTargetAtTime(0.55, now, 0.02)
  } else {
    // Normal estéreo
    graph.vocalLGainL.gain.setTargetAtTime(1, now, 0.02)
    graph.vocalRGainL.gain.setTargetAtTime(0, now, 0.02)
    graph.vocalLGainR.gain.setTargetAtTime(0, now, 0.02)
    graph.vocalRGainR.gain.setTargetAtTime(1, now, 0.02)
  }

  // 5. Ganancia de salida + Limitador Anti-Clip
  graph.outGain.gain.setTargetAtTime(Math.pow(10, d.outputGainDb / 20), now, 0.02)
  graph.limiter.threshold.setTargetAtTime(d.limiterEnabled ? -1.5 : 0, now, 0.02)
  graph.limiter.ratio.setTargetAtTime(d.limiterEnabled ? 20 : 1, now, 0.02)
}

function buildGraph() {
  if (graph) return graph
  try {
    const ctx = new AudioContext()
    const source = ctx.createMediaElementSource(audio)

    const eqFilters = EQ_FREQUENCIES.map((freq, idx) => {
      const f = ctx.createBiquadFilter()
      f.type = idx === 0 ? 'lowshelf' : idx === EQ_FREQUENCIES.length - 1 ? 'highshelf' : 'peaking'
      f.frequency.value = freq
      f.Q.value = 0.707
      return f
    })

    const bassFilter = ctx.createBiquadFilter()
    bassFilter.type = 'lowshelf'
    bassFilter.frequency.value = 65

    const muffledFilter = ctx.createBiquadFilter()
    muffledFilter.type = 'lowpass'
    muffledFilter.frequency.value = 20_000
    muffledFilter.Q.value = 0.707

    const convolver = ctx.createConvolver()
    convolver.buffer = buildImpulseResponse(ctx)
    const dryGain = ctx.createGain()
    const wetGain = ctx.createGain()
    const atmSum = ctx.createGain()

    const vocalSplitter = ctx.createChannelSplitter(2)
    const vocalMerger = ctx.createChannelMerger(2)
    const vocalLGainL = ctx.createGain()
    const vocalRGainL = ctx.createGain()
    const vocalLGainR = ctx.createGain()
    const vocalRGainR = ctx.createGain()

    const outGain = ctx.createGain()
    const limiter = ctx.createDynamicsCompressor()
    limiter.knee.value = 2
    limiter.attack.value = 0.002
    limiter.release.value = 0.08

    const gain = ctx.createGain()
    const analyser = ctx.createAnalyser()
    analyser.fftSize = 1024

    // Cadena: source -> EQ[0..9] -> bass -> muffled -> (dry/wet) -> vocal M/S -> outGain -> limiter -> gain -> destination
    let head: AudioNode = source
    for (const f of eqFilters) {
      head.connect(f)
      head = f
    }
    head.connect(bassFilter)
    bassFilter.connect(muffledFilter)

    muffledFilter.connect(dryGain)
    dryGain.connect(atmSum)
    muffledFilter.connect(convolver)
    convolver.connect(wetGain)
    wetGain.connect(atmSum)

    atmSum.connect(vocalSplitter)
    vocalSplitter.connect(vocalLGainL, 0)
    vocalSplitter.connect(vocalRGainL, 1)
    vocalSplitter.connect(vocalLGainR, 0)
    vocalSplitter.connect(vocalRGainR, 1)
    vocalLGainL.connect(vocalMerger, 0, 0)
    vocalRGainL.connect(vocalMerger, 0, 0)
    vocalLGainR.connect(vocalMerger, 0, 1)
    vocalRGainR.connect(vocalMerger, 0, 1)

    vocalMerger.connect(outGain)
    outGain.connect(limiter)
    limiter.connect(gain)
    gain.connect(ctx.destination)
    gain.connect(analyser)

    graph = {
      ctx,
      gain,
      analyser,
      eqFilters,
      bassFilter,
      muffledFilter,
      dryGain,
      wetGain,
      outGain,
      limiter,
      vocalSplitter,
      vocalMerger,
      vocalLGainL,
      vocalRGainL,
      vocalLGainR,
      vocalRGainR,
    }
    applyDspParams()
    applySink()
    return graph
  } catch (error) {
    console.warn('[player] Web Audio no disponible', error)
    return null
  }
}

useDsp.subscribe(() => {
  if (!graph) {
    const d = useDsp.getState()
    if (d.eqEnabled || d.bassBoost > 0 || d.muffledAmount > 0 || d.reverbMix > 0 || Math.abs(d.vocalMix) > 0.1 || Math.abs(d.outputGainDb) > 0.1) {
      const built = buildGraph()
      if (built?.ctx.state === 'suspended') void built.ctx.resume().catch(() => undefined)
      applyOutput()
    }
  } else {
    applyDspParams()
  }
})

/** Reducción actual del limitador anti-clip en dB (positiva). */
export function getLimiterReductionDb(): number {
  return graph ? Math.max(0, -graph.limiter.reduction) : 0
}

function applyOutput(): void {
  if (castOut) {
    // Suena en la tele: aquí, silencio.
    if (graph) graph.gain.gain.value = 0
    audio.muted = true
    return
  }
  const { volume, muted } = usePlayer.getState()
  const level = Math.min(1, volume * normGain) * fadeGain * duckGain
  if (graph) {
    audio.volume = 1
    graph.gain.gain.value = muted ? 0 : level
  } else {
    audio.volume = level
  }
  audio.muted = muted
}

/** Baja (o devuelve) la música poco a poco, para que se oiga al DJ. */
export function duckMusic(on: boolean): void {
  const target = on ? 0.25 : 1
  if (duckTimer !== null) window.clearInterval(duckTimer)
  duckTimer = window.setInterval(() => {
    duckGain += (target - duckGain) * 0.35
    if (Math.abs(target - duckGain) < 0.02) {
      duckGain = target
      if (duckTimer !== null) window.clearInterval(duckTimer)
      duckTimer = null
    }
    applyOutput()
  }, 40)
}

/** Analizador del audio para el visualizador; monta Web Audio si aún no estaba. */
export function getAnalyser(): AnalyserNode | null {
  buildGraph()
  if (graph?.ctx.state === 'suspended') void graph.ctx.resume().catch(() => undefined)
  applyOutput()
  return graph?.analyser ?? null
}

function applySink(): void {
  const id = settings().sinkId
  const target = (graph?.ctx ?? audio) as unknown as { setSinkId?(id: string): Promise<void> }
  target.setSinkId?.(id).catch(() => {
    // El dispositivo ya no existe: se queda el predeterminado.
  })
}

function setNormGainSmooth(target: number, token: number): void {
  if (normRampTimer !== null) {
    window.clearInterval(normRampTimer)
    normRampTimer = null
  }
  const clamped = Math.min(1, Math.max(0.2, target))
  if (Math.abs(clamped - normGain) <= 0.02) {
    normGain = clamped
    applyOutput()
    return
  }
  const start = normGain
  let step = 0
  const steps = 10
  normRampTimer = window.setInterval(() => {
    if (token !== loadToken) {
      if (normRampTimer !== null) window.clearInterval(normRampTimer)
      normRampTimer = null
      return
    }
    step++
    normGain = start + ((clamped - start) * step) / steps
    applyOutput()
    if (step >= steps) {
      normGain = clamped
      if (normRampTimer !== null) window.clearInterval(normRampTimer)
      normRampTimer = null
    }
  }, 25)
}

function gainFor(info: StreamInfo | null): number {
  if (!settings().normalize || info?.loudnessDb == null) return 1
  // Sólo se baja lo que suena más fuerte que la referencia; subir saturaría.
  return Math.min(1, Math.max(0.2, 10 ** (-info.loudnessDb / 20)))
}

/* ── Cola persistente ── */

interface SavedQueue {
  queue: Track[]
  index: number
  position: number
  source: string | null
  manual: number[]
}

function readSaved(): SavedQueue | null {
  if (!settings().persistentQueue) return null
  try {
    const raw = JSON.parse(localStorage.getItem(QUEUE_KEY) ?? 'null') as SavedQueue | null
    if (!raw || !Array.isArray(raw.queue) || !raw.queue.length) return null
    const index = Math.min(Math.max(0, raw.index | 0), raw.queue.length - 1)
    for (const i of raw.manual ?? []) if (raw.queue[i]) manual.add(raw.queue[i])
    return { ...raw, index, position: Number(raw.position) || 0 }
  } catch {
    return null
  }
}

let lastSave = 0
function saveQueue(force = false): void {
  const now = Date.now()
  if (!force && now - lastSave < 4000) return
  lastSave = now
  try {
    if (!settings().persistentQueue) {
      localStorage.removeItem(QUEUE_KEY)
      return
    }
    const { queue, index, position, source } = usePlayer.getState()
    // Se guarda un tramo alrededor de lo que suena para no llenar el almacenamiento.
    const from = Math.max(0, index - 20)
    const slice = queue.slice(from, from + 300)
    const saved: SavedQueue = {
      queue: slice,
      index: index - from,
      position,
      source,
      manual: slice.flatMap((t, i) => (manual.has(t) ? [i] : [])),
    }
    localStorage.setItem(QUEUE_KEY, JSON.stringify(saved))
  } catch {
    // Sin almacenamiento: la cola no se recupera al volver a abrir.
  }
}

const saved = readSaved()
/** Posición a la que volver cuando se pulsa reproducir tras recuperar la cola. */
let resumeAt: number | null = saved?.position ?? null

/** Evita que una resolución lenta pise a una canción elegida después. */
let loadToken = 0
/** Si una canción no empieza en este tiempo, se reintenta una vez desde cero y luego se salta. */
const LOAD_WATCH_MS = 15_000
let loadWatch: ReturnType<typeof setTimeout> | null = null
/** Token de la carga cuya fuente cambió el vigilante (su play() anterior acaba en AbortError). */
let reloaded = 0

/** Tiempo escuchado de verdad de la canción actual (para Estadísticas). */
let listenTrack: Track | null = null
let listenSecs = 0
let listenLast = 0

/** Segundos de audio ya descargados por delante de la posición actual. */
function bufferedAhead(): number {
  const t = audio.currentTime
  for (let i = 0; i < audio.buffered.length; i++) {
    if (audio.buffered.start(i) <= t && t <= audio.buffered.end(i)) return Math.round(audio.buffered.end(i) - t)
  }
  return 0
}

function flushListen(): void {
  if (listenTrack && listenSecs >= 5) window.dezzy.history.listen(listenTrack, listenSecs)
  listenSecs = 0
}

export const usePlayer = create<PlayerStore>((set, get) => {
  async function load(index: number, startAt = 0): Promise<void> {
    const { queue } = get()
    const track = queue[index]
    if (!track) return
    const token = ++loadToken
    flushListen()
    listenTrack = null
    resumeAt = null
    if (normRampTimer !== null) {
      window.clearInterval(normRampTimer)
      normRampTimer = null
    }
    normGain = 1
    applyOutput()
    set({ index, status: 'loading', error: null, position: startAt, duration: track.duration ?? 0, stream: null })
    updateMediaSession(track)
    emit({ type: 'change_track', track, queue: queue.slice(index + 1, index + 51) })
    saveQueue(true)
    const fromRoom = remote
    const startedAt = performance.now()
    console.info(`[player] cargando «${track.title}» · ${track.artists} (${track.videoId ?? 'sin id, se empareja'}) #${index + 1}/${queue.length}${startAt > 0 ? ` desde ${Math.round(startAt)} s` : ''}`)

    let videoId = track.videoId
    if (!videoId) {
      videoId = await window.dezzy.music.match(track).catch((error) => {
        console.warn('[player] falló el emparejamiento', track.title, error)
        return null
      })
      if (token !== loadToken) return
      console.info(`[player] emparejada «${track.title}» → ${videoId ?? 'nada'} en ${Math.round(performance.now() - startedAt)} ms`)
      if (!videoId) {
        set({ status: 'error', error: `No encontré «${track.title}» para reproducir` })
        skipAfterError(token)
        return
      }
      // Se guarda el emparejamiento para no repetir la búsqueda.
      const updated = [...get().queue]
      const matched = { ...track, videoId }
      if (manual.has(track)) manual.add(matched)
      updated[index] = matched
      set({ queue: updated })
    }

    audio.playbackRate = rate
    audio.src = mediaUrl(videoId)
    if (startAt > 0) audio.currentTime = startAt
    watchLoad(token, videoId, startAt)
    for (;;) {
      try {
        // Sin await: si Chromium no deja reanudar el contexto, el audio no debe quedarse esperando.
        if (graph?.ctx.state === 'suspended') void graph.ctx.resume().catch(() => undefined)
        await audio.play()
        break
      } catch (error) {
        if (token !== loadToken) return
        if ((error as DOMException)?.name === 'AbortError') {
          // El vigilante cambió la fuente para reintentar: se espera al nuevo intento.
          if (reloaded === token) {
            reloaded = 0
            continue
          }
          // Otra canción interrumpió esta; no es un fallo.
          return
        }
        console.error('[player] play() falló', videoId, `${(error as Error)?.name ?? ''}: ${(error as Error)?.message ?? String(error)}`)
        set({ status: 'error', error: 'No se pudo reproducir esta canción' })
        skipAfterError(token)
        return
      }
    }
    console.info(`[player] suena ${videoId} en ${Math.round(performance.now() - startedAt)} ms`)
    if (token === loadToken && loadWatch) {
      clearTimeout(loadWatch)
      loadWatch = null
    }
    window.dezzy.history.record({ ...track, videoId })
    listenTrack = { ...track, videoId }
    listenSecs = 0
    listenLast = audio.currentTime
    castOut?.load(videoId, { ...track, videoId }, audio.currentTime, true)
    remote = fromRoom
    emit({ type: 'ready', videoId })
    remote = false
    prefetchNext()
    if (get().radio && index >= get().queue.length - 2) void extendRadio()
    const info = await window.dezzy.music.streamInfo(videoId).catch(() => null)
    if (token !== loadToken) return
    if (info) console.info(`[player] formato ${info.codec} ${info.kbps} kbps${info.loudnessDb !== null ? ` · ${info.loudnessDb} dB` : ''}`)
    set({ stream: info })
    setNormGainSmooth(gainFor(info), token)
  }

  /**
   * Vigilante de arranque: antes, si la petición de audio se colgaba, la canción se quedaba
   * cargando para siempre. Ahora, a los 15 s se pide otra vez (el proceso principal ya soltó
   * la petición colgada) y, si tampoco llega, se marca el fallo y se pasa a la siguiente.
   */
  function watchLoad(token: number, videoId: string, startAt: number, retried = false): void {
    if (loadWatch) clearTimeout(loadWatch)
    loadWatch = setTimeout(() => {
      loadWatch = null
      if (token !== loadToken || get().status !== 'loading' || audio.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) return
      if (!retried) {
        console.warn('[player] la canción no arrancó; se reintenta', videoId)
        reloaded = token
        audio.src = `${mediaUrl(videoId)}?retry=${Date.now()}`
        if (startAt > 0) audio.currentTime = startAt
        watchLoad(token, videoId, startAt, true)
        return
      }
      reloaded = 0
      console.error('[player] la canción no arrancó tras reintentar; se da por fallida', videoId)
      audio.removeAttribute('src')
      audio.load()
      set({ status: 'error', error: 'La canción no terminó de cargar' })
      skipAfterError(token)
    }, LOAD_WATCH_MS)
  }

  function skipAfterError(token: number): void {
    if (!settings().autoSkip) return
    setTimeout(() => {
      if (token !== loadToken) return
      const { index, queue } = get()
      if (index < queue.length - 1) {
        console.warn('[player] se salta a la siguiente por el error')
        void load(index + 1)
      }
    }, 1500)
  }

  function prefetchNext(): void {
    const { queue, index } = get()
    // Las dos siguientes: si se salta una, la otra ya está lista.
    for (const next of queue.slice(index + 1, index + 3)) {
      if (next?.videoId) window.dezzy.music.prefetch(next.videoId)
    }
  }

  async function extendRadio(): Promise<void> {
    const { queue } = get()
    const last = queue[queue.length - 1]
    if (!last?.videoId) return
    const more = await window.dezzy.music.upNext(last.videoId).catch(() => [] as Track[])
    const known = new Set(get().queue.map((t) => t.videoId))
    const fresh = more.filter((t) => t.videoId && !known.has(t.videoId))
    if (fresh.length) set({ queue: [...get().queue, ...fresh] })
  }

  /** Inserta en la cola sin mover lo que suena; con aleatorio, también al final del orden original. */
  function insert(track: Track, at: number): void {
    const item = { ...track }
    manual.add(item)
    const { queue, original, index } = get()
    if (index < 0 || !queue.length) {
      set({ queue: [item], original: null, radio: false, source: null })
      void load(0)
      return
    }
    const next = [...queue]
    next.splice(at, 0, item)
    set({ queue: next, original: original ? [...original, item] : null })
    saveQueue(true)
    if (at === index + 1) prefetchNext()
    if (!remote) relay?.({ op: 'queue' })
  }

  audio.addEventListener('playing', () => {
    set({ status: 'playing', error: null })
    castOut?.play()
  })
  audio.addEventListener('pause', () => {
    castOut?.pause()
    // También al pausar mientras carga; si no, el spinner se queda para siempre.
    const { status } = get()
    if (status === 'playing' || status === 'loading') set({ status: 'paused' })
    saveQueue(true)
  })
  audio.addEventListener('waiting', () => {
    console.debug(`[player] esperando datos en ${Math.round(audio.currentTime)} s (búfer ${bufferedAhead()} s)`)
    set({ status: 'loading' })
  })
  audio.addEventListener('stalled', () => {
    if (audio.src) console.warn(`[player] la red se ha parado en ${Math.round(audio.currentTime)} s`)
  })
  audio.addEventListener('timeupdate', () => {
    // Sólo cuenta el avance normal: los saltos con la barra no son tiempo escuchado.
    const delta = audio.currentTime - listenLast
    if (listenTrack && !audio.paused && delta > 0 && delta < 2) listenSecs += delta
    listenLast = audio.currentTime
    set({ position: audio.currentTime })
    saveQueue()
    const { sleep } = get()
    if (sleep?.at && Date.now() >= sleep.at) {
      audio.pause()
      set({ sleep: null, status: 'paused' })
    }
  })
  audio.addEventListener('durationchange', () => {
    if (Number.isFinite(audio.duration)) set({ duration: audio.duration })
  })
  audio.addEventListener('error', () => {
    if (!audio.src) return
    const err = audio.error
    console.error(`[player] error del audio: código ${err?.code ?? '?'}${err?.message ? ` · ${err.message}` : ''}`, audio.src.replace(/\?.*$/, ''))
    set({ status: 'error', error: 'No llegó el audio de esta canción' })
    skipAfterError(loadToken)
  })
  audio.addEventListener('ended', () => {
    flushListen()
    listenLast = 0
    const { repeat, index, queue, sleep } = get()
    if (sleep?.endOfTrack) {
      set({ sleep: null, status: 'paused', position: 0 })
      return
    }
    if (repeat === 'one') {
      audio.currentTime = 0
      castOut?.seek(0)
      void audio.play()
    } else if (index < queue.length - 1) {
      void load(index + 1)
    } else if (repeat === 'all' && queue.length) {
      void load(0)
    } else {
      set({ status: 'paused', position: 0 })
    }
  })

  return {
    queue: saved?.queue ?? [],
    original: null,
    index: saved ? saved.index : -1,
    status: saved ? 'paused' : 'idle',
    error: null,
    position: saved?.position ?? 0,
    duration: saved?.queue[saved.index]?.duration ?? 0,
    volume: readVolume(),
    muted: false,
    repeat: 'off',
    radio: false,
    source: saved?.source ?? null,
    stream: null,
    sleep: null,

    playTracks(tracks, start = 0, source = null) {
      if (!tracks.length) return
      if (relayed({ op: 'load', tracks, index: Math.min(Math.max(start, 0), tracks.length - 1), source })) return
      set({ queue: tracks, original: null, radio: false, source })
      void load(Math.min(Math.max(start, 0), tracks.length - 1))
    },

    playRadio(track) {
      if (relayed({ op: 'radio', track })) return
      set({ queue: [track], original: null, radio: true, source: `Radio de ${track.title}` })
      void load(0).then(() => extendRadio())
    },

    playAt(index) {
      if (relayed({ op: 'playAt', index })) return
      void load(index)
    },

    toggle() {
      const { status, index, queue } = get()
      if (index < 0 || !queue.length) return
      if (relayed({ op: 'toggle' })) return
      // Cola recuperada al abrir: todavía no hay audio cargado.
      if (!audio.src) {
        void load(index, resumeAt ?? 0)
        return
      }
      if (status === 'playing' || status === 'loading') audio.pause()
      else if (status === 'error') void load(index)
      else {
        if (graph?.ctx.state === 'suspended') void graph.ctx.resume()
        void audio.play().catch(() => undefined)
      }
      if (status === 'playing') set({ status: 'paused' })
      const playing = status === 'playing' || status === 'loading'
      emit({ type: playing ? 'pause' : 'play', position: audio.currentTime })
    },

    setPlaying(playing) {
      const { index, queue } = get()
      if (index < 0 || !queue.length) return
      // Cola recuperada al abrir: sin audio, play() no hace nada y se quedaba «cargando».
      if (playing && !audio.src) {
        void load(index, resumeAt ?? get().position)
        return
      }
      if (playing) void audio.play().catch(() => undefined)
      else {
        audio.pause()
        set({ status: 'paused' })
      }
    },

    next() {
      if (relayed({ op: 'next' })) return
      const { index, queue, repeat } = get()
      if (index < queue.length - 1) void load(index + 1)
      else if (repeat === 'all' && queue.length) void load(0)
    },

    prev() {
      if (relayed({ op: 'prev' })) return
      const { index } = get()
      // Como en cualquier reproductor: si ya lleva un rato, vuelve al principio.
      if (audio.currentTime > 3 || index <= 0) {
        audio.currentTime = 0
        castOut?.seek(0)
        return
      }
      void load(index - 1)
    },

    seek(seconds) {
      if (!Number.isFinite(seconds)) return
      if (relayed({ op: 'seek', pos: Math.max(0, seconds) })) return
      if (!audio.src) {
        resumeAt = Math.max(0, seconds)
        set({ position: resumeAt })
        return
      }
      audio.currentTime = Math.max(0, seconds)
      set({ position: audio.currentTime })
      castOut?.seek(audio.currentTime)
      emit({ type: 'seek', position: audio.currentTime })
    },

    setVolume(volume) {
      const v = Math.min(1, Math.max(0, volume))
      if (relayed({ op: 'vol', v })) return
      saveVolume(v || 0.8)
      set({ volume: v, muted: v === 0 })
      castOut?.volume(v)
      applyOutput()
    },

    toggleMute() {
      set({ muted: !get().muted })
      castOut?.volume(get().muted ? 0 : get().volume)
      applyOutput()
    },

    toggleShuffle() {
      const { original, queue, index } = get()
      const current = queue[index]
      if (original) {
        const back = original.findIndex((t) => t === current)
        set({ queue: original, original: null, index: back >= 0 ? back : 0 })
      } else if (current) {
        const rest = queue.filter((_, i) => i !== index)
        set({ original: queue, queue: [current, ...shuffled(rest)], index: 0 })
      }
      prefetchNext()
      if (!remote) relay?.({ op: 'queue' })
    },

    cycleRepeat() {
      const order: RepeatMode[] = ['off', 'all', 'one']
      set({ repeat: order[(order.indexOf(get().repeat) + 1) % order.length] })
    },

    playNext(track) {
      insert(track, get().index + 1)
    },

    addToQueue(track) {
      // Detrás de lo que ya se añadió a mano, delante del resto.
      const { queue, index } = get()
      let at = index + 1
      while (at < queue.length && manual.has(queue[at])) at++
      insert(track, at)
    },

    removeAt(i) {
      const { queue, index, original } = get()
      if (i === index || !queue[i]) return
      const gone = queue[i]
      set({
        queue: queue.filter((_, k) => k !== i),
        index: i < index ? index - 1 : index,
        original: original ? original.filter((t) => t !== gone) : null,
      })
      saveQueue(true)
      if (i === index + 1) prefetchNext()
      if (!remote) relay?.({ op: 'queue' })
    },

    move(from, to) {
      const { queue, index } = get()
      if (from === to || !queue[from] || to < 0 || to >= queue.length) return
      const next = [...queue]
      const [item] = next.splice(from, 1)
      next.splice(to, 0, item)
      let newIndex = index
      if (from === index) newIndex = to
      else if (from < index && to >= index) newIndex = index - 1
      else if (from > index && to <= index) newIndex = index + 1
      set({ queue: next, index: newIndex })
      saveQueue(true)
      prefetchNext()
      if (!remote) relay?.({ op: 'queue' })
    },

    clearQueue() {
      const { queue, index } = get()
      const current = queue[index]
      if (!current) {
        set({ queue: [], index: -1, original: null, radio: false, source: null, status: 'idle' })
      } else {
        set({ queue: [current], index: 0, original: null, radio: false })
      }
      saveQueue(true)
      if (!remote) relay?.({ op: 'queue' })
    },

    replaceUpcoming(tracks) {
      const { queue, index } = get()
      if (index < 0 || !queue[index]) return
      set({ queue: [...queue.slice(0, index + 1), ...tracks], original: null, radio: false })
      saveQueue(true)
      if (!remote) relay?.({ op: 'queue' })
    },

    setSleep(minutes) {
      if (minutes === null) set({ sleep: null })
      else if (minutes === 'end') set({ sleep: { at: null, endOfTrack: true } })
      else set({ sleep: { at: Date.now() + minutes * 60_000, endOfTrack: false } })
    },
  }
})

applyOutput()
applySink()
if (settings().skipSilence) buildGraph()

useSettings.subscribe((s, prev) => {
  if (s.sinkId !== prev.sinkId) applySink()
  if (s.skipSilence && !prev.skipSilence) buildGraph()
  if (s.normalize !== prev.normalize) {
    normGain = gainFor(usePlayer.getState().stream)
    applyOutput()
  }
  if (s.persistentQueue !== prev.persistentQueue) saveQueue(true)
})

/* ── Saltar silencio: acelera los silencios del principio y pasa de canción en los del final ── */
{
  const buf = new Float32Array(1024)
  let silentFor = 0
  setInterval(() => {
    const p = usePlayer.getState()
    if (!graph || !settings().skipSilence || p.status !== 'playing' || audio.paused) {
      if (audio.playbackRate !== rate) audio.playbackRate = rate
      silentFor = 0
      return
    }
    graph.analyser.getFloatTimeDomainData(buf)
    let sum = 0
    for (const v of buf) sum += v * v
    const silent = Math.sqrt(sum / buf.length) < 0.003
    const pos = audio.currentTime
    const left = (audio.duration || p.duration) - pos
    silentFor = silent ? silentFor + 150 : 0
    if (silent && pos >= 0.8 && pos < 30 && silentFor >= 600) audio.playbackRate = 4
    else if (audio.playbackRate !== rate) audio.playbackRate = rate
    if (silentFor >= 1500 && left > 0 && left < 30 && p.repeat !== 'one') {
      silentFor = 0
      p.next()
    }
  }, 150)
}

/* ── Fundido: baja al final de cada canción y sube al principio de la siguiente ── */
setInterval(() => {
  const p = usePlayer.getState()
  const cf = settings().crossfade
  let next = 1
  // Con Dezzy Connect (sonando en dos sitios a la vez) no hay fundido: rompería la sincronía.
  if (cf > 0 && relay === null && p.status === 'playing' && p.repeat !== 'one') {
    const duration = audio.duration || p.duration
    const pos = audio.currentTime
    const left = duration - pos
    if (duration > cf * 3 && left < cf) next = Math.max(0, left / cf)
    else if (pos < cf / 2) next = Math.min(1, pos / (cf / 2))
  }
  if (Math.abs(next - fadeGain) > 0.005) {
    fadeGain = next
    applyOutput()
  }
}, 80)

window.addEventListener('beforeunload', () => {
  flushListen()
  saveQueue(true)
})

/** Teclas multimedia y control desde Windows/macOS. */
function updateMediaSession(track: Track): void {
  if (!('mediaSession' in navigator)) return
  navigator.mediaSession.metadata = new MediaMetadata({
    title: track.title,
    artist: track.artists,
    album: track.album ?? '',
    artwork: track.thumbnail ? [{ src: track.thumbnail, sizes: '544x544' }] : [],
  })
}

if ('mediaSession' in navigator) {
  const s = () => usePlayer.getState()
  navigator.mediaSession.setActionHandler('play', () => s().toggle())
  navigator.mediaSession.setActionHandler('pause', () => s().toggle())
  navigator.mediaSession.setActionHandler('nexttrack', () => s().next())
  navigator.mediaSession.setActionHandler('previoustrack', () => s().prev())
  navigator.mediaSession.setActionHandler('seekto', (d) => d.seekTime != null && s().seek(d.seekTime))
}

/** Suelta el audio cargado; al pulsar reproducir se vuelve a cargar desde la posición guardada. */
export function unloadAudio(): void {
  audio.pause()
  audio.removeAttribute('src')
  audio.load()
}

/** Tiempo exacto del audio (timeupdate sólo llega unas 4 veces por segundo). */
export function audioTime(): number {
  return audio.currentTime
}

export function currentTrack(state: Pick<PlayerStore, 'queue' | 'index'>): Track | null {
  return state.queue[state.index] ?? null
}

export function formatTime(seconds: number | null | undefined): string {
  if (!seconds || !Number.isFinite(seconds)) return '0:00'
  const s = Math.floor(seconds)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}
