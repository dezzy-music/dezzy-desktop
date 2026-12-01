/** Google Cast (Chromecast, teles y altavoces): tipos que comparten el proceso principal y la interfaz. */

export type CastKind = 'tv' | 'speaker' | 'group'
export type CastDisplayMode = 'now_playing' | 'lyrics' | 'canvas' | 'video'

export interface DlnaDevice {
  id: string
  name: string
  ip: string
}

export interface WifiCastState {
  running: boolean
  joinUrl: string | null
  qrDataUrl: string | null
  clientCount: number
  mode: CastDisplayMode
  showQr: boolean
  dlnaDevices: DlnaDevice[]
  activeDlnaId: string | null
}

/** Un Chromecast, tele o altavoz encontrado en la red local. */
export interface CastDevice {
  id: string
  name: string
  /** Modelo tal como lo anuncia («Chromecast», «Google Nest Mini»…). */
  model: string
  kind: CastKind
}

export type CastPlayerState = 'PLAYING' | 'PAUSED' | 'BUFFERING' | 'IDLE'

/** Transmisión abierta con un dispositivo. */
export interface CastSession {
  deviceId: string
  name: string
  kind: CastKind
  status: 'connecting' | 'connected'
  playerState: CastPlayerState | null
  /** Segundos de la canción en el instante `at` (reloj local, ms). */
  time: number | null
  at: number
  /** Volumen del dispositivo, 0–1. */
  volume: number | null
  videoId: string | null
}

export interface CastState {
  searching: boolean
  devices: CastDevice[]
  session: CastSession | null
  /** Último fallo, para enseñarlo en el panel. */
  error: string | null
  wifi: WifiCastState
}

/** Canción que se manda al dispositivo. */
export interface CastLoad {
  videoId: string
  title: string
  artist: string
  album: string | null
  thumbnail: string | null
  /** Segundo por el que empezar. */
  at: number
  playing: boolean
}

export interface CastApi {
  get(): Promise<CastState>
  search(): void
  connect(id: string): Promise<{ ok: boolean; message?: string }>
  load(load: CastLoad): void
  play(): void
  pause(): void
  seek(seconds: number): void
  volume(level: number): void
  /** Cierra la transmisión (la tele vuelve a su pantalla de inicio). */
  stop(): void
  startWifi(): Promise<WifiCastState>
  stopWifi(): void
  setDisplayMode(mode: CastDisplayMode): void
  setShowQr(show: boolean): void
  connectDlna(id: string): Promise<{ ok: boolean; message?: string }>
  stopDlna(): void
  syncWifi(state: { track: CastLoad | null; playing: boolean; pos: number }): void
  onState(listener: (state: CastState) => void): () => void
}
