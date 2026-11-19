/** Dezzy Connect: tipos que comparten el proceso principal y la interfaz. */

export type DeviceKind = 'pc' | 'phone'

/** Un Dezzy de tu grupo (vinculado con el mismo móvil). */
export interface ConnectDevice {
  id: string
  name: string
  kind: DeviceKind
  /** Respondió hace poco en la red local. */
  available: boolean
  /** Hay conexión abierta con él ahora mismo. */
  connected: boolean
}

export interface ConnectState {
  /** Este ordenador tiene la clave de grupo (llega al vincular el móvil). */
  ready: boolean
  searching: boolean
  self: { id: string; name: string }
  devices: ConnectDevice[]
  /** Dispositivo con el que hay conexión abierta. */
  peer: { id: string; name: string; kind: DeviceKind; incoming: boolean } | null
  /** Ida y vuelta medida con el dispositivo conectado, en ms. */
  rtt: number | null
  error: string | null
}

/** Canción tal como viaja entre dispositivos (la duración, en segundos). */
export interface ConnectTrack {
  id: string
  title: string
  artists: string
  album: string | null
  thumb: string | null
  dur: number | null
}

/** Lo que suena. `at` es el reloj (ms) en que valía `pos`; al llegar ya está en el reloj local. */
export interface ConnectPlayback {
  queue: ConnectTrack[]
  index: number
  pos: number
  playing: boolean
  at: number
  vol: number
}

export type ConnectMode = 'there' | 'both'

export type ConnectCommand =
  | { op: 'toggle' | 'next' | 'prev' }
  | { op: 'play' | 'pause' }
  | { op: 'seek'; pos: number }
  | { op: 'vol'; v: number }
  | { op: 'playAt'; index: number }
  | { op: 'load'; queue: ConnectTrack[]; index: number }
  | { op: 'radio'; track: ConnectTrack }
  | { op: 'queue'; queue: ConnectTrack[]; index: number }

/** Mensajes entre dispositivos una vez abierta la conexión. */
export type ConnectMessage =
  /** «Reproduce esto»: allí solo o en los dos a la vez. */
  | { t: 'take'; mode: ConnectMode; pb: ConnectPlayback }
  | { t: 'state'; pb: ConnectPlayback }
  | { t: 'cmd'; cmd: ConnectCommand }
  /** Deja de sonar; la conexión se cierra después. */
  | { t: 'stop' }
  /** Diferencia medida por quien sigue al otro (ms) y su volumen. */
  | { t: 'drift'; ms: number; vol: number }
  /** Ajuste manual de sincronía, en ms. */
  | { t: 'offset'; ms: number }

export type ConnectEvent = { type: 'state'; state: ConnectState } | { type: 'message'; message: ConnectMessage }

export interface ConnectApi {
  get(): Promise<ConnectState>
  /** Busca durante unos segundos (al abrir el panel). */
  search(): void
  open(id: string): Promise<{ ok: true } | { ok: false; message: string }>
  send(message: ConnectMessage): void
  close(): void
  forget(id: string): void
  onEvent(listener: (event: ConnectEvent) => void): () => void
}
