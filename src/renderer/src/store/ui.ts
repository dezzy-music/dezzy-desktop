import { create } from 'zustand'
import type { LyricLine, Track } from '@shared/music'
import type { ShareKind } from '../components/ShareSheet'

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
  | 'stats'
  | 'timemachine'
  | 'dj'

/** Playlist o álbum abierto; título y portada se muestran mientras carga. */
export type SettingsSection = 'link' | 'appearance' | 'player' | 'downloads' | 'shortcuts' | 'integrations' | 'windows' | 'dj' | 'logs' | 'about'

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
const NOW_PANEL_KEY = 'dezzy.nowPanel'
const LIB_KEY = 'dezzy.libCollapsed'

function readLibCollapsed(): boolean {
  try {
    return localStorage.getItem(LIB_KEY) === '1'
  } catch {
    return false
  }
}

function readNowPanel(): boolean {
  try {
    return localStorage.getItem(NOW_PANEL_KEY) !== '0'
  } catch {
    return true
  }
}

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
  /** Filtro de ánimo con el que se abre Inicio (viene de «Explorar todo» en Buscar). */
  homeFilter: string | null
  onboardingDone: boolean
  /** País que el Mapa musical abre seleccionado (viene de Rankings). */
  mapFocus: string | null
  queueOpen: boolean
  /** Panel derecho «Reproduciendo» (Canvas, artista, siguiente). La cola lo tapa mientras está abierta. */
  nowPanelOpen: boolean
  /** Reproduciendo a pantalla completa. */
  nowPlaying: boolean
  /** Visualizador abierto (desde Reproduciendo o el menú «Más»). */
  visualizer: boolean
  /** Matrix de Códec y DSP abierto (desde NowPlaying o PlayerBar). */
  codecMatrix: boolean
  /** Hoja «Compartir» abierta, con la letra y versos elegidos si viene de ella. */
  share: { kind: ShareKind; lines: LyricLine[] | null; selectedLines?: string[]; translatedLines?: string[] | null } | null
  /** «Tu biblioteca» plegada a una columna de portadas. */
  libCollapsed: boolean
  /** Apartado de Ajustes que se abre la próxima vez. */
  settingsSection: SettingsSection | null
  /** Diálogo «Nueva playlist» / «Añadir a playlist» abierto con estas canciones. */
  playlistDialog: { tracks: Track[]; hint: string | null; name: string; create: boolean } | null
  /** Aviso breve abajo (se va solo). */
  toast: { id: number; text: string } | null
  navigate(route: Route): void
  /** Abre una pantalla encima de la actual (Atrás vuelve). */
  openPage(route: Route): void
  openSettings(section: SettingsSection): void
  openPlaylistDialog(tracks: Track[], hint?: string | null, name?: string, create?: boolean): void
  closePlaylistDialog(): void
  showToast(text: string): void
  showOnMap(code: string): void
  openCollection(collection: OpenCollection): void
  openArtist(artist: OpenArtist): void
  back(): void
  setSearchQuery(query: string): void
  exploreGenre(name: string): void
  finishOnboarding(): void
  toggleQueue(open?: boolean): void
  toggleNowPanel(open?: boolean): void
  setNowPlaying(open: boolean): void
  setVisualizer(open: boolean): void
  setCodecMatrix(open: boolean): void
  openShare(kind: ShareKind, lines?: LyricLine[] | null, selectedLines?: string[], translatedLines?: string[] | null): void
  closeShare(): void
  toggleLibrary(): void
  /** Pestaña del panel derecho que se pide abrir (la tarjeta del DJ en Inicio abre «DJ»). */
  sideTabWanted: 'dj' | null
  showDjPanel(): void
}

const here = (s: UiStore): Place => ({ route: s.route, collection: s.collection, artist: s.artist })

export const useUi = create<UiStore>((set) => ({
  route: 'home',
  collection: null,
  artist: null,
  stack: [],
  searchQuery: '',
  homeFilter: null,
  onboardingDone: readOnboarding(),
  mapFocus: null,
  queueOpen: false,
  visualizer: false,
  codecMatrix: false,
  share: null,
  nowPanelOpen: readNowPanel(),
  nowPlaying: false,
  libCollapsed: readLibCollapsed(),
  settingsSection: null,
  playlistDialog: null,
  toast: null,
  sideTabWanted: null,
  showDjPanel() {
    set({ sideTabWanted: 'dj', queueOpen: false, nowPanelOpen: true })
  },
  navigate(route) {
    set({ route, stack: [], nowPlaying: false })
  },
  openPage(route) {
    set((s) => (s.route === route ? {} : { route, stack: [...s.stack, here(s)].slice(-20), nowPlaying: false }))
  },
  openPlaylistDialog(tracks, hint = null, name = '', create = false) {
    set({ playlistDialog: { tracks: tracks.slice(0, 500), hint, name, create } })
  },
  closePlaylistDialog() {
    set({ playlistDialog: null })
  },
  showToast(text) {
    const id = Date.now()
    set({ toast: { id, text } })
    window.setTimeout(() => set((s) => (s.toast?.id === id ? { toast: null } : {})), 3500)
  },
  openSettings(section) {
    set({ route: 'settings', stack: [], nowPlaying: false, settingsSection: section })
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
  exploreGenre(name) {
    set({ homeFilter: name, route: 'home', stack: [], nowPlaying: false })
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
  toggleNowPanel(open) {
    set((s) => {
      const next = open ?? (s.queueOpen ? true : !s.nowPanelOpen)
      try {
        localStorage.setItem(NOW_PANEL_KEY, next ? '1' : '0')
      } catch {
        // Sin almacenamiento: dura hasta cerrar la app.
      }
      return { nowPanelOpen: next, queueOpen: next ? false : s.queueOpen }
    })
  },
  setNowPlaying(nowPlaying) {
    set({ nowPlaying })
  },
  setVisualizer(visualizer) {
    set({ visualizer })
  },
  setCodecMatrix(codecMatrix) {
    set({ codecMatrix })
  },
  openShare(kind, lines = null, selectedLines, translatedLines) {
    set({ share: { kind, lines, selectedLines, translatedLines } })
  },
  closeShare() {
    set({ share: null })
  },
  toggleLibrary() {
    set((s) => {
      const libCollapsed = !s.libCollapsed
      try {
        localStorage.setItem(LIB_KEY, libCollapsed ? '1' : '0')
      } catch {
        // Sin almacenamiento: dura hasta cerrar la app.
      }
      return { libCollapsed }
    })
  },
}))
