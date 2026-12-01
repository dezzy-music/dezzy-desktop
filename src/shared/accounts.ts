import type { CastApi } from './cast'
import type { ConnectApi } from './connect'
import type { LogEntry } from './logs'
import type { DjKeyCheck, DjProvider, DjState, DjStyle, DjVoiceTry } from './dj'
import type { AboutInfo, BackgroundResult, DesktopCommand, DesktopIcons, DesktopPrefs, DesktopState, DisplaySyncInfo, IntegrationsState, NowPlayingInfo, ReleaseNote } from './desktop'
import type { ArtistResult, AudioQuality, CollectionPageResult, CollectionResult, HomeResult, LibraryResult, LyricsCandidate, LyricsResult, MusicItem, SearchResult, StreamInfo, Track } from './music'
import type {
  ChartGenre,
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
  PublicRoom,
  RoomTheme,
  SocialComment,
  ProfileStats,
  SocialState,
  SongStatsResult,
  TogetherEvent,
  TogetherState,
  DayListen,
  DownloadPrefs,
  MyPlaylist,
  PlaylistPrivacy,
  PlaylistResult,
  StatsPeriod,
  StatsResult,
  TimeTrip,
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
    /** `filter` es uno de `HomeResult.filters`; sin él, «Todo». */
    home(filter?: string | null): Promise<HomeResult>
    search(query: string): Promise<SearchResult>
    collection(kind: 'album' | 'playlist', id: string): Promise<CollectionResult>
    collectionMore(cursor: string): Promise<CollectionPageResult>
    library(): Promise<LibraryResult>
    upNext(videoId: string): Promise<Track[]>
    /** Busca la canción equivalente que se puede reproducir; null si no hay. */
    match(track: Track): Promise<string | null>
    prefetch(videoId: string): void
    artist(id: string): Promise<ArtistResult | null>
    /** Id del artista a partir de su nombre; null si no se encuentra. */
    findArtist(name: string): Promise<string | null>
    /** Artistas (con foto) a partir de sus nombres. */
    artistsByName(names: string[]): Promise<MusicItem[]>
    follow(id: string, follow: boolean): Promise<boolean>
    lyrics(track: Track, opts?: { force?: boolean; provider?: string }): Promise<LyricsResult | null>
    searchLyrics(query: { title: string; artist: string; album?: string | null; duration?: number | null; videoId?: string | null }): Promise<LyricsCandidate[]>
    clearLyricsCache(key: string): Promise<void>
    streamInfo(videoId: string): Promise<StreamInfo | null>
    /** Me gusta en la cuenta vinculada; false si no hay sesión. */
    like(videoId: string, liked: boolean): Promise<boolean>
    /** «Me gusta» de la cuenta vinculada; null sin sesión. */
    likedIds(): Promise<string[] | null>
    /** Id del videoclip de la canción; null si no hay uno claro. */
    findVideo(track: Track): Promise<string | null>
    /** Traduce línea a línea al idioma indicado; null si falla. */
    translate(lines: string[], lang: string): Promise<string[] | null>
  }
  /** Mini reproductor (ventana aparte, siempre encima). */
  mini: {
    open(): void
    /** Ventana principal → mini. */
    state(state: MiniState): void
    /** Mini → ventana principal. */
    command(command: MiniCommand, arg?: number | string): void
    onState(listener: (state: MiniState) => void): () => void
    onCommand(listener: (command: { command: MiniCommand; arg: number | null }) => void): () => void
    onClosed(listener: () => void): () => void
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
    /** Segundos escuchados de verdad de una canción (para Estadísticas). */
    listen(track: Track, seconds: number): void
    stats(period: StatsPeriod): Promise<StatsResult>
    /** Lo que sonó hace `daysAgo` días (0 = hoy). */
    day(daysAgo: number): Promise<DayListen[]>
    timeMachine(year: number): Promise<TimeTrip>
  }
  playlists: {
    create(title: string, videoIds: string[], privacy: PlaylistPrivacy, description: string): Promise<PlaylistResult>
    add(playlistId: string, videoIds: string[]): Promise<PlaylistResult>
    mine(): Promise<MyPlaylist[]>
  }
  charts: {
    country(code: string, force?: boolean): Promise<ChartResult>
    /** Top de un género en un país ('ZZ' = mundial). */
    genre(code: string, genre: ChartGenre, force?: boolean): Promise<ChartResult>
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
    setPaused(paused: boolean): Promise<DownloadsState>
    retryFailed(): Promise<DownloadsState>
    setPrefs(prefs: Partial<DownloadPrefs>): Promise<DownloadsState>
    chooseFolder(): Promise<DownloadsState>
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
    /** Seguidores y seguidos de un perfil (cuentan los relés, puede tardar). */
    stats(pubkey: string): Promise<ProfileStats>
    /** Sube una foto o un video al almacén de fotos de la red (Blossom). URL o null. */
    upload(bytes: Uint8Array, mime: string): Promise<string | null>
    /** Cambia mi portada: URL o `preset:<id>`, más el video en bucle opcional. */
    setBanner(banner: string | null, video: string | null): Promise<{ ok: true; state: SocialState } | { ok: false; message: string }>
    onChange(listener: (state: SocialState) => void): () => void
  }
  together: {
    get(): Promise<TogetherState>
    /** `isPublic` la anuncia en «Salas públicas» (también en el móvil). */
    create(name: string, isPublic?: boolean, theme?: RoomTheme): Promise<TogetherState>
    /** Salas públicas abiertas; null si el servidor no responde. */
    rooms(): Promise<PublicRoom[] | null>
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
    /** Dónde va este oyente (posición en ms), para el panel del anfitrión. */
    report(r: { trackId: string; position: number; playing: boolean; buffering: boolean }): void
    requestSync(): void
    /** QR (data URL) con el enlace de la sala, el mismo que comparte el móvil. */
    qr(code: string): Promise<string>
    vote(suggestionId: string, vote: boolean): void
    decide(suggestionId: string, ok: boolean): void
    onEvent(listener: (event: TogetherEvent) => void): () => void
  }
  openExternal(url: string): Promise<void>
  connect: ConnectApi
  cast: CastApi
  desktop: {
    get(): Promise<DesktopState>
    setPrefs(patch: Partial<DesktopPrefs>): Promise<DesktopState>
    resetShortcuts(): Promise<DesktopState>
    /** Cierra y vuelve a abrir Dezzy. */
    relaunch(): Promise<void>
    icons(icons: Partial<DesktopIcons>): void
    /** Lo que suena; `leader` = este ordenador manda (sólo él hace scrobble). */
    nowPlaying(info: NowPlayingInfo, leader: boolean): void
    /** Frecuencia de actualización del monitor y estado de aceleración por hardware. */
    displaySync(): Promise<DisplaySyncInfo>
    onDisplaySync(listener: (info: DisplaySyncInfo) => void): () => void
    onCommand(listener: (command: DesktopCommand) => void): () => void
  }
  appearance: {
    /** Imagen o video del PC; null si se cancela. */
    pickBackground(kind: 'image' | 'video'): Promise<BackgroundResult | null>
    backgroundFromUrl(url: string): Promise<BackgroundResult>
    clearBackground(): Promise<void>
  }
  integrations: {
    get(): Promise<IntegrationsState>
    discord(patch: { enabled?: boolean; showCover?: boolean }): Promise<IntegrationsState>
    lastfmConnect(): Promise<IntegrationsState>
    lastfmDisconnect(): Promise<IntegrationsState>
    lbConnect(token: string): Promise<IntegrationsState>
    lbDisconnect(): Promise<IntegrationsState>
    scrobble(track: Track, startedAt: number, duration: number): void
    onChange(listener: (state: IntegrationsState) => void): () => void
  }
  /** DJ Dezzy. Las claves sólo se mandan para guardarlas o comprobarlas; nunca vuelven. */
  dj: {
    get(): Promise<DjState>
    checkGemini(key: string): Promise<DjKeyCheck>
    checkVoice(provider: DjProvider, key: string): Promise<DjKeyCheck>
    saveGemini(key: string): Promise<DjState>
    saveVoice(provider: DjProvider, key: string, voice: string, voiceName: string): Promise<DjState>
    forgetVoice(): Promise<DjState>
    forgetGemini(): Promise<DjState>
    /** Texto de Gemini con la clave guardada; null sin clave o si falla. */
    write(prompt: string, json?: boolean, maxTokens?: number): Promise<string | null>
    /** MP3 con la voz guardada (o la de prueba); null = usar la voz del sistema. */
    speak(text: string, style: DjStyle, trial?: DjVoiceTry | null): Promise<Uint8Array | null>
    preview(url: string): Promise<Uint8Array | null>
  }
  about: {
    get(): Promise<AboutInfo>
    check(): Promise<AboutInfo>
    download(): Promise<AboutInfo>
    setCheckOnStart(on: boolean): Promise<AboutInfo>
    notes(): Promise<ReleaseNote[]>
    install(): void
    report(): void
    onChange(listener: (info: AboutInfo) => void): () => void
  }
  /** Registros en vivo de reproducción y errores (Ajustes › Registros). */
  logs: {
    /** Lo guardado hasta ahora; además empieza a mandar los nuevos a onEntries. */
    get(): Promise<LogEntry[]>
    onEntries(listener: (entries: LogEntry[]) => void): () => void
    unsubscribe(): void
    clear(): void
    /** Copia el texto al portapapeles desde el proceso principal. */
    copy(text: string): Promise<boolean>
  }
}

export type MiniCommand = 'toggle' | 'next' | 'prev' | 'seek' | 'like' | 'expand' | 'size' | 'ready'

/** Lo que pinta el mini reproductor. */
export interface MiniState {
  title: string
  artists: string
  thumbnail: string | null
  playing: boolean
  loading: boolean
  position: number
  duration: number
  liked: boolean
  /** Línea de la letra que suena y la siguiente (si hay letra sincronizada). */
  line: string | null
  next: string | null
  tint: string | null
}
