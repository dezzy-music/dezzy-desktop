/**
 * Registros en vivo (Ajustes › Registros).
 *
 * Guarda en memoria los últimos mensajes de consola del proceso principal y de todas las ventanas
 * (interfaz, mini y las ocultas como BotGuard), más los fallos graves (excepciones sin capturar,
 * promesas rechazadas, ventanas que se caen). Nada se escribe a disco ni sale del ordenador: sólo
 * se copia al portapapeles cuando tú pulsas «Copiar».
 */
import { app, clipboard, ipcMain, type IpcMainEvent, type IpcMainInvokeEvent, type WebContents } from 'electron'
import { formatWithOptions } from 'node:util'
import { PLAYBACK_TAG, type LogEntry, type LogLevel, type LogSource } from '@shared/logs'

const MAX_ENTRIES = 3000
const MAX_TEXT = 8000
const FLUSH_MS = 120

const entries: LogEntry[] = []
let nextId = 1
const subscribers = new Set<WebContents>()
let pending: LogEntry[] = []
let flushTimer: ReturnType<typeof setTimeout> | null = null

/** Quita tokens y firmas de las URL (PoToken, sig, claves…) por si los registros se comparten. */
function redact(text: string): string {
  return text
    .replace(/([?&](?:pot|sig|signature|lsig|key|token|access_token|auth)=)[^&\s"')]+/gi, '$1…')
    .replace(/(authorization|cookie|x-goog-visitor-id)(["']?\s*[:=]\s*["']?)[^"'\s,}]+/gi, '$1$2…')
}

export function pushLog(level: LogLevel, source: LogSource, raw: string): void {
  let text = redact(raw.length > MAX_TEXT ? `${raw.slice(0, MAX_TEXT)}… (+${raw.length - MAX_TEXT})` : raw)
  text = text.trimEnd()
  if (!text) return
  const entry: LogEntry = { id: nextId++, t: Date.now(), level, source, playback: PLAYBACK_TAG.test(text), text }
  entries.push(entry)
  if (entries.length > MAX_ENTRIES) entries.splice(0, entries.length - MAX_ENTRIES)
  if (subscribers.size === 0) return
  pending.push(entry)
  if (!flushTimer) flushTimer = setTimeout(flush, FLUSH_MS)
}

function flush(): void {
  flushTimer = null
  const batch = pending
  pending = []
  if (batch.length === 0) return
  for (const wc of subscribers) {
    if (wc.isDestroyed()) subscribers.delete(wc)
    else wc.send('logs:entries', batch)
  }
}

const format = (args: unknown[]): string => formatWithOptions({ depth: 4, breakLength: Infinity, colors: false }, ...args)

/** Engancha console.* del proceso principal sin cambiar lo que sale por la terminal. */
function captureMainConsole(): void {
  const methods: [keyof Console, LogLevel][] = [
    ['debug', 'debug'],
    ['log', 'info'],
    ['info', 'info'],
    ['warn', 'warn'],
    ['error', 'error'],
  ]
  for (const [name, level] of methods) {
    const original = (console[name] as (...a: unknown[]) => void).bind(console)
    ;(console as unknown as Record<string, unknown>)[name] = (...args: unknown[]) => {
      original(...args)
      try {
        pushLog(level, 'main', format(args))
      } catch {
        // Un registro nunca debe romper a quien lo escribe.
      }
    }
  }
  // «Monitor»: se entera de la excepción sin cambiar qué pasa después (sigue cerrando la app).
  process.on('uncaughtExceptionMonitor', (error) => pushLog('error', 'main', `Excepción sin capturar: ${format([error])}`))
  process.on('unhandledRejection', (reason) => pushLog('error', 'main', `Promesa rechazada sin capturar: ${format([reason])}`))
}

function sourceOf(wc: WebContents): LogSource {
  const url = wc.getURL()
  if (url.endsWith('#mini')) return 'mini'
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if ((devUrl && url.startsWith(devUrl)) || (url.startsWith('file:') && url.includes('/renderer/index.html'))) return 'ui'
  return 'bg'
}

const CONSOLE_LEVEL: Record<string, LogLevel> = { debug: 'debug', info: 'info', warning: 'warn', error: 'error' }

/** Mensajes de consola y caídas de cada ventana que se cree. */
function captureWebContents(wc: WebContents): void {
  wc.on('console-message', (details) => {
    const { message, level, sourceId, lineNumber } = details
    const where = level === 'error' && sourceId ? `  (${sourceId.replace(/^.*\/(?=[^/]+$)/, '')}:${lineNumber})` : ''
    pushLog(CONSOLE_LEVEL[level] ?? 'info', sourceOf(wc), `${message}${where}`)
  })
  wc.on('render-process-gone', (_event, d) => pushLog('error', sourceOf(wc), `La ventana se cayó: ${d.reason} (código ${d.exitCode})`))
  wc.on('unresponsive', () => pushLog('warn', sourceOf(wc), 'La ventana no responde'))
  wc.on('responsive', () => pushLog('info', sourceOf(wc), 'La ventana vuelve a responder'))
  wc.on('did-fail-load', (_event, code, desc, url, isMainFrame) => {
    if (isMainFrame && code !== -3) pushLog('error', sourceOf(wc), `No cargó ${url}: ${desc} (${code})`)
  })
  wc.on('preload-error', (_event, path, error) => pushLog('error', sourceOf(wc), `Error en preload ${path}: ${format([error])}`))
  wc.once('destroyed', () => subscribers.delete(wc))
}

/** Lo antes posible, para no perder nada del arranque. */
export function initLogs(): void {
  captureMainConsole()
  app.on('web-contents-created', (_event, wc) => captureWebContents(wc))
  app.on('child-process-gone', (_event, d) => {
    if (d.reason !== 'clean-exit') pushLog('error', 'main', `Proceso ${d.type}${d.name ? ` (${d.name})` : ''} terminó: ${d.reason} (código ${d.exitCode})`)
  })
  pushLog('info', 'main', `Dezzy ${app.getVersion()} · Electron ${process.versions.electron} · ${process.platform} ${process.arch}`)
}

export function registerLogsIpc(allowed: (event: IpcMainInvokeEvent | IpcMainEvent) => boolean): void {
  ipcMain.handle('logs:get', (event) => {
    if (!allowed(event)) return []
    subscribers.add(event.sender)
    return entries.slice()
  })
  ipcMain.on('logs:unsubscribe', (event) => {
    subscribers.delete(event.sender)
  })
  ipcMain.on('logs:clear', (event) => {
    if (!allowed(event)) return
    entries.length = 0
    pending = []
  })
  ipcMain.handle('logs:copy', (event, text: unknown) => {
    if (!allowed(event) || typeof text !== 'string') return false
    clipboard.writeText(text.slice(0, 4_000_000))
    return true
  })
}
