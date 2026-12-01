/**
 * Biblioteca de Spotify con la sesión que manda el móvil (cookie `sp_dc`).
 *
 * El token de acceso dura ~1 h. Para renovarlo se carga el reproductor web en una ventana
 * oculta con esa cookie y se captura el token que él mismo pide. Las lecturas van por la API
 * GraphQL del reproductor web («pathfinder»), igual que en la app de Android: la API pública
 * v1 responde 429 a estos tokens. Spotify no reproduce en Dezzy; sus canciones se emparejan con
 * YouTube al sonar. Los mensajes de error no nombran el servicio: el usuario sólo ve «tu biblioteca».
 */
import { BrowserWindow, session } from 'electron'
import type { CollectionPageResult, CollectionResult, LibraryShelf, MusicItem, Track } from '@shared/music'
import { getAccount } from '../accountStore'

const WEB_URL = 'https://open.spotify.com'
const PATHFINDER = 'https://api-partner.spotify.com/pathfinder/v2/query'
const TOKEN_TIMEOUT_MS = 25_000
const TOKEN_TTL_MS = 45 * 60 * 1000
const MAX_RETRIES = 2

/**
 * Hashes de las consultas persistentes del reproductor web: el actual y el anterior. Si Spotify
 * retira uno, se prueba el siguiente. Mismo registro que la app de Android (2026-07-11).
 */
const HASHES = {
  profileAttributes: [
    'b197b5adb4b761690f76ad9d9fb278c14c14e7331f357c04a56e7001af7106e0',
    '53bcb064f6cd18c23f752bc324a791194d20df612d8e1239c735144ab0399ced',
  ],
  libraryV3: [
    '973e511ca44261fda7eebac8b653155e7caee3675abb4fb110cc1b8c78b091c3',
    '2de10199b2441d6e4ae875f27d2db361020c399fb10b03951120223fbed10b08',
  ],
  fetchPlaylist: [
    'a65e12194ed5fc443a1cdebed5fabe33ca5b07b987185d63c72483867ad13cb4',
    '32b05e92e438438408674f95d0fdad8082865dc32acd55bd97f5113b8579092b',
  ],
  fetchLibraryTracks: ['087278b20b743578a6262c2b0b4bcd20d879c503cc359a2285baf083ef944240'],
  searchSuggestions: ['556f5a15b2fdd3a7113ffd377ad9805e38a3a27b8bb1ca7d6d76bad54aa8ee12'],
} as const

type Operation = keyof typeof HASHES

let token: { value: string; spDc: string; expiresAt: number } | null = null
let pendingToken: Promise<string> | null = null

function chromeUserAgent(): string {
  const os =
    process.platform === 'darwin'
      ? 'Macintosh; Intel Mac OS X 10_15_7'
      : process.platform === 'linux'
        ? 'X11; Linux x86_64'
        : 'Windows NT 10.0; Win64; x64'
  return `Mozilla/5.0 (${os}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${process.versions.chrome} Safari/537.36`
}

async function captureToken(spDc: string): Promise<string> {
  const partition = `spotify-token-${Date.now()}`
  const ses = session.fromPartition(partition, { cache: false })
  ses.setUserAgent(chromeUserAgent())
  await ses.cookies.set({
    url: WEB_URL,
    domain: '.spotify.com',
    name: 'sp_dc',
    value: spDc,
    secure: true,
    httpOnly: true,
    sameSite: 'no_restriction',
  })
  const win = new BrowserWindow({
    show: false,
    webPreferences: { partition, sandbox: true, contextIsolation: true, nodeIntegration: false },
  })
  win.webContents.setAudioMuted(true)
  try {
    return await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error('Tu biblioteca no responde; vuelve a vincular el móvil')),
        TOKEN_TIMEOUT_MS,
      )
      ses.webRequest.onBeforeSendHeaders({ urls: ['https://*.spotify.com/*'] }, (details, callback) => {
        const auth = details.requestHeaders['authorization'] ?? details.requestHeaders['Authorization']
        if (auth?.startsWith('Bearer ')) {
          clearTimeout(timer)
          resolve(auth.slice(7))
        }
        callback({ requestHeaders: details.requestHeaders })
      })
      win.loadURL(WEB_URL + '/').catch(() => undefined)
    })
  } finally {
    if (!win.isDestroyed()) win.destroy()
    await ses.clearStorageData().catch(() => undefined)
  }
}

