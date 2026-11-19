/**
 * Mini reproductor: una ventana pequeña sin marco, siempre encima. El audio sigue en la ventana
 * principal (que se oculta); ésta sólo pinta el estado que le reenvía el proceso principal y
 * devuelve las órdenes. Tamaños: barra (340×88) y tarjeta con la letra (340×420).
 */
import { BrowserWindow, screen } from 'electron'
import { join } from 'node:path'

export type MiniSize = 'bar' | 'card'
const SIZES: Record<MiniSize, { width: number; height: number }> = {
  bar: { width: 340, height: 88 },
  card: { width: 340, height: 420 },
}

let mini: BrowserWindow | null = null
let size: MiniSize = 'bar'
let getMain: () => BrowserWindow | null = () => null

export function initMini(main: () => BrowserWindow | null): void {
  getMain = main
}

export function isMiniOpen(): boolean {
  return mini !== null && !mini.isDestroyed()
}

export function isMiniSender(sender: Electron.WebContents): boolean {
  return mini !== null && !mini.isDestroyed() && sender === mini.webContents
}

export function openMini(): void {
  const main = getMain()
  if (mini && !mini.isDestroyed()) {
    mini.show()
    main?.hide()
    return
  }
  const area = screen.getPrimaryDisplay().workArea
  const { width, height } = SIZES[size]
  mini = new BrowserWindow({
    width,
    height,
    x: area.x + area.width - width - 24,
    y: area.y + area.height - height - 24,
    frame: false,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    transparent: true,
    backgroundColor: '#00000000',
    title: 'Dezzy mini',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  mini.setAlwaysOnTop(true, 'floating')
  mini.once('ready-to-show', () => {
    mini?.show()
    getMain()?.hide()
  })
  mini.on('closed', () => {
    mini = null
    const m = getMain()
    if (m && !m.isVisible()) m.show()
    m?.webContents.send('mini:closed')
  })
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl) void mini.loadURL(`${devUrl}#mini`)
  else void mini.loadFile(join(__dirname, '../renderer/index.html'), { hash: 'mini' })
}

/** Cierra el mini y vuelve a la ventana grande. */
export function closeMini(): void {
  if (mini && !mini.isDestroyed()) mini.close()
  const m = getMain()
  if (m) {
    m.show()
    m.focus()
  }
}

export function setMiniSize(next: MiniSize): void {
  size = next
  if (!mini || mini.isDestroyed()) return
  const b = mini.getBounds()
  const { width, height } = SIZES[next]
  // Crece hacia arriba: la esquina inferior se queda donde estaba.
  mini.setBounds({ x: b.x + b.width - width, y: b.y + b.height - height, width, height })
}

export function sendToMini(channel: string, value: unknown): void {
  if (mini && !mini.isDestroyed()) mini.webContents.send(channel, value)
}

export function miniOpen(): boolean {
  return mini !== null && !mini.isDestroyed()
}
