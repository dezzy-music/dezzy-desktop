import type { Track } from './music'

// ── Windows: bandeja, barra de tareas, avisos y atajos ─────────────────────────

export type ShortcutId =
  | 'toggle'
  | 'next'
  | 'prev'
  | 'forward'
  | 'back'
  | 'volUp'
  | 'volDown'
  | 'like'
  | 'search'
  | 'mini'
  | 'show'

/** Atajo en formato de acelerador de Electron («Ctrl+Alt+D», «Space», «Left»). */
export interface Shortcut {
  keys: string
  /** También con Dezzy en segundo plano (sólo combinaciones con Ctrl o Alt). */
  global: boolean
}

export interface DesktopPrefs {
  closeToTray: boolean
  openAtLogin: boolean
  notifyOnChange: boolean
  shortcuts: Record<ShortcutId, Shortcut>
}

export interface DesktopState {
  prefs: DesktopPrefs
  /** Atajos globales que no se pudieron registrar porque otra app ya los usa. */
  busy: ShortcutId[]
  /** «Abrir al iniciar Windows» sólo funciona en la app instalada. */
  packaged: boolean
}

export const DEFAULT_SHORTCUTS: Record<ShortcutId, Shortcut> = {
  toggle: { keys: 'Space', global: false },
  next: { keys: 'Ctrl+Right', global: false },
  prev: { keys: 'Ctrl+Left', global: false },
  forward: { keys: 'Right', global: false },
  back: { keys: 'Left', global: false },
  volUp: { keys: 'Up', global: false },
  volDown: { keys: 'Down', global: false },
  like: { keys: 'Ctrl+L', global: false },
  search: { keys: 'Ctrl+K', global: false },
  mini: { keys: 'M', global: false },
  show: { keys: 'Ctrl+Alt+D', global: true },
}

export const SHORTCUT_IDS = Object.keys(DEFAULT_SHORTCUTS) as ShortcutId[]

/** Orden que llega de la bandeja, la barra de tareas o un atajo global. */
export type DesktopCommand = 'toggle' | 'next' | 'prev' | 'forward' | 'back' | 'volUp' | 'volDown' | 'like' | 'search' | 'mini'

/** Lo que suena, para la barra de tareas, la bandeja, los avisos y las integraciones. */
export interface NowPlayingInfo {
  track: Track | null
  playing: boolean
  /** Segundos. */
  position: number
  duration: number
  liked: boolean
}

export interface DisplaySyncInfo {
  /** Frecuencia real del monitor donde está la ventana (Hz). */
  refreshRateHz: number
  /** Duración nominal de cada cuadro en ms (`1000 / refreshRateHz`). */
  frameIntervalMs: number
  /** Si Chromium tiene composición/rasterización acelerada por GPU. */
  hardwareAccelerated: boolean
  /** Pipeline activo (`WebGL2 GPU`, `Chromium GPU` o `Estándar`). */
  compositorMode: string
}

/** Iconos dibujados en la ventana (PNG en data URL, a 32 px). */
/** `app`: 32 px para la bandeja; `window`: 256 px para la ventana, la barra de tareas y el acceso directo. */
export type DesktopIcons = Record<'prev' | 'play' | 'pause' | 'next' | 'like' | 'liked' | 'app' | 'window', string>

// ── Integraciones ──────────────────────────────────────────────────────────────

export interface IntegrationsState {
  discord: { enabled: boolean; showCover: boolean; connected: boolean }
  lastfm: { available: boolean; user: string | null; scrobbles: number | null; connecting: boolean; error: string | null }
  listenbrainz: { user: string | null; error: string | null }
}

export interface ScrobbleInfo {
  track: Track
  /** Cuándo empezó a sonar (ms). */
  startedAt: number
  duration: number
}

// ── Acerca de y actualizaciones ────────────────────────────────────────────────

export type UpdateStatus =
  | { status: 'idle' }
  | { status: 'checking' }
  | { status: 'latest'; checkedAt: number }
  | { status: 'available'; version: string; notes: string[] }
  | { status: 'downloading'; version: string; progress: number; notes: string[] }
  | { status: 'ready'; version: string; notes: string[] }
  | { status: 'error'; message: string }

export interface AboutInfo {
  version: string
  platform: string
  checkOnStart: boolean
  update: UpdateStatus
}

export interface ReleaseNote {
  version: string
  date: string
  notes: string[]
}

/** Fondo de Dezzy Style guardado en la carpeta de Dezzy. */
export type BackgroundResult =
  | { ok: true; url: string; kind: 'image' | 'video'; name: string }
  | { ok: false; error: string }
