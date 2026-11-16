import { create } from 'zustand'
import type { Track } from '@shared/music'
import type { RoomPlayback, RoomTrack, TogetherState } from '@shared/sections'
import { asRemote, onPlayerAction, usePlayer } from './player'

/** Canción de la sala → canción del reproductor (la duración llega en ms). */
export function roomTrack(t: RoomTrack): Track {
  return {
    videoId: t.id,
    title: t.title,
    artists: t.artist,
    album: t.album,
    thumbnail: t.thumbnail,
    duration: t.duration ? t.duration / 1000 : null,
    spotifyId: null,
  }
}

interface TogetherStore {
  state: TogetherState
  init(): () => void
}

/** Posición y estado que se aplican en cuanto la canción de la sala termina de cargar. */
let pending: { videoId: string; position: number; playing: boolean; at: number } | null = null

function inRoom(state: TogetherState) {
  return state.status === 'in-room' ? state : null
}

function canControl(state: TogetherState): boolean {
  const s = inRoom(state)
  return !!s && (s.isHost || s.room.settings.allowGuestsToControlPlayback)
}

function currentVideoId(): string | null {
  const p = usePlayer.getState()
  return p.queue[p.index]?.videoId ?? null
}

/** Orden que llega de la sala: el reproductor la sigue sin reenviarla. */
function applyPlayback(pb: RoomPlayback, playingNow: boolean): void {
  const player = usePlayer.getState()
  const seconds = pb.position / 1000
  if ((pb.action === 'change_track' || pb.action === 'sync') && pb.track) {
    const playing = pb.action === 'change_track' ? true : playingNow
    if (currentVideoId() === pb.track.id) {
      asRemote(() => {
        player.seek(seconds)
        player.setPlaying(playing)
      })
      return
    }
    pending = { videoId: pb.track.id, position: pb.position, playing, at: Date.now() }
    const queue = [pb.track, ...(pb.queue ?? [])].map(roomTrack)
    asRemote(() => player.playTracks(queue, 0))
    return
  }
  asRemote(() => {
    if (pb.action === 'play') {
      player.seek(seconds)
      player.setPlaying(true)
    } else if (pb.action === 'pause') {
      player.setPlaying(false)
      player.seek(seconds)
    } else if (pb.action === 'seek') {
      player.seek(seconds)
    }
  })
}

export const useTogether = create<TogetherStore>((set, get) => ({
  state: { status: 'idle', error: null },

  init() {
    void window.dezzy.together.get().then((state) => set({ state }))
    const offEvents = window.dezzy.together.onEvent((event) => {
      if (event.type === 'state') set({ state: event.state })
      else {
        const s = inRoom(get().state)
        applyPlayback(event.playback, s?.room.playing ?? true)
      }
    })

    const offPlayer = onPlayerAction((action, remote) => {
      const state = get().state
      const s = inRoom(state)
      if (!s) return
      if (action.type === 'ready') {
        // Canción de la sala cargada: avisa y se coloca donde va la sala.
        if (remote) window.dezzy.together.bufferReady(action.videoId)
        if (remote && pending?.videoId === action.videoId) {
          const p = pending
          pending = null
          const player = usePlayer.getState()
          const elapsed = p.playing ? Date.now() - p.at : 0
          asRemote(() => {
            player.seek((p.position + elapsed) / 1000)
            player.setPlaying(p.playing)
          })
        } else if (!remote && s.isHost) {
          window.dezzy.together.playback('play', { position: 0, trackId: action.videoId })
        }
        return
      }
      if (remote || !canControl(state)) return
      if (action.type === 'change_track') {
        window.dezzy.together.playback('change_track', { track: action.track, queue: action.queue })
      } else {
        window.dezzy.together.playback(action.type, { position: Math.round(action.position * 1000) })
      }
    })

    return () => {
      offEvents()
      offPlayer()
    }
  },
}))

/** Añadir a la cola de la sala; si eres invitado llega al anfitrión como sugerencia. */
export function addToRoom(track: Track, next = false): void {
  window.dezzy.together.playback('queue_add', { track, insertNext: next })
}
