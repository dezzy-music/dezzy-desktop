import { create } from 'zustand'
import type { CastState } from '@shared/cast'
import { currentTrack, followCast, setCastOutput, usePlayer, type CastOutput } from './player'

/**
 * Google Cast en la interfaz. Mientras se transmite, el reproductor local sigue llevando la
 * cola en silencio (marca el final de cada canción) y la tele o el altavoz suena; las
 * órdenes de Dezzy (play, pausa, saltar, volumen) van al dispositivo.
 */
interface CastStore extends CastState {
  /** Para la transmisión y la música sigue sonando aquí. */
  bringHere(): void
  /** Para la transmisión y pausa. */
  disconnect(): void
  connect(id: string): Promise<void>
  search(): void
}

const empty: CastState = { searching: false, devices: [], session: null, error: null }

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

function apply(state: CastState): void {
  const connected = state.session?.status === 'connected'
  if (connected && !wasConnected) {
    wasConnected = true
    // Se adopta el volumen que ya tenía la tele, para no darle un susto a nadie.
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
        // Pausado desde el mando de la tele o desde Google Home.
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
}))

void api()
  .get()
  .then((state) => state && apply(state))
  .catch(() => undefined)
api().onState(apply)
