import { create } from 'zustand'
import type { Track } from '@shared/music'
import { isLinked, useAccounts } from './accounts'
import { useUi } from './ui'

const KEY = 'dezzy.likes'
/** Cambios hechos aquí que la cuenta aún puede no reflejar (YouTube tarda en propagarlos). */
const PENDING_KEY = 'dezzy.likes.pending'
const PENDING_TTL = 10 * 60_000
/** Canciones que diste aquí con sus datos, para pintarlas en «Me gusta» antes de que YouTube las devuelva. */
const RECENT_KEY = 'dezzy.likes.recent'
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
  /** Cambia cada vez que das o quitas un me gusta (para refrescar las listas). */
  rev: number
  /** Me gusta dados aquí que la lista de la cuenta aún no trae, los más nuevos primero. */
  recent: Track[]
  /** Cambia el me gusta; si hay cuenta vinculada también va a tu biblioteca. */
  toggle(track: Track): void
  /** Trae los «Me gusta» de la cuenta (los que diste en el móvil incluidos). */
  sync(): Promise<void>
}

const save = (keys: Set<string>) => write(KEY, [...keys].slice(-8000))

function readRecent(): Track[] {
  const list = readJson<unknown>(RECENT_KEY, [])
  return Array.isArray(list) ? list.filter((t): t is Track => !!t && typeof (t as Track).title === 'string').slice(0, 200) : []
}

/** Manda el me gusta a la cuenta; reintenta una vez y avisa si no llega. */
async function pushLike(videoId: string, liked: boolean): Promise<void> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const ok = await window.dezzy.music.like(videoId, liked).catch(() => false)
    if (ok) return
    if (!isLinked(useAccounts.getState().accounts)) return
    await new Promise((r) => setTimeout(r, 2500))
  }
  useUi.getState().showToast(liked ? 'No se pudo guardar en tu cuenta; de momento queda en este ordenador' : 'No se pudo quitar de tu cuenta')
}

/**
 * Me gusta de este ordenador. Con cuenta vinculada la lista «Me gusta» de la cuenta es la
 * fuente común con el móvil: se lee al abrir, cada pocos minutos y al volver a la ventana.
 */
export const useLikes = create<LikesStore>((set, get) => {
  /** Apunta el cambio en la cuenta (y en «recientes») para una canción con id de YouTube. */
  function remember(track: Track & { videoId: string }, liked: boolean): void {
    const pending = readJson<Pending>(PENDING_KEY, {})
    pending[track.videoId] = { liked, at: Date.now() }
    write(PENDING_KEY, pending)
    const rest = get().recent.filter((t) => t.videoId !== track.videoId)
    const recent = liked ? [track, ...rest].slice(0, 200) : rest
    set({ recent, rev: get().rev + 1 })
    write(RECENT_KEY, recent)
    void pushLike(track.videoId, liked)
  }

  return {
  keys: read(),
  rev: 0,
  recent: readRecent(),
  toggle(track) {
    const key = likeKey(track)
    const keys = new Set(get().keys)
    const liked = !keys.has(key)
    if (liked) keys.add(key)
    else keys.delete(key)
    set({ keys, rev: get().rev + 1 })
    save(keys)
    if (track.videoId) {
      remember(track as Track & { videoId: string }, liked)
      return
    }
    // Canción de Spotify sin emparejar: se busca en YouTube para que llegue a tu cuenta y al móvil.
    void window.dezzy.music
      .match(track)
      .catch(() => null)
      .then((videoId) => {
        if (!videoId) {
          if (liked) useUi.getState().showToast('No la encontré en YouTube Music; el me gusta queda sólo en este ordenador')
          return
        }
        // Si mientras tanto cambiaste de idea, manda lo último.
        const now = useLikes.getState().keys.has(key)
        const next = new Set(useLikes.getState().keys)
        if (now) next.add(videoId)
        else next.delete(videoId)
        set({ keys: next })
        save(next)
        remember({ ...track, videoId }, now)
      })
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
    // Las que la cuenta ya trae dejan de ser «recientes».
    const have = new Set(remote)
    const recent = get().recent.filter((t) => t.videoId && !have.has(t.videoId) && keys.has(t.videoId))
    write(RECENT_KEY, recent)
    set({ keys, recent })
    save(keys)
  },
  }
})

/**
 * La lista «Me gusta» de la cuenta con lo hecho aquí encima: lo recién guardado aparece al
 * momento y lo quitado desaparece, sin esperar a que YouTube lo propague.
 */
export function mergeLiked(tracks: Track[]): Track[] {
  const { keys, recent } = useLikes.getState()
  // Sólo se esconden las que quitaste aquí (no las que este ordenador aún no conoce).
  const pending = readJson<Pending>(PENDING_KEY, {})
  const kept = tracks.filter((t) => !t.videoId || pending[t.videoId]?.liked !== false || keys.has(t.videoId))
  const ids = new Set(kept.map((t) => t.videoId))
  return [...recent.filter((t) => !ids.has(t.videoId) && keys.has(likeKey(t))), ...kept]
}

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
