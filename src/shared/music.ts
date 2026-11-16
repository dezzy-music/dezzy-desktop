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
  | { ok: true; signedIn: boolean; sections: MusicSection[] }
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

export const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/
