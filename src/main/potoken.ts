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
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.on('closed', () => {
    win = null
    ready = null
    minterExpiresAt = 0
    for (const [, p] of pending) p.reject(new Error('BotGuard cerrado'))
    pending.clear()
  })
  const current = win
  // Documento vacío con origen youtube.com, como hace NewPipe con su WebView.
  ready = current
    .loadURL('data:text/html,<!doctype html><html><head><title>bg</title></head><body></body></html>', {
      baseURLForDataURL: 'https://www.youtube.com/',
    })
    .then(() => current)
  return ready
}

async function call<T>(channel: string, payload: Record<string, unknown>): Promise<T> {
  const target = await getWindow()
  const id = nextId++
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id)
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
  const res = await net.fetch(url, { method: 'POST', headers: getHeaders(), body: JSON.stringify(body) })
  if (!res.ok) throw new Error(`BotGuard: ${new URL(url).pathname} respondió ${res.status}`)
  return res.json()
}

async function createMinter(): Promise<void> {
  const raw = (await postJson(buildURL('Create', true), [REQUEST_KEY])) as unknown[]
  const challenge = parseChallengeData(raw)
  let interpreterJavascript = challenge.interpreterJavascript?.privateDoNotAccessOrElseSafeScriptWrappedValue
  const interpreterUrl = challenge.interpreterUrl?.privateDoNotAccessOrElseTrustedResourceUrlWrappedValue
  if (!interpreterJavascript && interpreterUrl) {
    const res = await net.fetch(interpreterUrl.startsWith('//') ? `https:${interpreterUrl}` : interpreterUrl)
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
  const target = await getWindow()
  return target.webContents.executeJavaScript(`(function(){${code}\n})()`)
}
