/** Registros en vivo (Ajustes › Registros): reproducción y errores de toda la app. */

export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

/** De dónde sale: el proceso principal, la ventana principal, el mini o una ventana oculta (BotGuard…). */
export type LogSource = 'main' | 'ui' | 'mini' | 'bg'

export interface LogEntry {
  id: number
  /** Milisegundos desde 1970. */
  t: number
  level: LogLevel
  source: LogSource
  /** Reproducción, resolución de audio, vídeo, Cast… (para el filtro «Reproducción»). */
  playback: boolean
  text: string
}

/** Etiquetas «[algo]» que cuentan como reproducción. */
export const PLAYBACK_TAG = /^\[(player|dezzy-media|botguard|potoken|stream|video|cast|connect|together)\b/i

const SOURCE_LABEL: Record<LogSource, string> = { main: 'principal', ui: 'interfaz', mini: 'mini', bg: 'oculta' }

function stamp(t: number): string {
  const d = new Date(t)
  const p = (n: number, w = 2) => String(n).padStart(w, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`
}

export function formatLog(e: LogEntry): string {
  return `${stamp(e.t)} ${e.level.toUpperCase().padEnd(5)} [${SOURCE_LABEL[e.source]}] ${e.text}`
}

export function formatLogTime(t: number): string {
  return stamp(t)
}

export { SOURCE_LABEL as LOG_SOURCE_LABEL }
