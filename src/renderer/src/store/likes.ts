import { create } from 'zustand'
import type { Track } from '@shared/music'

const KEY = 'dezzy.likes'
/** Cambios hechos aquí que la cuenta aún puede no reflejar (YouTube tarda en propagarlos). */
const PENDING_KEY = 'dezzy.likes.pending'
const PENDING_TTL = 10 * 60_000
const SYNC_EVERY = 3 * 60_000

/** Clave estable de una canción: su id o, si no tiene, título y artistas. */
export function likeKey(track: Pick<Track, 'videoId' | 'title' | 'artists'>): string {
  return track.videoId ?? `${track.title}|${track.artists}`.toLowerCase()
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Sin almacenamiento: dura hasta cerrar la app.
  }
}

function read(): Set<string> {
  const list = readJson<unknown>(KEY, [])
  return new Set(Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [])
}

type Pending = Record<string, { liked: boolean; at: number }>

interface LikesStore {
  keys: Set<string>
  /** Cambia el me gusta; si hay cuenta vinculada también va a tu biblioteca. */
  toggle(track: Track): void
  /** Trae los «Me gusta» de la cuenta (los que diste en el móvil incluidos). */
  sync(): Promise<void>
}

const save = (keys: Set<string>) => write(KEY, [...keys].slice(-8000))

/**
 * Me gusta de este ordenador. Con cuenta vinculada la lista «Me gusta» de la cuenta es la
 * fuente común con el móvil: se lee al abrir, cada pocos minutos y al volver a la ventana.
 */
export const useLikes = create<LikesStore>((set, get) => ({
  keys: read(),
  toggle(track) {
    const key = likeKey(track)
    const keys = new Set(get().keys)
    const liked = !keys.has(key)
    if (liked) keys.add(key)
    else keys.delete(key)
    set({ keys })
    save(keys)
    if (track.videoId) {
      const pending = readJson<Pending>(PENDING_KEY, {})
      pending[track.videoId] = { liked, at: Date.now() }
      write(PENDING_KEY, pending)
      void window.dezzy.music.like(track.videoId, liked).catch(() => false)
    }
  },
  async sync() {
    const remote = await window.dezzy.music.likedIds().catch(() => null)
    if (!remote) return
    const now = Date.now()
    const pending = readJson<Pending>(PENDING_KEY, {})
    for (const [id, p] of Object.entries(pending)) {
      // Si la cuenta ya coincide, o el cambio es viejo, manda la cuenta.
      if (now - p.at > PENDING_TTL || remote.includes(id) === p.liked) delete pending[id]
    }
    write(PENDING_KEY, pending)
    // Las canciones sin id (Spotify sin emparejar) sólo viven en este ordenador.
    const keys = new Set([...get().keys].filter((k) => k.includes('|')))
    for (const id of remote) keys.add(id)
    for (const [id, p] of Object.entries(pending)) {
      if (p.liked) keys.add(id)
      else keys.delete(id)
    }
    set({ keys })
    save(keys)
  },
}))

let started = false
/** Arranca la sincronización periódica (una vez). */
export function startLikesSync(): void {
  if (started) return
  started = true
  const run = () => void useLikes.getState().sync()
  run()
  setInterval(run, SYNC_EVERY)
  window.addEventListener('focus', () => {
    if (document.visibilityState === 'visible') run()
  })
  window.dezzy.accounts.onChange(run)
}

export function useLiked(track: Track | null): boolean {
  return useLikes((s) => (track ? s.keys.has(likeKey(track)) : false))
}
