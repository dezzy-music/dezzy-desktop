import { Innertube, Log, YTNodes } from 'youtubei.js'
import type {
  CollectionResult,
  HomeResult,
  LibraryShelf,
  MusicItem,
  MusicItemType,
  MusicSection,
  SearchResult,
  Track,
} from '@shared/music'
import { getAccount } from './accountStore'

// youtubei.js avisa de cada clase nueva de la interfaz de YouTube; sólo interesan los errores.
Log.setLevel(Log.Level.ERROR)

interface Thumb {
  url: string
  width?: number
}

let client: { cookie: string | null; yt: Promise<Innertube> } | null = null

/** Cliente de YouTube Music; se rehace cuando cambia la cuenta conectada. */
export function youtubeClient(): Promise<Innertube> {
  const cookie = getAccount('youtube')?.secret ?? null
  if (!client || client.cookie !== cookie) {
    const yt = Innertube.create({ retrieve_player: false, ...(cookie ? { cookie } : {}) })
    yt.catch(() => {
      if (client?.yt === yt) client = null
    })
    client = { cookie, yt }
  }
  return client.yt
}

/** La miniatura más pequeña que siga siendo nítida a 240 px. */
function pickThumb(thumbs: Thumb[] | undefined | null): string | null {
  if (!thumbs?.length) return null
  const sorted = [...thumbs].sort((a, b) => (a.width ?? 0) - (b.width ?? 0))
  return (sorted.find((t) => (t.width ?? 0) >= 240) ?? sorted[sorted.length - 1]).url
}

function normalizeType(type: string | undefined): MusicItemType {
  switch (type) {
    case 'song':
    case 'video':
    case 'album':
    case 'playlist':
    case 'artist':
      return type
    case 'library_artist':
      return 'artist'
    default:
      return 'other'
  }
}

export function toItem(node: unknown): MusicItem | null {
  if (node instanceof YTNodes.MusicTwoRowItem) {
    if (!node.id) return null
    return {
      id: node.id,
      type: normalizeType(node.item_type),
      title: node.title.toString(),
      subtitle: node.subtitle.toString(),
      thumbnail: pickThumb(node.thumbnail),
    }
  }
  if (node instanceof YTNodes.MusicResponsiveListItem) {
    if (!node.id) return null
    const artists = node.artists?.map((a) => a.name).join(', ') ?? node.authors?.map((a) => a.name).join(', ')
    return {
      id: node.id,
      type: normalizeType(node.item_type),
      title: node.title ?? node.name ?? node.flex_columns[0]?.title.toString() ?? '',
      subtitle: artists || node.subtitle?.toString() || node.flex_columns[1]?.title.toString() || '',
      thumbnail: pickThumb(node.thumbnail?.contents),
    }
  }
  return null
}