async function accessToken(force = false): Promise<string> {
  const spDc = getAccount('spotify')?.secret
  if (!spDc) throw new Error('No hay ninguna sesión vinculada')
  if (!force && token && token.spDc === spDc && Date.now() < token.expiresAt) return token.value
  pendingToken ??= captureToken(spDc)
    .then((value) => {
      token = { value, spDc, expiresAt: Date.now() + TOKEN_TTL_MS }
      return value
    })
    .finally(() => (pendingToken = null))
  return pendingToken
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function query(operationName: Operation, sha256Hash: string, variables: object, bearer: string): Promise<Response> {
  return fetch(PATHFINDER, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${bearer}`,
      'Content-Type': 'application/json;charset=UTF-8',
      Accept: 'application/json',
      'app-platform': 'WebPlayer',
      Origin: WEB_URL,
      Referer: WEB_URL + '/',
      'User-Agent': chromeUserAgent(),
    },
    body: JSON.stringify({
      variables,
      operationName,
      extensions: { persistedQuery: { version: 1, sha256Hash } },
    }),
  })
}

/** Lanza una consulta probando cada hash; reintenta los 401 con token nuevo y los 429 tras esperar. */
async function gql<T>(operation: Operation, variables: object): Promise<T> {
  let lastError = 'Tu biblioteca no responde'
  for (const hash of HASHES[operation]) {
    let renewed = false
    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      const res = await query(operation, hash, variables, await accessToken(renewed))
      if (res.status === 401 && !renewed) {
        renewed = true
        continue
      }
      if (res.status === 429) {
        const wait = Math.min(30, Math.max(1, Number(res.headers.get('retry-after')) || 2))
        lastError = 'Tu biblioteca pide esperar un momento; vuelve a intentarlo enseguida'
        if (attempt < MAX_RETRIES) {
          await sleep(wait * 1000)
          continue
        }
        throw new Error(lastError)
      }
      if (!res.ok) {
        // 412 y 400 suelen ser un hash retirado: se prueba el siguiente.
        lastError = `Tu biblioteca respondió ${res.status}`
        break
      }
      const body = (await res.json()) as { data?: T; errors?: { message?: string }[] }
      if (body.errors?.some((e) => /PersistedQueryNotFound/i.test(e.message ?? ''))) break
      if (body.data) return body.data
      lastError = body.errors?.[0]?.message ?? lastError
      break
    }
  }
  throw new Error(lastError)
}

interface GqlSource {
  url?: string
  width?: number | null
}
interface GqlTrack {
  __typename?: string
  name?: string
  duration?: { totalMilliseconds?: number }
  artists?: { items?: { profile?: { name?: string } }[] }
  albumOfTrack?: { name?: string; coverArt?: { sources?: GqlSource[] } }
}
interface GqlPlaylist {
  __typename?: string
  name?: string
  images?: { items?: { sources?: GqlSource[] }[] }
  ownerV2?: { data?: { name?: string } }
}

function pickImage(sources: GqlSource[] | null | undefined): string | null {
  const usable = (sources ?? []).filter((s): s is GqlSource & { url: string } => typeof s.url === 'string')
  if (!usable.length) return null
  const sorted = [...usable].sort((a, b) => (a.width ?? 0) - (b.width ?? 0))
  return (sorted.find((s) => (s.width ?? 640) >= 240) ?? sorted[sorted.length - 1]).url
}

function trackId(uri: string | undefined): string | null {
  return uri?.startsWith('spotify:track:') ? uri.slice('spotify:track:'.length) : null
}

function toTrack(uri: string | undefined, t: GqlTrack | null | undefined): Track | null {
  if (!t?.name || (t.__typename && t.__typename !== 'Track')) return null
  // Las pistas locales no tienen equivalente que se pueda buscar.
  if (uri?.startsWith('spotify:local:')) return null
  const ms = t.duration?.totalMilliseconds
  return {
    videoId: null,
    spotifyId: trackId(uri),
    title: t.name,
    artists: (t.artists?.items ?? [])
      .map((a) => a.profile?.name)
      .filter(Boolean)
      .join(', '),
    album: t.albumOfTrack?.name ?? null,
    thumbnail: pickImage(t.albumOfTrack?.coverArt?.sources),
    duration: typeof ms === 'number' ? Math.round(ms / 1000) : null,
  }
}

/** Nombre y foto de la cuenta; null si no responde. */
export async function spotifyProfile(): Promise<{ name: string | null; avatar: string | null } | null> {
  try {
    const data = await gql<{
      me?: { profile?: { name?: string; avatar?: { sources?: GqlSource[] } | null } }
    }>('profileAttributes', {})
    const profile = data.me?.profile
    if (!profile) return null
    return { name: profile.name ?? null, avatar: pickImage(profile.avatar?.sources) }
  } catch {
    return null
  }
}

interface LibraryPage {
  me?: {
    libraryV3?: {
      totalCount?: number
      items?: { item?: { _uri?: string; data?: GqlPlaylist } }[]
    }
  }
}

export async function spotifyLibrary(): Promise<LibraryShelf> {
  if (!getAccount('spotify')) return { provider: 'spotify', items: [], error: null }
  try {
    const items: MusicItem[] = [
      { id: 'sp:liked', type: 'playlist', title: 'Canciones guardadas', subtitle: 'Tus canciones favoritas', thumbnail: null },
    ]
    const limit = 50
    for (let offset = 0; offset < 200; offset += limit) {
      const page = await gql<LibraryPage>('libraryV3', {
        filters: ['Playlists'],
        order: null,
        textFilter: '',
        features: ['LIKED_SONGS', 'YOUR_EPISODES_V2', 'PRERELEASES', 'EVENTS'],
        limit,
        offset,
        flatten: true,
        expandedFolders: [],
        folderUri: null,
        includeFoldersWhenFlattening: false,
      })
      const lib = page.me?.libraryV3
      const rows = lib?.items ?? []
      for (const row of rows) {
        const uri = row.item?._uri
        const data = row.item?.data
        if (!uri?.startsWith('spotify:playlist:') || data?.__typename !== 'Playlist' || !data.name) continue
        items.push({
          id: `sp:${uri.slice('spotify:playlist:'.length)}`,
          type: 'playlist',
          title: data.name,
          subtitle: data.ownerV2?.data?.name ?? 'Playlist',
          thumbnail: pickImage(data.images?.items?.[0]?.sources),
        })
      }
      if (rows.length < limit || offset + limit >= (lib?.totalCount ?? 0)) break
    }
    return { provider: 'spotify', items, error: null }
  } catch (error) {
    return { provider: 'spotify', items: [], error: error instanceof Error ? error.message : String(error) }
  }
}

interface PlaylistPage {
  playlistV2?: GqlPlaylist & {
    content?: {
      totalCount?: number
      items?: { itemV2?: { _uri?: string; data?: GqlTrack } }[]
    }
  }
}

interface LikedPage {
  me?: {
    library?: {
      tracks?: {
        totalCount?: number
        items?: { track?: { _uri?: string; data?: GqlTrack } }[]
      }
    }
  }
}

export async function spotifyCollection(id: string, offset = 0): Promise<CollectionResult> {
  try {
    const safeOffset = Math.max(0, Math.floor(offset))
    if (id === 'sp:liked') {
      const limit = 50
      const page = await gql<LikedPage>('fetchLibraryTracks', { offset: safeOffset, limit })
      const list = page.me?.library?.tracks
      const rows = list?.items ?? []
      const tracks = rows.map((row) => toTrack(row.track?._uri, row.track?.data)).filter((t): t is Track => t !== null)
      const totalCount = typeof list?.totalCount === 'number' ? list.totalCount : null
      const nextOffset = safeOffset + rows.length
      const hasMore = rows.length >= limit && (totalCount === null || nextOffset < totalCount)
      return {
        ok: true,
        id,
        kind: 'playlist',
        title: 'Canciones guardadas',
        subtitle: 'Tus canciones favoritas',
        thumbnail: null,
        tracks,
        cursor: hasMore ? `sp:liked@${nextOffset}` : null,
        totalCount,
      }
    }

    const playlistId = id.slice(3)
    if (!/^[A-Za-z0-9]+$/.test(playlistId)) throw new Error('Playlist no válida')
    const limit = 100
    const page = await gql<PlaylistPage>('fetchPlaylist', {
      uri: `spotify:playlist:${playlistId}`,
      offset: safeOffset,
      limit,
      enableWatchFeedEntrypoint: false,
    })
    const playlist = page.playlistV2
    if (!playlist) throw new Error('No he encontrado esta playlist')
    const rows = playlist.content?.items ?? []
    const tracks = rows.map((row) => toTrack(row.itemV2?._uri, row.itemV2?.data)).filter((t): t is Track => t !== null)
    const totalCount = typeof playlist.content?.totalCount === 'number' ? playlist.content.totalCount : null
    const nextOffset = safeOffset + rows.length
    const hasMore = rows.length >= limit && (totalCount === null || nextOffset < totalCount)
    return {
      ok: true,
      id,
      kind: 'playlist',
      title: playlist.name ?? 'Playlist',
      subtitle: playlist.ownerV2?.data?.name ?? '',
      thumbnail: pickImage(playlist.images?.items?.[0]?.sources),
      tracks,
      cursor: hasMore ? `${id}@${nextOffset}` : null,
      totalCount,
    }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}

export async function spotifyCollectionMore(cursor: string): Promise<CollectionPageResult> {
  const at = cursor.lastIndexOf('@')
  if (at <= 0) return { ok: false, message: 'Cursor de paginación no válido' }
  const id = cursor.slice(0, at)
  const offset = Number(cursor.slice(at + 1))
  if (!id.startsWith('sp:') || !Number.isFinite(offset) || offset <= 0) {
    return { ok: false, message: 'Cursor de paginación no válido' }
  }
  const page = await spotifyCollection(id, offset)
  if (!page.ok) return { ok: false, message: page.message }
  return { ok: true, tracks: page.tracks, cursor: page.cursor ?? null }
}

/** Primer `spotify:track:` que aparezca en la respuesta, sea cual sea su forma. */
function firstTrackId(node: unknown, depth = 0): string | null {
  if (depth > 12 || node === null || typeof node !== 'object') return null
  for (const value of Object.values(node as Record<string, unknown>)) {
    if (typeof value === 'string' && value.startsWith('spotify:track:')) return value.slice(14)
    const found = firstTrackId(value, depth + 1)
    if (found) return found
  }
  return null
}

/**
 * Id de la canción para sus estadísticas por país (igual que `Spotify.searchTrackId` en
 * Android). Devuelve `undefined` si no hay sesión vinculada y null si no la encuentra.
 */
export async function spotifySearchTrackId(q: string): Promise<string | null | undefined> {
  if (!getAccount('spotify')?.secret) return undefined
  const data = await gql<unknown>('searchSuggestions', { query: q.slice(0, 200), limit: 5 })
  const id = firstTrackId(data)
  return id && /^[A-Za-z0-9]{22}$/.test(id) ? id : null
}
