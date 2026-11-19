import type { Track } from './music'

/** Código de país ISO 3166-1 alfa-2; `ZZ` es el top mundial (igual que en Android). */
export const GLOBAL = 'ZZ'

export interface Country {
  code: string
  name: string
  lat: number
  lng: number
}

/** Los mismos países que el Mapa musical de Android (`MusicMapScreen.kt`). */
export const COUNTRIES: Country[] = [
  { code: 'US', name: 'Estados Unidos', lat: 39.8, lng: -98.6 },
  { code: 'MX', name: 'México', lat: 23.6, lng: -102.5 },
  { code: 'ES', name: 'España', lat: 40.4, lng: -3.7 },
  { code: 'GB', name: 'Reino Unido', lat: 54.0, lng: -2.0 },
  { code: 'BR', name: 'Brasil', lat: -14.2, lng: -51.9 },
  { code: 'AR', name: 'Argentina', lat: -38.4, lng: -63.6 },
  { code: 'CO', name: 'Colombia', lat: 4.6, lng: -74.1 },
  { code: 'CL', name: 'Chile', lat: -35.7, lng: -71.5 },
  { code: 'FR', name: 'Francia', lat: 46.6, lng: 2.2 },
  { code: 'DE', name: 'Alemania', lat: 51.2, lng: 10.4 },
  { code: 'IT', name: 'Italia', lat: 41.9, lng: 12.6 },
  { code: 'JP', name: 'Japón', lat: 36.2, lng: 138.3 },
  { code: 'KR', name: 'Corea del Sur', lat: 35.9, lng: 127.8 },
  { code: 'IN', name: 'India', lat: 20.6, lng: 78.9 },
  { code: 'CA', name: 'Canadá', lat: 56.1, lng: -106.3 },
  { code: 'AU', name: 'Australia', lat: -25.3, lng: 133.8 },
  { code: 'PE', name: 'Perú', lat: -9.2, lng: -75.0 },
  { code: 'EC', name: 'Ecuador', lat: -1.8, lng: -78.2 },
  { code: 'BO', name: 'Bolivia', lat: -16.3, lng: -63.6 },
  { code: 'PY', name: 'Paraguay', lat: -23.4, lng: -58.4 },
  { code: 'UY', name: 'Uruguay', lat: -32.5, lng: -55.8 },
  { code: 'GT', name: 'Guatemala', lat: 15.8, lng: -90.2 },
  { code: 'SV', name: 'El Salvador', lat: 13.8, lng: -88.9 },
  { code: 'HN', name: 'Honduras', lat: 15.2, lng: -86.2 },
  { code: 'CR', name: 'Costa Rica', lat: 9.7, lng: -83.8 },
  { code: 'DO', name: 'República Dominicana', lat: 18.7, lng: -70.2 },
  { code: 'PT', name: 'Portugal', lat: 39.4, lng: -8.2 },
  { code: 'NL', name: 'Países Bajos', lat: 52.1, lng: 5.3 },
  { code: 'SE', name: 'Suecia', lat: 62.0, lng: 15.0 },
  { code: 'PL', name: 'Polonia', lat: 51.9, lng: 19.1 },
  { code: 'UA', name: 'Ucrania', lat: 48.4, lng: 31.2 },
  { code: 'RU', name: 'Rusia', lat: 61.5, lng: 95.0 },
  { code: 'TR', name: 'Turquía', lat: 39.0, lng: 35.2 },
  { code: 'EG', name: 'Egipto', lat: 26.8, lng: 30.8 },
  { code: 'SA', name: 'Arabia Saudí', lat: 23.9, lng: 45.1 },
  { code: 'NG', name: 'Nigeria', lat: 9.1, lng: 8.7 },
  { code: 'ZA', name: 'Sudáfrica', lat: -30.6, lng: 22.9 },
  { code: 'PH', name: 'Filipinas', lat: 12.9, lng: 121.8 },
  { code: 'ID', name: 'Indonesia', lat: -0.8, lng: 113.9 },
  { code: 'NZ', name: 'Nueva Zelanda', lat: -40.9, lng: 174.9 },
]

export const COUNTRY_CODES = new Set(COUNTRIES.map((c) => c.code))

export function countryName(code: string): string {
  if (code === GLOBAL) return 'Mundial'
  return COUNTRIES.find((c) => c.code === code)?.name ?? code
}

/** Bandera como imagen: Windows no pinta los emoji de banderas. */
export function flagUrl(code: string): string | null {
  if (code === GLOBAL || !/^[A-Z]{2}$/.test(code)) return null
  return `https://flagcdn.com/w40/${code.toLowerCase()}.png`
}

// ── Charts ─────────────────────────────────────────────────────────────────────

