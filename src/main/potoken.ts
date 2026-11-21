/**
 * PoTokens reales de BotGuard para que YouTube sirva el audio completo.
 *
 * La máquina virtual de Google corre en una ventana oculta de Chromium (sandbox, sin Node,
 * partición en memoria). Este módulo hace las peticiones de red y guarda el «minter», que
 * vale unas horas; con él se firman tokens ligados al visitorData de la sesión de streaming.
 */
import { BrowserWindow, ipcMain, net, type IpcMainEvent } from 'electron'
import { join } from 'node:path'
import { parseChallengeData } from 'bgutils-js/botguard'
import { buildURL, getHeaders } from 'bgutils-js/utils'

const REQUEST_KEY = 'O43z0dpjhgX20SCx4KAo'
const PARTITION = 'dezzy-botguard'
const TIMEOUT_MS = 20_000
/** Peticiones a Google y descifrado: si tardan más, algo se colgó (red caída, ventana muerta). */
const NET_TIMEOUT_MS = 10_000
const EVAL_TIMEOUT_MS = 8_000

let win: BrowserWindow | null = null
let ready: Promise<BrowserWindow> | null = null
let minterExpiresAt = 0
let minterPromise: Promise<void> | null = null
let nextId = 1
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>()
const tokenCache = new Map<string, { token: string; expiresAt: number }>()

function onReply(event: IpcMainEvent, msg: { id: number; data: unknown; error?: string }): void {
  if (!win || event.sender !== win.webContents) return
  const entry = pending.get(msg?.id)
  if (!entry) return
  pending.delete(msg.id)
  if (msg.error) entry.reject(new Error(msg.error))
  else entry.resolve(msg.data)
}

function getWindow(): Promise<BrowserWindow> {
  if (win && !win.isDestroyed() && ready) return ready
  ipcMain.removeListener('bg:reply', onReply)
  ipcMain.on('bg:reply', onReply)
  win = new BrowserWindow({
    show: false,
    width: 320,
    height: 240,
    webPreferences: {
      preload: join(__dirname, '../preload/potoken.js'),
      partition: PARTITION,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  })
  const current = win
  current.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  current.webContents.on('will-navigate', (e) => e.preventDefault())
  // Si el proceso de la ventana muere o se cuelga (horas abierta, suspensión del PC, falta de
  // memoria), se tira y la siguiente petición crea otra. Antes se quedaba muerta para siempre
  // y ninguna canción nueva llegaba a sonar.
  current.webContents.on('render-process-gone', (_e, details) => {
    console.warn('[botguard] la ventana murió:', details.reason)
    discardWindow(current)
  })
  current.on('unresponsive', () => discardWindow(current))
  current.on('closed', () => forget(current))
  // Documento vacío con origen youtube.com, como hace NewPipe con su WebView.
  // Ojo: con la ventana oculta, Chromium (Electron 45 en Windows 11 reciente) carga el documento
  // pero nunca emite «did-finish-load», así que la promesa de loadURL no se cumplía jamás y
  // ninguna canción llegaba a sonar. Se da por lista en cuanto el documento ya tiene el origen
  // de YouTube, sin esperar a ese evento.
  let loaded = false
  const load = current
    .loadURL('data:text/html,<!doctype html><html><head><title>bg</title></head><body></body></html>', {
      baseURLForDataURL: 'https://www.youtube.com/',
    })
    .then(() => {
      loaded = true
    })
  // Un fallo tardío de loadURL (con la ventana ya funcionando) no importa.
  load.catch(() => undefined)
  ready = Promise.race([load, waitForDocument(current, () => loaded)]).then(() => current)
  ready.catch(() => discardWindow(current))
  return ready
}

/** Espera a que el documento de la ventana tenga ya el origen de YouTube (o a que cargue). */
async function waitForDocument(target: BrowserWindow, loaded: () => boolean): Promise<void> {
  const deadline = Date.now() + TIMEOUT_MS
  while (!loaded() && Date.now() < deadline) {
    if (target.isDestroyed()) throw new Error('BotGuard cerrado')
    const origin = await Promise.race([
      target.webContents.executeJavaScript('location.origin').catch(() => null),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 1000)),
    ])
    if (origin === 'https://www.youtube.com') return
    await new Promise((resolve) => setTimeout(resolve, 150))
  }
  if (!loaded()) throw new Error('BotGuard: la ventana no cargó')
}

/** El minter vive dentro de la ventana: al perderla, se pierde también. */
function forget(target: BrowserWindow): void {
  if (win !== target) return
  win = null
  ready = null
  minterExpiresAt = 0
  tokenCache.clear()
  for (const [, p] of pending) p.reject(new Error('BotGuard cerrado'))
  pending.clear()
}

