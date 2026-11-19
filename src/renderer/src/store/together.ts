import { create } from 'zustand'
import type { Track } from '@shared/music'
import type { RoomPlayback, RoomTrack, TogetherState } from '@shared/sections'
import { asRemote, audioLoaded, onPlayerAction, usePlayer } from './player'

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
/** Última recolocación por deriva (para no corregir en bucle). */
let lastFix = 0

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

/**
 * Anfitrión: si la sala no tiene su canción (acaba de crearla sonando algo, o entra alguien y el
 * servidor no la sabe), la publica con su posición para que los invitados la sigan.
 */
function publishHostTrack(roomTrackId: string | null): void {
  const p = usePlayer.getState()
  const track = p.queue[p.index]
  if (!track?.videoId || roomTrackId === track.videoId) return
  window.dezzy.together.playback('change_track', { track, queue: p.queue.slice(p.index + 1, p.index + 51) })
  const playing = p.status === 'playing' || p.status === 'loading'
  window.dezzy.together.playback(playing ? 'play' : 'pause', { position: Math.round(p.position * 1000) })
}

/** Orden que llega de la sala: el reproductor la sigue sin reenviarla. */
function applyPlayback(pb: RoomPlayback, playingNow: boolean): void {
  const player = usePlayer.getState()
  const seconds = pb.position / 1000
  if ((pb.action === 'change_track' || pb.action === 'sync') && pb.track) {
    const playing = pb.action === 'change_track' ? true : playingNow
    if (currentVideoId() === pb.track.id) {
      // Misma canción pero sin cargar (cola recuperada): al estar lista se coloca con el tiempo
      // que haya pasado mientras cargaba.
      if (playing && !audioLoaded()) pending = { videoId: pb.track.id, position: pb.position, playing, at: Date.now() }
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
      if (event.type === 'state') {
        const prev = inRoom(get().state)
        set({ state: event.state })
        const next = inRoom(event.state)
        // Al crear la sala, al pasar a ser anfitrión o cuando entra alguien.
        if (next?.isHost && (!prev || !prev.isHost || next.room.users.length > prev.room.users.length)) {
          publishHostTrack(next.room.track?.id ?? null)
        }
      }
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

    // Cada 3 s, como el móvil: el panel del anfitrión ve la posición real de cada oyente.
    const report = setInterval(() => {
      if (!inRoom(get().state)) return
      const p = usePlayer.getState()
      const id = p.queue[p.index]?.videoId
      if (!id) return
      window.dezzy.together.report({
        trackId: id,
        position: Math.round(p.position * 1000),
        playing: p.status === 'playing',
        buffering: p.status === 'loading',
      })
      // Invitado: el primer salto a mitad de canción llega ~1 s tarde (descarga del tramo);
      // si se aleja más de 0,9 s de la sala, se recoloca (como mucho cada 10 s).
      const s = inRoom(get().state)
      if (s && !s.isHost && s.room.playing && s.room.track?.id === id && p.status === 'playing' && !pending && Date.now() - lastFix > 10_000) {
        const expected = s.room.position + (Date.now() - s.room.at)
        if (Math.abs(expected - p.position * 1000) > 900) {
          lastFix = Date.now()
          asRemote(() => usePlayer.getState().seek(expected / 1000))
        }
      }
    }, 3000)

    return () => {
      offEvents()
      offPlayer()
      clearInterval(report)
    }
  },
}))

/** Añadir a la cola de la sala; si eres invitado llega al anfitrión como sugerencia. */
export function addToRoom(track: Track, next = false): void {
  window.dezzy.together.playback('queue_add', { track, insertNext: next })
}
