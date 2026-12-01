/** Dezzy Connect: tipos que comparten el proceso principal y la interfaz. */

export type DeviceKind = 'pc' | 'phone'

/** Resumen ligero de lo que suena en otro Dezzy de la red. */
export interface ConnectNow {
  id: string
  title: string
  artists: string
  playing: boolean
}

/** Un Dezzy de tu grupo (vinculado con el mismo móvil). */
export interface ConnectDevice {
  id: string
  name: string
  kind: DeviceKind
  /** Respondió hace poco en la red local. */
  available: boolean
  /** Hay conexión abierta con él ahora mismo. */
  connected: boolean
  /** Canción puesta en ese dispositivo, si tiene alguna activa. */
  now: ConnectNow | null
}

export interface ConnectPeer {
  id: string
  name: string
  kind: DeviceKind
  incoming: boolean
  rtt: number | null
}

export interface ConnectState {
  /** Este ordenador tiene la clave de grupo (llega al vincular el móvil). */
  ready: boolean
  searching: boolean
  self: { id: string; name: string }
  devices: ConnectDevice[]
  /** Dispositivos con conexión abierta (hasta 3 a la vez). */
  peers: ConnectPeer[]
  /** El primero de `peers` (compatibilidad). */
  peer: ConnectPeer | null
  /** Ida y vuelta medida con `peer`, en ms. */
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

export type ControlScope = 'all' | 'one'

export type ConnectCommand =
  | { op: 'toggle' | 'next' | 'prev' }
  | { op: 'play' | 'pause' }
  | { op: 'seek'; pos: number }
  | { op: 'vol'; v: number }
  | { op: 'playAt'; index: number }
  /** Salta a esa canción de la cola si no suena ya. */
  | { op: 'playTrack'; id: string }
  /** Sólo pide que el otro mande su estado. */
  | { op: 'sync' }
  | { op: 'load'; queue: ConnectTrack[]; index: number }
  | { op: 'radio'; track: ConnectTrack }
  | { op: 'queue'; queue: ConnectTrack[]; index: number }

export type ConnectJoinMode = 'remote' | 'pull' | 'follow'

/** Mensajes entre dispositivos una vez abierta la conexión. */
export type ConnectMessage =
  /** «Reproduce esto»: allí solo o en los dos a la vez. */
  /** `ctl`: si todos pueden controlar («all») o sólo el centro («one»). */
  | { t: 'take'; mode: ConnectMode; pb: ConnectPlayback; ctl?: ControlScope; offset?: number }
  | { t: 'state'; pb: ConnectPlayback; ctl?: ControlScope }
  | { t: 'cmd'; cmd: ConnectCommand }
  /** Pide entrar a la reproducción que ya suena en el otro dispositivo. */
  | { t: 'join'; mode: ConnectJoinMode }
  /** Devuelve la cola y posición actuales al dispositivo que pidió «pull». */
  | { t: 'handoff'; pb: ConnectPlayback }
  /** Deja de sonar; la conexión se cierra después. */
  | { t: 'stop' }
  /** Diferencia medida por quien sigue al otro (ms) y su volumen. */
  | { t: 'drift'; ms: number; vol: number }
  /** Ajuste manual de sincronía, en ms. */
  | { t: 'offset'; ms: number }
  /** El centro avisa de quién acaba de tocar la música. */
  | { t: 'ctrl'; by: string; name: string; op: string }

export type ConnectEvent =
  | { type: 'state'; state: ConnectState }
  /** `from` y `name`: el dispositivo que lo mandó. */
  | { type: 'message'; message: ConnectMessage; from: string; name: string }

export interface ConnectApi {
  get(): Promise<ConnectState>
  /** Busca durante unos segundos (al abrir el panel). */
  search(): void
  open(id: string): Promise<{ ok: true } | { ok: false; message: string }>
  /** A todos los conectados, sólo a `to`, o a todos menos `except`. */
  send(message: ConnectMessage, to?: string, except?: string): void
  /** Cierra la conexión con `id`, o con todos. */
  close(id?: string): void
  forget(id: string): void
  /** Publica qué canción está puesta aquí para que otros Dezzy puedan entrar o continuar. */
  setNow(now: ConnectNow | null): void
  onEvent(listener: (event: ConnectEvent) => void): () => void
}