function discardWindow(target: BrowserWindow): void {
  forget(target)
  if (!target.isDestroyed()) target.destroy()
}

/** Rehace todo BotGuard: ventana nueva, minter nuevo y tokens nuevos. */
export function resetBotGuard(): void {
  resetPoToken()
  if (win) discardWindow(win)
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string, onTimeout?: () => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      onTimeout?.()
      reject(new Error(`BotGuard: tiempo agotado en ${label}`))
    }, ms)
    promise.then(
      (v) => {
        clearTimeout(timer)
        resolve(v)
      },
      (e) => {
        clearTimeout(timer)
        reject(e)
      },
    )
  })
}

async function call<T>(channel: string, payload: Record<string, unknown>): Promise<T> {
  const target = await withTimeout(getWindow(), TIMEOUT_MS, 'abrir la ventana')
  const id = nextId++
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id)
      // Una ventana que no contesta en 20 s está muerta: la próxima vez, otra.
      discardWindow(target)
      reject(new Error(`BotGuard: tiempo agotado en ${channel}`))
    }, TIMEOUT_MS)
    pending.set(id, {
      resolve: (v) => {
        clearTimeout(timer)
        resolve(v as T)
      },
      reject: (e) => {
        clearTimeout(timer)
        reject(e)
      },
    })
    target.webContents.send(channel, { id, ...payload })
  })
}

async function postJson(url: string, body: unknown): Promise<unknown> {
  const res = await net.fetch(url, {
    method: 'POST',
    headers: getHeaders(),
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(NET_TIMEOUT_MS),
  })
  if (!res.ok) throw new Error(`BotGuard: ${new URL(url).pathname} respondió ${res.status}`)
  return res.json()
}

async function createMinter(): Promise<void> {
  const raw = (await postJson(buildURL('Create', true), [REQUEST_KEY])) as unknown[]
  const challenge = parseChallengeData(raw)
  let interpreterJavascript = challenge.interpreterJavascript?.privateDoNotAccessOrElseSafeScriptWrappedValue
  const interpreterUrl = challenge.interpreterUrl?.privateDoNotAccessOrElseTrustedResourceUrlWrappedValue
  if (!interpreterJavascript && interpreterUrl) {
    const res = await net.fetch(interpreterUrl.startsWith('//') ? `https:${interpreterUrl}` : interpreterUrl, {
      signal: AbortSignal.timeout(NET_TIMEOUT_MS),
    })
    interpreterJavascript = await res.text()
  }
  if (!interpreterJavascript || !challenge.program || !challenge.globalName) {
    throw new Error('BotGuard: reto incompleto')
  }
  const botguardResponse = await call<string>('bg:snapshot', {
    args: { interpreterJavascript, program: challenge.program, globalName: challenge.globalName },
  })
  const it = (await postJson(buildURL('GenerateIT', true), [REQUEST_KEY, botguardResponse])) as [
    string,
    number?,
    number?,
  ]
  const [integrityToken, ttlSecs = 3600, refreshThreshold = 300] = it
  if (typeof integrityToken !== 'string') throw new Error('BotGuard: sin integrity token')
  await call('bg:minter', { integrityToken })
  minterExpiresAt = Date.now() + Math.max(60, ttlSecs - refreshThreshold) * 1000
  tokenCache.clear()
}

async function ensureMinter(): Promise<void> {
  if (Date.now() < minterExpiresAt) return
  minterPromise ??= createMinter().finally(() => (minterPromise = null))
  await minterPromise
}

/** Devuelve un PoToken ligado a `binding` (visitorData para streaming, o un videoId). */
export async function mintPoToken(binding: string): Promise<string> {
  const cached = tokenCache.get(binding)
  if (cached && Date.now() < cached.expiresAt) return cached.token
  await ensureMinter()
  const token = await call<string>('bg:mint', { binding })
  tokenCache.set(binding, { token, expiresAt: minterExpiresAt })
  return token
}

/** Descarta el minter (por ejemplo, si YouTube rechaza los tokens). */
export function resetPoToken(): void {
  minterExpiresAt = 0
  tokenCache.clear()
}

export function shutdownPoToken(): void {
  if (win && !win.isDestroyed()) win.destroy()
}

/**
 * Ejecuta el código de descifrado del reproductor de YouTube (firmas y parámetro n) dentro de
 * la ventana aislada, nunca en el proceso principal con acceso a Node.
 */
export async function evalInSandbox(code: string): Promise<unknown> {
  const target = await withTimeout(getWindow(), TIMEOUT_MS, 'abrir la ventana')
  // executeJavaScript no termina nunca si el proceso de la ventana murió.
  return withTimeout(target.webContents.executeJavaScript(`(function(){${code}\n})()`), EVAL_TIMEOUT_MS, 'descifrar', () =>
    discardWindow(target),
  )
}
