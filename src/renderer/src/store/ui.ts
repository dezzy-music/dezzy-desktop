import { create } from 'zustand'

export type Route =
  | 'home'
  | 'search'
  | 'library'
  | 'collection'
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
  previous: Route
  collection: OpenCollection | null
  searchQuery: string
  onboardingDone: boolean
  /** País que el Mapa musical abre seleccionado (viene de Rankings). */
  mapFocus: string | null
  navigate(route: Route): void
  showOnMap(code: string): void
  openCollection(collection: OpenCollection): void
  back(): void
  setSearchQuery(query: string): void
  finishOnboarding(): void
}

export const useUi = create<UiStore>((set) => ({
  route: 'home',
  previous: 'home',
  collection: null,
  searchQuery: '',
  onboardingDone: readOnboarding(),
  mapFocus: null,
  navigate(route) {
    set((s) => ({ route, previous: s.route === 'collection' ? s.previous : s.route }))
  },
  openCollection(collection) {
    set((s) => ({ collection, route: 'collection', previous: s.route === 'collection' ? s.previous : s.route }))
  },
  showOnMap(code) {
    set((s) => ({ mapFocus: code, route: 'map', previous: s.route }))
  },
  back() {
    set((s) => ({ route: s.previous }))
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
}))
