import { create } from 'zustand'
import type { CastDisplayMode, CastState, WifiCastState } from '@shared/cast'
import { currentTrack, followCast, setCastOutput, usePlayer, type CastOutput } from './player'

/**
 * Google Cast + Wi-Fi Cast (4 modos) + DLNA en la interfaz.
 * Mientras se transmite a Google Cast, el reproductor local lleva la cola en silencio.
 * Cuando Wi-Fi Cast está activo, mantiene sincronizada la canción, letra, Canvas o vídeo en TV/navegador.
 */
interface CastStore extends CastState {
  /** Para la transmisión y la música sigue sonando aquí. */
  bringHere(): void
  /** Para la transmisión y pausa. */
  disconnect(): void
  connect(id: string): Promise<void>
  search(): void
  startWifi(): Promise<WifiCastState | null>
  stopWifi(): void
  setDisplayMode(mode: CastDisplayMode): void
  setShowQr(show: boolean): void
  connectDlna(id: string): Promise<{ ok: boolean; message?: string }>
  stopDlna(): void
}

const emptyWifi: WifiCastState = {
  running: false,
  joinUrl: null,
  qrDataUrl: null,
  clientCount: 0,
  mode: 'now_playing',
  showQr: true,
  dlnaDevices: [],
  activeDlnaId: null,
}

const empty: CastState = { searching: false, devices: [], session: null, error: null, wifi: emptyWifi }

/** Momento de la última orden mandada; los estados que llegan justo después aún son viejos. */
let lastCommand = 0
const api = () => window.dezzy.cast

const output: CastOutput = {
  load(videoId, track, at, playing) {
    lastCommand = Date.now()
    api().load({
      videoId,
      title: track.title,
      artist: track.artists,
      album: track.album ?? null,
      thumbnail: track.thumbnail ?? null,
      at,
      playing,
    })
  },
  play() {
    lastCommand = Date.now()
    api().play()
  },
  pause() {
    lastCommand = Date.now()
    api().pause()
  },
  seek(seconds) {
    lastCommand = Date.now()
    api().seek(seconds)
  },
  volume(level) {
    api().volume(level)
  },
}

let wasConnected = false

function pushPlayerToWifi(): void {
  const w = useCast.getState().wifi
  if (!w.running) return
  const p = usePlayer.getState()
  const track = currentTrack(p)
  const playing = p.status === 'playing'
  api().syncWifi({
    track:
      track && track.videoId
        ? {
            videoId: track.videoId,
            title: track.title,
            artist: track.artists,
            album: track.album ?? null,
            thumbnail: track.thumbnail ?? null,
            at: p.position,
            playing,
          }
        : null,
    playing,
    pos: p.position,
  })
}

function apply(state: CastState): void {
  const connected = state.session?.status === 'connected'
  if (connected && !wasConnected) {
    wasConnected = true
    if (state.session?.volume != null) usePlayer.setState({ volume: state.session.volume, muted: false })
    setCastOutput(output)
  } else if (!connected && wasConnected) {
    wasConnected = false
    setCastOutput(null)
  }
  const s = state.session
  if (connected && s && s.time != null && Date.now() - lastCommand > 2500) {
    const player = usePlayer.getState()
    const track = currentTrack(player)
    if (track?.videoId && s.videoId === track.videoId) {
      if (s.playerState === 'PLAYING') {
        if (player.status === 'paused') player.setPlaying(true)
        followCast(s.time + (Date.now() - s.at) / 1000)
      } else if (s.playerState === 'PAUSED' && player.status === 'playing') {
        player.setPlaying(false)
      }
    }
  }
  useCast.setState(state)
}

export const useCast = create<CastStore>(() => ({
  ...empty,

  bringHere() {
    api().stop()
  },

  disconnect() {
    api().stop()
    usePlayer.getState().setPlaying(false)
  },

  async connect(id) {
    lastCommand = Date.now()
    await api().connect(id)
  },

  search() {
    api().search()
  },

  async startWifi() {
    const next = await api().startWifi()
    if (next) useCast.setState((s) => ({ ...s, wifi: next }))
    pushPlayerToWifi()
    return next
  },

  stopWifi() {
    api().stopWifi()
  },

  setDisplayMode(mode) {
    api().setDisplayMode(mode)
  },

  setShowQr(show) {
    api().setShowQr(show)
  },

  async connectDlna(id) {
    const res = await api().connectDlna(id)
    pushPlayerToWifi()
    return res
  },

  stopDlna() {
    api().stopDlna()
  },
}))

// Sincroniza cambios de canción, play/pausa o saltos grandes hacia Wi-Fi Cast cuando está encendido.
let prevTrackId: string | null = null
let prevPlaying = false
let prevPos = 0
usePlayer.subscribe((p) => {
  if (!useCast.getState().wifi.running) return
  const t = currentTrack(p)
  const id = t?.videoId ?? null
  const playing = p.status === 'playing'
  const jumped = Math.abs(p.position - prevPos) > 2.2
  if (id !== prevTrackId || playing !== prevPlaying || jumped) {
    prevTrackId = id
    prevPlaying = playing
    prevPos = p.position
    pushPlayerToWifi()
  } else {
    prevPos = p.position
  }
})

void api()
  .get()
  .then((state) => state && apply(state))
  .catch(() => undefined)
api().onState(apply)