export async function getHome(): Promise<HomeResult> {
  try {
    const yt = await youtubeClient()
    const feed = await yt.music.getHomeFeed()
    const sections: MusicSection[] = []
    for (const shelf of feed.sections ?? []) {
      if (!(shelf instanceof YTNodes.MusicCarouselShelf)) continue
      const items = shelf.contents.map(toItem).filter((i): i is MusicItem => i !== null)
      if (!items.length) continue
      sections.push({
        title: shelf.header?.title.toString() ?? '',
        strapline: shelf.header?.strapline?.toString() || null,
        items,
      })
    }
    return { ok: true, signedIn: yt.session.logged_in, sections }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function joinNames(list: { name: string }[] | undefined | null): string {
  return list?.map((a) => a.name).filter(Boolean).join(', ') ?? ''
}

/** Canción a partir de una fila de lista de YouTube Music. */
function toTrack(node: unknown, fallbackThumb: string | null = null, fallbackAlbum: string | null = null): Track | null {
  if (node instanceof YTNodes.MusicResponsiveListItem) {
    const videoId = node.id ?? node.overlay?.content?.endpoint?.payload?.videoId ?? null
    if (!videoId || (node.item_type && node.item_type !== 'song' && node.item_type !== 'video')) return null
    return {
      videoId,
      title: node.title ?? node.flex_columns[0]?.title.toString() ?? '',
      artists: joinNames(node.artists) || joinNames(node.authors) || node.flex_columns[1]?.title.toString() || '',
      album: node.album?.name ?? fallbackAlbum,
      thumbnail: pickThumb(node.thumbnail?.contents) ?? fallbackThumb,
      duration: node.duration?.seconds ?? null,
    }
  }
  if (node instanceof YTNodes.PlaylistPanelVideo) {
    return {
      videoId: node.video_id,
      title: node.title.toString(),
      artists: joinNames(node.artists) || node.author || '',
      album: node.album?.name ?? null,
      thumbnail: pickThumb(node.thumbnail),
      duration: node.duration?.seconds ?? null,
    }
  }
  return null
}

function nonNull<T>(list: (T | null)[]): T[] {
  return list.filter((x): x is T => x !== null)
}

export async function search(query: string): Promise<SearchResult> {
  try {
    const yt = await youtubeClient()
    const q = query.trim().slice(0, 200)
    const [songs, albums, artists, playlists] = await Promise.all([
      yt.music.search(q, { type: 'song' }),
      yt.music.search(q, { type: 'album' }),
      yt.music.search(q, { type: 'artist' }),
      yt.music.search(q, { type: 'playlist' }),
    ])
    return {
      ok: true,
      songs: nonNull((songs.songs?.contents ?? []).map((n) => toTrack(n))).slice(0, 20),
      albums: nonNull((albums.albums?.contents ?? []).map(toItem)).slice(0, 12),
      artists: nonNull((artists.artists?.contents ?? []).map(toItem)).slice(0, 12),
      playlists: nonNull((playlists.playlists?.contents ?? []).map(toItem)).slice(0, 12),
    }
  } catch (error) {
    return { ok: false, message: message(error) }
  }
}

/** Busca en YouTube Music la canción equivalente (para reproducir lo que viene de Spotify). */
export async function matchTrack(title: string, artists: string, duration: number | null): Promise<string | null> {
  const yt = await youtubeClient()
  const result = await yt.music.search(`${title} ${artists}`.slice(0, 200), { type: 'song' })
  const candidates = nonNull((result.songs?.contents ?? []).map((n) => toTrack(n))).slice(0, 5)
  if (!candidates.length) return null
  const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, ' ')
  const firstArtist = norm(artists.split(',')[0] ?? '').trim()
  const score = (t: Track) => {
    let s = 0
    if (firstArtist && norm(t.artists).includes(firstArtist)) s += 2
    if (norm(t.title).includes(norm(title).split(' (')[0].trim())) s += 2
    if (duration && t.duration && Math.abs(t.duration - duration) <= 4) s += 2
    return s
  }
  return [...candidates].sort((a, b) => score(b) - score(a))[0].videoId
}

export async function getCollection(kind: 'album' | 'playlist', id: string): Promise<CollectionResult> {
  try {
    const yt = await youtubeClient()
    if (kind === 'album') {
      const album = await yt.music.getAlbum(id)
      const header = album.header as any
      const title = header?.title?.toString() ?? ''
      const thumbnail = pickThumb(header?.thumbnail?.contents ?? header?.thumbnails)
      return {
        ok: true,
        id,
        kind,
        title,
        subtitle: header?.strapline_text_one?.toString() || header?.subtitle?.toString() || '',
        thumbnail,
        tracks: nonNull(album.contents.map((n) => toTrack(n, thumbnail, title))),
      }
    }
    let playlist = await yt.music.getPlaylist(id)
    const header = playlist.header as any
    const items = [...(playlist.items ?? [])]
    for (let i = 0; i < 4 && playlist.has_continuation; i++) {
      playlist = await playlist.getContinuation()
      items.push(...(playlist.items ?? []))
    }
    return {
      ok: true,
      id,
      kind,
      title: header?.title?.toString() ?? '',
      subtitle: header?.strapline_text_one?.toString() || header?.subtitle?.toString() || header?.author?.name || '',
      thumbnail: pickThumb(header?.thumbnail?.contents ?? header?.thumbnails),
      tracks: nonNull(items.map((n) => toTrack(n))),
    }
  } catch (error) {
    return { ok: false, message: message(error) }
  }
}

/** Radio automática a partir de una canción (lo que suena después). */
export async function getUpNext(videoId: string): Promise<Track[]> {
  const yt = await youtubeClient()
  const panel = await yt.music.getUpNext(videoId, true)
  return nonNull(panel.contents.map((n) => toTrack(n))).filter((t) => t.videoId !== videoId)
}

export async function youtubeLibrary(): Promise<LibraryShelf> {
  try {
    const yt = await youtubeClient()
    if (!yt.session.logged_in) return { provider: 'youtube', items: [], error: null }
    const items: MusicItem[] = [
      { id: 'LM', type: 'playlist', title: 'Me gusta', subtitle: 'Tus canciones favoritas', thumbnail: null },
    ]
    const library = await yt.music.getLibrary()
    for (const node of library.contents ?? []) {
      const item = toItem(node)
      if (item && (item.type === 'playlist' || item.type === 'album') && item.id !== 'VLLM') items.push(item)
    }
    return { provider: 'youtube', items, error: null }
  } catch (error) {
    return { provider: 'youtube', items: [], error: message(error) }
  }
}
