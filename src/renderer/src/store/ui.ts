import { create } from 'zustand'

export type Route =
  | 'home'
  | 'search'
  | 'library'
  | 'collection'
  | 'artist'
  | 'map'
  | 'rankings'
  | 'social'
  | 'together'
  | 'downloads'
  | 'settings'

/** Playlist o álbum abierto; título y portada se muestran mientras carga. */
export interface OpenCollection {
  kind: 'album' | 'playlist'
  id: string
  title: string
  thumbnail: string | null
}

/** Artista abierto; si sólo se sabe el nombre, la pantalla busca su id. */
export interface OpenArtist {
  id: string | null
  name: string
  thumbnail?: string | null
}

interface Place {
  route: Route
  collection: OpenCollection | null
  artist: OpenArtist | null
}

const ONBOARDING_KEY = 'dezzy.onboarding.done'

function readOnboarding(): boolean {
  try {
    return localStorage.getItem(ONBOARDING_KEY) === '1'
  } catch {
    return false
  }
}

interface UiStore {
  route: Route
  collection: OpenCollection | null
  artist: OpenArtist | null
  /** Pantallas de detalle abiertas una encima de otra (artista → álbum…), para «Atrás». */
  stack: Place[]
  searchQuery: string
  onboardingDone: boolean
  /** País que el Mapa musical abre seleccionado (viene de Rankings). */
  mapFocus: string | null
  queueOpen: boolean
  /** Reproduciendo a pantalla completa. */
  nowPlaying: boolean
  navigate(route: Route): void
  showOnMap(code: string): void
  openCollection(collection: OpenCollection): void
  openArtist(artist: OpenArtist): void
  back(): void
  setSearchQuery(query: string): void
  finishOnboarding(): void
  toggleQueue(open?: boolean): void
  setNowPlaying(open: boolean): void
}

const here = (s: UiStore): Place => ({ route: s.route, collection: s.collection, artist: s.artist })

export const useUi = create<UiStore>((set) => ({
  route: 'home',
  collection: null,
  artist: null,
  stack: [],
  searchQuery: '',
  onboardingDone: readOnboarding(),
  mapFocus: null,
  queueOpen: false,
  nowPlaying: false,
  navigate(route) {
    set({ route, stack: [], nowPlaying: false })
  },
  openCollection(collection) {
    set((s) => ({ collection, route: 'collection', stack: [...s.stack, here(s)].slice(-20), nowPlaying: false }))
  },
  openArtist(artist) {
    set((s) => ({ artist, route: 'artist', stack: [...s.stack, here(s)].slice(-20), nowPlaying: false }))
  },
  showOnMap(code) {
    set((s) => ({ mapFocus: code, route: 'map', stack: [...s.stack, here(s)].slice(-20) }))
  },
  back() {
    set((s) => {
      const prev = s.stack[s.stack.length - 1]
      if (!prev) return { route: 'home' }
      return { ...prev, stack: s.stack.slice(0, -1) }
    })
  },
  setSearchQuery(searchQuery) {
    set({ searchQuery })
  },
  finishOnboarding() {
    try {
      localStorage.setItem(ONBOARDING_KEY, '1')
    } catch {
      // Sin almacenamiento: se volverá a mostrar la bienvenida la próxima vez.
    }
    set({ onboardingDone: true })
  },
  toggleQueue(open) {
    set((s) => ({ queueOpen: open ?? !s.queueOpen }))
  },
  setNowPlaying(nowPlaying) {
    set({ nowPlaying })
  },
}))
