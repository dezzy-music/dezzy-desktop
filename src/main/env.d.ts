/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Claves de la API de Last.fm (de un .env que no se sube). Sin ellas, Last.fm sale como no disponible. */
  readonly MAIN_VITE_LASTFM_API_KEY?: string
  readonly MAIN_VITE_LASTFM_SECRET?: string
}
