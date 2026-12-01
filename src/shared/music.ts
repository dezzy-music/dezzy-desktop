export type MusicItemType = 'song' | 'video' | 'album' | 'playlist' | 'artist' | 'other'

/** Elemento de música simplificado para la interfaz. */
export interface MusicItem {
  id: string
  type: MusicItemType
  title: string
  subtitle: string
  thumbnail: string | null
}

export interface MusicSection {
  title: string
  strapline: string | null
  items: MusicItem[]
}

export type HomeResult =
  | {
      ok: true
      signedIn: boolean
      sections: MusicSection[]
      /** Filtros de ánimo que da YouTube Music («Relax», «Energía»…), en su orden. */
      filters: string[]
      /** Filtro aplicado; null es «Todo». */
      filter: string | null
    }
  | { ok: false; message: string }

/** Canción reproducible. Las de Spotify llegan sin videoId y se buscan en YouTube al sonar. */
export interface Track {
  videoId: string | null
  title: string
  artists: string
  album: string | null
  thumbnail: string | null
  /** Segundos. */
  duration: number | null
  spotifyId?: string | null
}

export type SearchResult =
  | { ok: true; songs: Track[]; albums: MusicItem[]; artists: MusicItem[]; playlists: MusicItem[] }
  | { ok: false; message: string }

/** Playlist o álbum abierto. Los ids de Spotify empiezan por `sp:`. */
export type CollectionResult =
  | {
      ok: true
      id: string
      kind: 'album' | 'playlist'
      title: string
      subtitle: string
      thumbnail: string | null
      tracks: Track[]
      /** Cursor opaco para cargar más pistas bajo demanda (null cuando no quedan más). */
      cursor?: string | null
      /** Total reportado por el proveedor, si lo conoce. */
      totalCount?: number | null
    }
  | { ok: false; message: string }

export type CollectionPageResult =
  | {
      ok: true
      tracks: Track[]
      cursor: string | null
    }
  | { ok: false; message: string }

export interface LibraryShelf {
  provider: 'youtube' | 'spotify'
  items: MusicItem[]
  error: string | null
}

export type LibraryResult = { ok: true; shelves: LibraryShelf[] } | { ok: false; message: string }

export const MEDIA_SCHEME = 'dezzy-media'

/** URL interna del audio de una canción; la sirve el proceso principal. */
export function mediaUrl(videoId: string): string {
  return `${MEDIA_SCHEME}://track/${videoId}`
}

/** Pista de vídeo (sin audio) del videoclip, hasta la altura indicada. */
export function videoUrl(videoId: string, maxHeight: number): string {
  return `${MEDIA_SCHEME}://video/${videoId}?h=${maxHeight}`
}

export const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/

/** Página de artista. */
export type ArtistResult =
  | {
      ok: true
      id: string
      name: string
      thumbnail: string | null
      /** «48,2 M oyentes mensuales» o los suscriptores, lo que dé el catálogo. */
      listeners: string
      description: string
      songs: Track[]
      shelves: MusicSection[]
      /** null si no hay cuenta conectada que pueda seguir artistas. */
      subscribed: boolean | null
    }
  | { ok: false; message: string }

export interface LyricLine {
  /** Segundos. */
  time: number
  text: string
}

export type LyricsResult =
  | { ok: true; synced: LyricLine[] | null; plain: string | null; source: string }
  | { ok: false; message: string }

export interface LyricsCandidate {
  id: string
  provider: string
  title: string
  artist: string
  duration: number | null
  synced: LyricLine[] | null
  plain: string | null
  preview: string
}

export type AudioQuality = 'auto' | 'high' | 'low' | 'max'

/** Formato con el que suena la canción actual («OPUS • 160 kbps»). */
export interface StreamInfo {
  codec: string
  kbps: number
  /** Volumen relativo de la canción (dB); sirve para normalizar. */
  loudnessDb: number | null
}