/** Géneros del Mapa musical. «all» es el top general del país. */
export type ChartGenre = 'all' | 'pop' | 'latino' | 'regional' | 'rock' | 'hiphop' | 'electronica' | 'kpop' | 'alternativa'
export const CHART_GENRES: [ChartGenre, string][] = [
  ['all', 'General'],
  ['pop', 'Pop'],
  ['latino', 'Latino'],
  ['regional', 'Regional mexicano'],
  ['rock', 'Rock'],
  ['hiphop', 'Hip-Hop'],
  ['electronica', 'Electrónica'],
  ['kpop', 'K-pop'],
  ['alternativa', 'Alternativa'],
]
export const isChartGenre = (g: unknown): g is ChartGenre => CHART_GENRES.some(([k]) => k === g)

export interface ChartEntry {
  track: Track
  rank: number
  /** Puesto en la foto anterior (al menos 20 h antes); null si es nueva. */
  previous: number | null
}

export type ChartResult =
  | { ok: true; code: string; title: string; entries: ChartEntry[]; updatedAt: number }
  | { ok: false; message: string }

export interface WeekPoint {
  date: string
  position: number
  streams: number
}

export interface CountryStats {
  code: string
  totalStreams: number
  peak: number
  peakStreams: number
  weeks: WeekPoint[]
}

export interface SongStats {
  trackId: string
  label: string | null
  countries: CountryStats[]
  today: { date: string; positions: [string, number][] } | null
}

export type SongStatsResult =
  | { kind: 'ok'; stats: SongStats }
  | { kind: 'never-charted' }
  | { kind: 'no-session' }
  | { kind: 'not-found' }
  | { kind: 'network-error' }

export interface GenreShare {
  genre: string
  share: number
}

// ── Mapa ───────────────────────────────────────────────────────────────────────

/** Alguien que comparte su zona aproximada (celda geohash de ~5 km) en la red P2P. */
export interface MapListener {
  pubkey: string
  name: string | null
  picture: string | null
  track: Track | null
  status: string
  lat: number
  lng: number
  updatedAt: number
}

// ── Historial y descargas ──────────────────────────────────────────────────────

export interface PlayCount {
  track: Track
  plays: number
  lastPlayed: number
}

// ── Estadísticas y máquina del tiempo ──────────────────────────────────────────

export type StatsPeriod = 'week' | 'month' | 'year' | 'all'

export interface StatsArtist {
  name: string
  seconds: number
  plays: number
  thumbnail: string | null
}

export interface StatsTrack {
  track: Track
  plays: number
  seconds: number
}

export interface StatsResult {
  period: StatsPeriod
  /** Segundos escuchados en el periodo. */
  seconds: number
  /** Segundos del periodo anterior del mismo tamaño; null en «Siempre». */
  prevSeconds: number | null
  plays: number
  /** Segundos por día de la semana, lunes primero. */
  weekdays: number[]
  topArtists: StatsArtist[]
  topTracks: StatsTrack[]
  /** Segundos por día de los últimos 371 días; el último es hoy. */
  heat: number[]
  /** Días seguidos con escucha (hasta hoy o ayer). */
  streak: number
  /** Primera escucha registrada (ms) o null. */
  since: number | null
}

export interface DayListen {
  track: Track
  at: number
  seconds: number
}

export interface TimeTrip {
  year: number
  tracks: Track[]
  /** Cuántas de las primeras son tuyas (escuchadas ese año). */
  mine: number
}

export type PlaylistPrivacy = 'PRIVATE' | 'UNLISTED' | 'PUBLIC'

export type PlaylistResult = { ok: true; id: string } | { ok: false; reason: 'no-session' | 'error'; message: string }

export interface MyPlaylist {
  id: string
  title: string
  thumbnail: string | null
}

export interface DownloadPrefs {
  folder: string
  /** Descargas a la vez (1–4). */
  concurrency: number
  /** Límite de espacio en GB; 0 = sin límite. */
  limitGB: number
}

export type DownloadState = 'resolving' | 'queued' | 'saving' | 'done' | 'error'

export interface DownloadItem {
  videoId: string
  track: Track
  state: DownloadState
  /** 0..1 mientras se guarda. */
  progress: number
  bytes: number
  /** Formato del archivo guardado, p. ej. «Opus 160 kbps». */
  format: string | null
  error: string | null
  addedAt: number
  finishedAt: number | null
}

export interface DownloadsState {
  items: DownloadItem[]
  folder: string
  totalBytes: number
  /** «Limpiar terminadas» esconde de la cola lo terminado antes de esta fecha. */
  queueClearedAt: number
  paused: boolean
  prefs: DownloadPrefs
  /** Espacio libre del disco de la carpeta; null si no se sabe. */
  freeBytes: number | null
  byFormat: { format: string; bytes: number; count: number }[]
}

