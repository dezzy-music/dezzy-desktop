import type { ArtistResult, AudioQuality, CollectionResult, HomeResult, LibraryResult, LyricsResult, SearchResult, StreamInfo, Track } from './music'
import type {
  ChartResult,
  ChatMessage,
  DownloadsState,
  FeedMode,
  FeedResult,
  GenreShare,
  Listening,
  MapListener,
  PlayCount,
  RoomSettings,
  SocialComment,
  SocialState,
  SongStatsResult,
  TogetherEvent,
  TogetherState,
} from './sections'

/** Sesiones que el móvil puede pasar al escritorio. */
export type Provider = 'youtube' | 'spotify'

/** Lo que el renderer puede ver de una sesión vinculada. Nunca incluye cookies ni tokens. */
export interface AccountProfile {
  provider: Provider
  name: string | null
  handle: string | null
  avatar: string | null
  /** Móvil desde el que se vinculó. */
  device: string | null
  connectedAt: number
}

export type AccountsState = Record<Provider, AccountProfile | null>

/** Estado de la vinculación con el móvil. */
export type LinkState =
  | { status: 'idle' }
  /** Código y QR a la vista, esperando al móvil. */
  | { status: 'waiting'; code: string; qr: string; expiresAt: number; error?: string }
  /** El móvil ya ha encontrado este ordenador y está enviando las sesiones. */
  | { status: 'receiving'; code: string; qr: string; expiresAt: number }
  | { status: 'done'; device: string | null }
  | { status: 'error'; message: string }

/** API que el preload expone en `window.dezzy`. */
export interface DezzyApi {
  platform: string
  accounts: {
    get(): Promise<AccountsState>
    /** Borra de este ordenador todas las sesiones vinculadas. */
    unlink(): Promise<AccountsState>
    onChange(listener: (state: AccountsState) => void): () => void
  }
  link: {
    /** Genera un código nuevo (o devuelve el que sigue vigente) y espera al móvil. */
    start(): Promise<LinkState>
    cancel(): Promise<LinkState>
    onChange(listener: (state: LinkState) => void): () => void
  }
  music: {
    home(): Promise<HomeResult>
    search(query: string): Promise<SearchResult>
    collection(kind: 'album' | 'playlist', id: string): Promise<CollectionResult>
    library(): Promise<LibraryResult>
    upNext(videoId: string): Promise<Track[]>
    /** Busca la canción equivalente que se puede reproducir; null si no hay. */
    match(track: Track): Promise<string | null>
    prefetch(videoId: string): void
    artist(id: string): Promise<ArtistResult | null>
    /** Id del artista a partir de su nombre; null si no se encuentra. */
    findArtist(name: string): Promise<string | null>
    follow(id: string, follow: boolean): Promise<boolean>
    lyrics(track: Track): Promise<LyricsResult | null>
    streamInfo(videoId: string): Promise<StreamInfo | null>
  }
  prefs: {
    /** Lo que el proceso principal necesita saber de Ajustes › Reproductor y audio. */
    player(prefs: { quality?: AudioQuality; historyDays?: number }): void
  }
  history: {
    record(track: Track): void
    top(limit?: number): Promise<PlayCount[]>
    recent(limit?: number): Promise<PlayCount[]>
    clear(): Promise<void>
  }
  charts: {
    country(code: string, force?: boolean): Promise<ChartResult>
    songStats(title: string, artist: string): Promise<SongStatsResult>
    genres(tracks: Track[]): Promise<GenreShare[]>
    mapListeners(): Promise<MapListener[]>
  }
  downloads: {
    get(): Promise<DownloadsState>
    add(tracks: Track[]): Promise<DownloadsState>
    remove(videoId: string): Promise<DownloadsState>
    clearFinished(): Promise<DownloadsState>
    openFolder(): Promise<void>
    onChange(listener: (state: DownloadsState) => void): () => void
  }
  social: {
    get(): Promise<SocialState>
    feed(mode: FeedMode, until?: number, author?: string): Promise<FeedResult>
    listening(): Promise<Listening[]>
    post(text: string, track: Track | null): Promise<boolean>
    like(postId: string, author: string, liked: boolean): Promise<boolean>
    comments(postId: string): Promise<SocialComment[]>
    comment(postId: string, author: string, text: string): Promise<SocialComment | null>
    follow(pubkey: string, follow: boolean): Promise<SocialState>
    messages(peer: string): Promise<ChatMessage[]>
    send(peer: string, text: string, track: Track | null): Promise<boolean>
    markRead(peer: string): void
    onChange(listener: (state: SocialState) => void): () => void
  }
  together: {
    get(): Promise<TogetherState>
    create(name: string): Promise<TogetherState>
    join(code: string, name: string): Promise<TogetherState>
    leave(): Promise<TogetherState>
    approve(userId: string, ok: boolean): void
    kick(userId: string): void
    transferHost(userId: string): void
    chat(text: string): void
    settings(settings: Partial<RoomSettings>): void
    playback(
      action: string,
      data: { track?: Track | null; position?: number; trackId?: string; insertNext?: boolean; queue?: Track[] },
    ): void
    bufferReady(trackId: string): void
    requestSync(): void
    onEvent(listener: (event: TogetherEvent) => void): () => void
  }
  openExternal(url: string): Promise<void>
}
