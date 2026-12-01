import { app } from 'electron'
import { Innertube, Log, Parser, YTNodes } from 'youtubei.js'
import type {
  ArtistResult,
  CollectionPageResult,
  CollectionResult,
  HomeResult,
  LibraryShelf,
  MusicItem,
  MusicItemType,
  MusicSection,
  SearchResult,
  Track,
} from '@shared/music'
import type { MyPlaylist, PlaylistPrivacy, PlaylistResult, TimeTrip } from '@shared/sections'
import { getAccount } from './accountStore'
import { innertubeFetch } from './innertubeFetch'
import { topOfYear } from './history'

// youtubei.js avisa de cada clase nueva de la interfaz de YouTube; sólo interesan los errores.
Log.setLevel(Log.Level.ERROR)
// Un elemento nuevo que la librería no sabe leer se descarta y el resto de la página sigue.
// Su aviso por defecto lee `package.json` › bugs.url, que no existe en la app empaquetada:
// el aviso fallaba y tumbaba el inicio y la biblioteca con sesión iniciada.
Parser.setParserErrorHandler(() => undefined)

interface Thumb {
  url: string
  width?: number
}

let client: { cookie: string | null; yt: Promise<Innertube> } | null = null

/** Cliente de YouTube Music; se rehace cuando cambia la cuenta conectada. */
export function youtubeClient(): Promise<Innertube> {
  const cookie = getAccount('youtube')?.secret ?? null
  if (!client || client.cookie !== cookie) {
    const yt = Innertube.create({
      retrieve_player: false,
      fetch: innertubeFetch,
      ...locale(),
      ...(cookie ? { cookie } : {})
    })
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

let anonymous: Promise<Innertube> | null = null

/** Cliente sin cuenta: respaldo cuando la respuesta con sesión no se puede leer. */
function anonymousClient(): Promise<Innertube> {
  if (!anonymous) {
    anonymous = Innertube.create({ retrieve_player: false, fetch: innertubeFetch, ...locale() })
    anonymous.catch(() => {
      anonymous = null
    })
  }
  return anonymous
}

/** Idioma y país del sistema, para que los títulos de YouTube Music salgan como en el móvil. */
function locale(): { lang: string; location: string } {
  const lang = app.getLocale().split('-')[0] || 'es'
  const location = app.getLocaleCountryCode() || 'US'
  return { lang, location }
}

export async function getHome(filter: string | null = null): Promise<HomeResult> {
  const attempts: (() => Promise<Innertube>)[] = [youtubeClient, youtubeClient, anonymousClient]
  let last: unknown = null
  for (const clientOf of attempts) {
    try {
      return await homeFrom(await clientOf(), filter)
    } catch (error) {
      last = error
      console.error('[home]', error)
    }
  }
  return { ok: false, message: message(last) }
}

/** Secciones originales del inicio de YouTube Music (con la cuenta o, sin ella, las generales). */
async function homeFrom(yt: Innertube, filter: string | null): Promise<HomeResult> {
  const base = await yt.music.getHomeFeed()
  const filters = base.filters
  let feed = base
  // Un filtro que YouTube ya no ofrece se ignora y queda «Todo».
  if (filter && filters.includes(filter)) feed = await base.applyFilter(filter)
  const sections: MusicSection[] = []
  const add = (page: typeof feed) => {
    for (const shelf of page.sections ?? []) {
      if (!(shelf instanceof YTNodes.MusicCarouselShelf)) continue
      const items = shelf.contents.map(toItem).filter((i): i is MusicItem => i !== null)
      if (!items.length) continue
      sections.push({
        title: shelf.header?.title.toString() ?? '',
        strapline: shelf.header?.strapline?.toString() || null,
        items,
      })
    }
  }
  add(feed)
  // El inicio llega por partes: se piden unas cuantas más para no quedarse en tres filas.
  for (let i = 0; i < 4 && feed.has_continuation; i++) {
    try {
      feed = await feed.getContinuation()
      add(feed)
    } catch (error) {
      console.error('[home:more]', error)
      break
    }
  }
  if (!sections.length) throw new Error('El inicio llegó vacío')
  return {
    ok: true,
    signedIn: yt.session.logged_in,
    sections,
    filters,
    filter: filter && filters.includes(filter) ? filter : null,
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

/**
 * Filas de una búsqueda con filtro de tipo. youtubei localiza las secciones por su título
 * en inglés («Songs», «Artists»…), que con el idioma del sistema llega traducido; con un
 * filtro sólo hay una sección, así que se leen todas sin mirar el título.
 */
function shelfItems(result: { contents?: unknown } | null | undefined): unknown[] {
  const contents = (result?.contents ?? []) as unknown[]
  return contents.flatMap((shelf) => (shelf instanceof YTNodes.MusicShelf ? [...shelf.contents] : []))
}

export async function search(query: string): Promise<SearchResult> {
  try {
    const yt = await youtubeClient()
    const q = query.trim().slice(0, 200)
    // Cada tipo va por separado: si uno falla, los demás siguen saliendo.
    const kinds = ['song', 'album', 'artist', 'playlist'] as const
    const settled = await Promise.allSettled(kinds.map((type) => yt.music.search(q, { type })))
    const [songs, albums, artists, playlists] = settled.map((r) => (r.status === 'fulfilled' ? r.value : null))
    if (settled.every((r) => r.status === 'rejected')) throw (settled[0] as PromiseRejectedResult).reason
    for (const r of settled) if (r.status === 'rejected') console.error('[search]', r.reason)
    return {
      ok: true,
      songs: nonNull(shelfItems(songs).map((n) => toTrack(n))).slice(0, 20),
      albums: nonNull(shelfItems(albums).map(toItem)).slice(0, 12),
      artists: nonNull(shelfItems(artists).map(toItem)).slice(0, 12),
      playlists: nonNull(shelfItems(playlists).map(toItem)).slice(0, 12),
    }
  } catch (error) {
    return { ok: false, message: message(error) }
  }
}

/** Busca en YouTube Music la canción equivalente (para reproducir lo que viene de Spotify). */
export async function matchTrack(title: string, artists: string, duration: number | null): Promise<string | null> {
  const yt = await youtubeClient()
  const result = await yt.music.search(`${title} ${artists}`.slice(0, 200), { type: 'song' })
  const candidates = nonNull(shelfItems(result).map((n) => toTrack(n))).slice(0, 5)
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

type YouTubePlaylistPage = Awaited<ReturnType<Innertube['music']['getPlaylist']>>
const MAX_PLAYLIST_CURSORS = 24
const playlistContinuations = new Map<string, YouTubePlaylistPage>()
let playlistCursorSeq = 0

function storePlaylistCursor(page: YouTubePlaylistPage): string | null {
  if (!page.has_continuation) return null
  if (playlistContinuations.size >= MAX_PLAYLIST_CURSORS) {
    const oldest = playlistContinuations.keys().next().value
    if (oldest) playlistContinuations.delete(oldest)
  }
  const token = `ytc:${++playlistCursorSeq}`
  playlistContinuations.set(token, page)
  return token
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
        cursor: null,
      }
    }
    const playlist = await yt.music.getPlaylist(id)
    const header = playlist.header as any
    return {
      ok: true,
      id,
      kind,
      title: header?.title?.toString() ?? '',
      subtitle: header?.strapline_text_one?.toString() || header?.subtitle?.toString() || header?.author?.name || '',
      thumbnail: pickThumb(header?.thumbnail?.contents ?? header?.thumbnails),
      tracks: nonNull((playlist.items ?? []).map((n) => toTrack(n))),
      cursor: storePlaylistCursor(playlist),
    }
  } catch (error) {
    return { ok: false, message: message(error) }
  }
}

export async function getCollectionMore(cursor: string): Promise<CollectionPageResult> {
  const page = playlistContinuations.get(cursor)
  if (!page) return { ok: false, message: 'Sesión de paginación caducada; vuelve a abrir la lista' }
  try {
    const next = await page.getContinuation()
    playlistContinuations.delete(cursor)
    return {
      ok: true,
      tracks: nonNull((next.items ?? []).map((n) => toTrack(n))),
      cursor: storePlaylistCursor(next),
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

/** Saca los elementos de las rejillas y estanterías de la biblioteca. */
function unwrapLibrary(contents: unknown[] | null | undefined): unknown[] {
  const out: unknown[] = []
  for (const node of contents ?? []) {
    const inner = (node as { items?: unknown[]; contents?: unknown[] } | null)
    if (Array.isArray(inner?.items)) out.push(...inner.items)
    else if (Array.isArray(inner?.contents)) out.push(...inner.contents)
    else out.push(node)
  }
  return out
}

export async function youtubeLibrary(): Promise<LibraryShelf> {
  try {
    const yt = await youtubeClient()
    if (!yt.session.logged_in) return { provider: 'youtube', items: [], error: null }
    const items: MusicItem[] = [
      { id: 'LM', type: 'playlist', title: 'Me gusta', subtitle: 'Tus canciones favoritas', thumbnail: null },
    ]
    const library = await yt.music.getLibrary()
    const seen = new Set<string>(['VLLM', 'LM'])
    const add = (nodes: unknown[] | undefined) => {
      for (const node of nodes ?? []) {
        const item = toItem(node)
        if (item && (item.type === 'playlist' || item.type === 'album') && !seen.has(item.id)) {
          seen.add(item.id)
          items.push(item)
        }
      }
    }
    add(unwrapLibrary(library.contents))
    try {
      // Los álbumes guardados están en otra pestaña de la biblioteca.
      // El nombre de la pestaña llega en el idioma del sistema («Álbumes»).
      const albums = library.filters.find((f) => /^(albums|álbumes|álbuns|alben)$/i.test(f.trim())) ?? 'Albums'
      add(unwrapLibrary((await library.applyFilter(albums)).contents))
    } catch {
      // Sin álbumes guardados.
    }
    return { provider: 'youtube', items, error: null }
  } catch (error) {
    return { provider: 'youtube', items: [], error: message(error) }
  }
}

/** Id del artista que mejor encaja con un nombre (los enlaces de la barra sólo tienen el nombre). */
export async function findArtistId(name: string): Promise<string | null> {
  const yt = await youtubeClient()
  const first = name.split(/,| & | feat\. /i)[0]?.trim()
  if (!first) return null
  const result = await yt.music.search(first.slice(0, 120), { type: 'artist' })
  const items = nonNull(shelfItems(result).map(toItem))
  const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  return (items.find((i) => norm(i.title) === norm(first)) ?? items[0])?.id ?? null
}

/** Foto y ficha de cada artista por su nombre (la bienvenida, cuando el inicio sólo trae canciones). */
export async function artistsByName(names: string[]): Promise<MusicItem[]> {
  const yt = await youtubeClient().catch(() => anonymousClient())
  const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  const found = await Promise.all(
    names.map(async (name) => {
      try {
        const result = await yt.music.search(name.slice(0, 120), { type: 'artist' })
        const items = nonNull(shelfItems(result).map(toItem)).filter((i) => i.thumbnail)
        return items.find((i) => norm(i.title) === norm(name)) ?? null
      } catch {
        return null
      }
    }),
  )
  return nonNull(found).map((i) => ({ ...i, type: 'artist' as const }))
}

/** El catálogo devuelve «N/A» o vacío cuando no hay biografía. */
function cleanDescription(text?: string): string {
  const t = (text ?? '').trim()
  return /^(n\/a|null|undefined)$/i.test(t) ? '' : t
}

export async function getArtist(id: string): Promise<ArtistResult> {
  try {
    const yt = await youtubeClient()
    const artist = await yt.music.getArtist(id)
    const header = artist.header as any
    const name = header?.title?.toString() ?? ''
    const thumbs = header?.thumbnail?.contents ?? header?.thumbnail ?? header?.foreground_thumbnail
    // Para la cabecera se quiere la foto grande, no la de 240 px.
    const big = Array.isArray(thumbs) && thumbs.length ? [...thumbs].sort((a: Thumb, b: Thumb) => (b.width ?? 0) - (a.width ?? 0))[0].url : null
    const sub = header?.subscription_button
    const listeners =
      header?.monthly_listener_count?.toString?.() ||
      sub?.subscriber_count_text?.toString?.() ||
      sub?.short_subscriber_count_text?.toString?.() ||
      ''
    let songs: Track[] = []
    const shelves: MusicSection[] = []
    for (const section of artist.sections ?? []) {
      if (section instanceof YTNodes.MusicShelf && !songs.length) {
        songs = nonNull(section.contents.map((n) => toTrack(n))).slice(0, 10)
      } else if (section instanceof YTNodes.MusicCarouselShelf) {
        const items = section.contents.map(toItem).filter((i): i is MusicItem => i !== null)
        if (items.length) {
          shelves.push({ title: section.header?.title.toString() ?? '', strapline: null, items })
        }
      }
    }
    return {
      ok: true,
      id,
      name,
      thumbnail: big,
      listeners,
      description: cleanDescription(header?.description?.toString()),
      songs,
      shelves,
      subscribed: yt.session.logged_in && sub && typeof sub.subscribed === 'boolean' ? sub.subscribed : null,
    }
  } catch (error) {
    return { ok: false, message: message(error) }
  }
}

/** Seguir o dejar de seguir con la cuenta vinculada. */
export async function setArtistSubscribed(id: string, follow: boolean): Promise<boolean> {
  const yt = await youtubeClient()
  if (!yt.session.logged_in) return false
  if (follow) await yt.interact.subscribe(id)
  else await yt.interact.unsubscribe(id)
  return true
}

/** Letra sin tiempos del catálogo; la usamos si LRCLIB no tiene nada. */
export async function catalogLyrics(videoId: string): Promise<string | null> {
  const yt = await youtubeClient()
  const shelf = await yt.music.getLyrics(videoId)
  return shelf?.description?.toString() || null
}

/** Me gusta / quitar me gusta con la cuenta vinculada; false si no hay sesión. */
/**
 * Me gusta en la cuenta vinculada, con el cliente de YouTube Music (WEB_REMIX), igual que el móvil.
 * `yt.interact.like` usa el cliente TV, que con la sesión por cookies responde 400: el corazón se
 * pintaba aquí pero nunca llegaba a la lista «Me gusta» ni, por tanto, al móvil.
 */
export async function setLiked(videoId: string, liked: boolean): Promise<boolean> {
  const yt = await youtubeClient()
  if (!yt.session.logged_in) {
    console.warn('[likes] sin cuenta vinculada: el me gusta se queda en este ordenador', videoId)
    return false
  }
  try {
    await yt.actions.execute(liked ? '/like/like' : '/like/removelike', { client: 'YTMUSIC', target: { videoId } })
    console.info(`[likes] ${liked ? 'me gusta' : 'quitado'} en la cuenta`, videoId)
    return true
  } catch (error) {
    console.error(`[likes] no se pudo ${liked ? 'dar' : 'quitar'} el me gusta`, videoId, error)
    throw error
  }
}

/**
 * Ids de «Me gusta» de la cuenta vinculada (la lista LM, la misma que sincroniza el móvil);
 * null si no hay sesión o no se pudo leer.
 */
export async function likedIds(): Promise<string[] | null> {
  const yt = await youtubeClient()
  if (!yt.session.logged_in) return null
  let playlist = await yt.music.getPlaylist('LM')
  const ids: string[] = []
  const take = (nodes: unknown[] | null | undefined) => {
    for (const n of nodes ?? []) {
      const t = toTrack(n)
      if (t?.videoId) ids.push(t.videoId)
    }
  }
  take(playlist.items)
  for (let i = 0; i < 60 && playlist.has_continuation; i++) {
    playlist = await playlist.getContinuation()
    take(playlist.items)
  }
  return ids
}

/** Videoclip de la canción: el mejor resultado de vídeos que encaje con título, artista y duración. */
export async function findMusicVideo(title: string, artists: string, duration: number | null): Promise<string | null> {
  const yt = await youtubeClient()
  const result = await yt.music.search(`${title} ${artists}`.slice(0, 200), { type: 'video' })
  const candidates = nonNull(shelfItems(result).map((n) => toTrack(n))).slice(0, 6)
  const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, ' ').trim()
  const firstArtist = norm(artists.split(',')[0] ?? '')
  const base = norm(title.split(' (')[0])
  let best: { id: string; score: number } | null = null
  for (const t of candidates) {
    if (!t.videoId) continue
    let s = 0
    if (firstArtist && norm(`${t.artists} ${t.title}`).includes(firstArtist)) s += 2
    if (base && norm(t.title).includes(base)) s += 3
    if (duration && t.duration) s += Math.abs(t.duration - duration) <= 15 ? 2 : Math.abs(t.duration - duration) > 60 ? -3 : 0
    if (/lyric|letra|audio|cover|live|en vivo/i.test(t.title) && !/lyric|letra|live|en vivo/i.test(title)) s -= 2
    if (!best || s > best.score) best = { id: t.videoId, score: s }
  }
  return best && best.score >= 4 ? best.id : null
}

// ── Playlists propias y Máquina del tiempo ─────────────────────────────────────

const plainId = (id: string): string => (id.startsWith('VL') ? id.slice(2) : id)

/** Crea una playlist en la cuenta vinculada con estas canciones. */
export async function createPlaylist(
  title: string,
  videoIds: string[],
  privacy: PlaylistPrivacy,
  description: string,
): Promise<PlaylistResult> {
  try {
    const yt = await youtubeClient()
    if (!yt.session.logged_in) return { ok: false, reason: 'no-session', message: 'Vincula tu móvil para crear playlists' }
    const res = await yt.playlist.create(title, videoIds, privacy, description || undefined)
    if (!res.success || !res.playlist_id) return { ok: false, reason: 'error', message: 'No se pudo crear la playlist' }
    return { ok: true, id: res.playlist_id }
  } catch (error) {
    return { ok: false, reason: 'error', message: message(error) }
  }
}

export async function addToPlaylist(id: string, videoIds: string[]): Promise<PlaylistResult> {
  try {
    const yt = await youtubeClient()
    if (!yt.session.logged_in) return { ok: false, reason: 'no-session', message: 'Vincula tu móvil para editar playlists' }
    await yt.playlist.addVideos(plainId(id), videoIds)
    return { ok: true, id: plainId(id) }
  } catch (error) {
    return { ok: false, reason: 'error', message: message(error) }
  }
}

/** Playlists de la cuenta a las que se puede añadir (sin «Me gusta» ni álbumes). */
export async function myPlaylists(): Promise<MyPlaylist[]> {
  const shelf = await youtubeLibrary()
  return shelf.items
    .filter((i) => i.type === 'playlist' && i.id !== 'LM')
    .map((i) => ({ id: plainId(i.id), title: i.title, thumbnail: i.thumbnail }))
}

/** «Viajar a {año}»: lo tuyo de ese año primero y luego los éxitos del año. */
export async function timeMachine(year: number): Promise<TimeTrip> {
  const mine = topOfYear(year)
  let hits: Track[] = []
  try {
    const yt = await youtubeClient()
    const res = await yt.music.search(`hits ${year}`, { type: 'song' })
    hits = nonNull(shelfItems(res).map((n) => toTrack(n)))
  } catch {
    // Sin red sólo queda lo tuyo.
  }
  const seen = new Set(mine.map((t) => t.videoId))
  const tracks = [...mine, ...hits.filter((t) => t.videoId && !seen.has(t.videoId))].slice(0, 40)
  return { year, tracks, mine: mine.length }
}
