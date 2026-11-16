import { create } from 'zustand'
import { mediaUrl, type Track } from '@shared/music'

export type PlayerStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'error'
export type RepeatMode = 'off' | 'all' | 'one'

const VOLUME_KEY = 'dezzy.player.volume'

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

  playTracks(tracks: Track[], start?: number): void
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

const audio = new Audio()
audio.preload = 'auto'
audio.volume = readVolume()

/** Evita que una resolución lenta pise a una canción elegida después. */
let loadToken = 0

export const usePlayer = create<PlayerStore>((set, get) => {
  async function load(index: number): Promise<void> {
    const { queue } = get()
    const track = queue[index]
    if (!track) return
    const token = ++loadToken
    set({ index, status: 'loading', error: null, position: 0, duration: track.duration ?? 0 })
    updateMediaSession(track)
    emit({ type: 'change_track', track, queue: queue.slice(index + 1, index + 51) })
    const fromRoom = remote

    let videoId = track.videoId
    if (!videoId) {
      videoId = await window.dezzy.music.match(track).catch(() => null)
      if (token !== loadToken) return
      if (!videoId) {
        set({ status: 'error', error: `No encontré «${track.title}» para reproducir` })
        skipAfterError(token)
        return
      }
      // Se guarda el emparejamiento para no repetir la búsqueda.
      const updated = [...get().queue]
      updated[index] = { ...track, videoId }
      set({ queue: updated })
    }

    audio.src = mediaUrl(videoId)
    try {
      await audio.play()
    } catch (error) {
      if (token !== loadToken) return
      // AbortError: otra canción interrumpió esta; no es un fallo.
      if ((error as DOMException)?.name === 'AbortError') return
      set({ status: 'error', error: 'No se pudo reproducir esta canción' })
      skipAfterError(token)
      return
    }
    window.dezzy.history.record({ ...track, videoId })
    remote = fromRoom
    emit({ type: 'ready', videoId })
    remote = false
    prefetchNext()
    if (get().radio && index >= get().queue.length - 2) void extendRadio()
  }

  function skipAfterError(token: number): void {
    setTimeout(() => {
      if (token !== loadToken) return
      const { index, queue } = get()
      if (index < queue.length - 1) void load(index + 1)
    }, 1500)
  }

  function prefetchNext(): void {
    const { queue, index } = get()
    const next = queue[index + 1]
    if (next?.videoId) window.dezzy.music.prefetch(next.videoId)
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

  audio.addEventListener('playing', () => set({ status: 'playing', error: null }))
  audio.addEventListener('pause', () => {
    if (get().status === 'playing') set({ status: 'paused' })
  })
  audio.addEventListener('waiting', () => set({ status: 'loading' }))
  audio.addEventListener('timeupdate', () => set({ position: audio.currentTime }))
  audio.addEventListener('durationchange', () => {
    if (Number.isFinite(audio.duration)) set({ duration: audio.duration })
  })
  audio.addEventListener('error', () => {
    if (!audio.src) return
    set({ status: 'error', error: 'No llegó el audio de esta canción' })
    skipAfterError(loadToken)
  })
  audio.addEventListener('ended', () => {
    const { repeat, index, queue } = get()
    if (repeat === 'one') {
      audio.currentTime = 0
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
    queue: [],
    original: null,
    index: -1,
    status: 'idle',
    error: null,
    position: 0,
    duration: 0,
    volume: audio.volume,
    muted: false,
    repeat: 'off',
    radio: false,

    playTracks(tracks, start = 0) {
      if (!tracks.length) return
      set({ queue: tracks, original: null, radio: false })
      void load(Math.min(Math.max(start, 0), tracks.length - 1))
    },

    playRadio(track) {
      set({ queue: [track], original: null, radio: true })
      void load(0).then(() => extendRadio())
    },

    playAt(index) {
      void load(index)
    },

    toggle() {
      const { status, index, queue } = get()
      if (index < 0 || !queue.length) return
      if (status === 'playing' || status === 'loading') audio.pause()
      else if (status === 'error') void load(index)
      else void audio.play().catch(() => undefined)
      if (status === 'playing') set({ status: 'paused' })
      const playing = status === 'playing' || status === 'loading'
      emit({ type: playing ? 'pause' : 'play', position: audio.currentTime })
    },

    setPlaying(playing) {
      const { index, queue } = get()
      if (index < 0 || !queue.length) return
      if (playing) void audio.play().catch(() => undefined)
      else {
        audio.pause()
        set({ status: 'paused' })
      }
    },

    next() {
      const { index, queue, repeat } = get()
      if (index < queue.length - 1) void load(index + 1)
      else if (repeat === 'all' && queue.length) void load(0)
    },

    prev() {
      const { index } = get()
      // Como en cualquier reproductor: si ya lleva un rato, vuelve al principio.
      if (audio.currentTime > 3 || index <= 0) {
        audio.currentTime = 0
        return
      }
      void load(index - 1)
    },

    seek(seconds) {
      if (!Number.isFinite(seconds)) return
      audio.currentTime = Math.max(0, seconds)
      set({ position: audio.currentTime })
      emit({ type: 'seek', position: audio.currentTime })
    },

    setVolume(volume) {
      const v = Math.min(1, Math.max(0, volume))
      audio.volume = v
      audio.muted = v === 0
      saveVolume(v || 0.8)
      set({ volume: v, muted: v === 0 })
    },

    toggleMute() {
      audio.muted = !audio.muted
      set({ muted: audio.muted })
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
    },

    cycleRepeat() {
      const order: RepeatMode[] = ['off', 'all', 'one']
      set({ repeat: order[(order.indexOf(get().repeat) + 1) % order.length] })
    },
  }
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