// ── Social P2P ─────────────────────────────────────────────────────────────────

export type FeedMode = 'discover' | 'following'

export interface SocialUser {
  pubkey: string
  name: string | null
  picture: string | null
  about: string | null
  /** Portada: URL `https://` (foto o fotograma del video) o `preset:<id>` (degradado de Dezzy). */
  banner: string | null
  /** Video en bucle de la portada (sin sonido, hasta 15 s). Otras apps ven `banner`. */
  bannerVideo: string | null
}

export interface ProfileStats {
  following: number
  followers: number
}

/** Degradados de portada, los mismos que en el móvil. */
export const BANNER_PRESETS = ['tiktok', 'electric', 'dusk', 'wine'] as const
export type BannerPreset = (typeof BANNER_PRESETS)[number]

export interface SocialPost {
  id: string
  author: string
  createdAt: number
  text: string
  track: Track | null
  image: string | null
  likes: number
  comments: number
  likedByMe: boolean
}

export interface SocialComment {
  id: string
  author: string
  createdAt: number
  text: string
}

export interface Listening {
  pubkey: string
  track: Track | null
  status: string
  updatedAt: number
}

export interface ChatMessage {
  id: string
  peer: string
  fromMe: boolean
  text: string
  createdAt: number
  track: Track | null
}

export interface Conversation {
  peer: string
  last: ChatMessage
  unread: number
}

export interface SocialState {
  /** Hay identidad social pasada desde el móvil: se puede publicar, seguir y chatear. */
  linked: boolean
  me: string | null
  following: string[]
  /** Perfiles conocidos por clave pública. */
  profiles: Record<string, SocialUser>
  conversations: Conversation[]
}

export type FeedResult = { ok: true; posts: SocialPost[] } | { ok: false; message: string }

// ── Escuchar juntos ────────────────────────────────────────────────────────────

export interface RoomUser {
  id: string
  name: string
  isHost: boolean
  connected: boolean
}

export interface RoomTrack {
  id: string
  title: string
  artist: string
  album: string | null
  /** Milisegundos. */
  duration: number
  thumbnail: string | null
  suggestedBy: string | null
}

export interface RoomChat {
  id: string
  userId: string
  name: string
  text: string
  at: number
}

export interface RoomSettings {
  allowGuestsToControlPlayback: boolean
  allowGuestsToAddTracks: boolean
  requireHostApprovalToJoin: boolean
  isPublic: boolean
  /** Modo DJ: sólo el anfitrión decide lo que suena; los demás proponen y votan. */
  djModeEnabled: boolean
  /** Votos con los que una propuesta entra sola en la cola (0 = decide el anfitrión). */
  autoQueueVotes: number
}

/** Propuesta de un invitado, con sus votos a favor. */
export interface RoomSuggestion {
  id: string
  fromId: string
  fromName: string
  track: RoomTrack
  votes: number
  voters: string[]
}

export interface RoomSnapshot {
  code: string
  hostId: string
  users: RoomUser[]
  track: RoomTrack | null
  playing: boolean
  /** Posición en ms en el momento `at` (reloj local). */
  position: number
  at: number
  queue: RoomTrack[]
  settings: RoomSettings
}

/** Orden de reproducción que llega del anfitrión (o que manda este ordenador si es anfitrión). */
export interface RoomPlayback {
  action: string
  trackId: string | null
  position: number
  track: RoomTrack | null
  queue: RoomTrack[] | null
}

/** Géneros de sala, los mismos que usa el móvil (TogetherRoomTheme). */
export const ROOM_THEMES = ['MIXED', 'REGGAETON', 'POP', 'LATIN', 'LOFI', 'ROCK', 'HIP_HOP', 'RNB', 'ELECTRONIC', 'KPOP', 'JAZZ', 'CLASSICAL'] as const
export type RoomTheme = (typeof ROOM_THEMES)[number]

/** Sala pública que anuncia el servidor de Escuchar juntos. */
export interface PublicRoom {
  code: string
  hostName: string
  theme: RoomTheme
  participants: number
  trackTitle: string | null
  trackArtist: string | null
  thumbnail: string | null
}

export type TogetherState =
  | { status: 'idle'; error: string | null }
  | { status: 'connecting' }
  | { status: 'waiting'; code: string }
  | {
      status: 'in-room'
      me: string
      isHost: boolean
      room: RoomSnapshot
      chat: RoomChat[]
      pending: { id: string; name: string }[]
      suggestions: RoomSuggestion[]
    }

export type TogetherEvent =
  | { type: 'state'; state: TogetherState }
  | { type: 'playback'; playback: RoomPlayback }
