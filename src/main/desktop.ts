/**
 * Dezzy como app de Windows: botones ⏮ ⏯ ⏭ en la vista previa de la barra de tareas, icono
 * en la bandeja, aviso al cambiar de canción, «Al cerrar la ventana», «Abrir al iniciar
 * Windows» y atajos globales. El panel multimedia del sistema lo pone Chromium con
 * `navigator.mediaSession` (ventana principal). No hace falta ningún módulo nativo.
 */
import { app, BrowserWindow, globalShortcut, Menu, nativeImage, net, Notification, Tray, type NativeImage } from 'electron'
import {
  DEFAULT_SHORTCUTS,
  SHORTCUT_IDS,
  type DesktopCommand,
  type DesktopIcons,
  type DesktopPrefs,
  type DesktopState,
  type NowPlayingInfo,
  type Shortcut,
  type ShortcutId,
} from '@shared/desktop'
import { jsonFile } from './jsonFile'

interface Stored extends DesktopPrefs {
  trayHintShown: boolean
}

const prefsFile = jsonFile<Stored>('desktop.json', () => ({
  closeToTray: true,
  openAtLogin: false,
  notifyOnChange: false,
  trayHintShown: false,
  shortcuts: { ...DEFAULT_SHORTCUTS },
}))

/** Arrancado por «Abrir al iniciar Windows»: se queda en la bandeja. */
export const START_HIDDEN = process.argv.includes('--hidden')

const MODIFIERS = new Set(['Ctrl', 'Alt', 'Shift'])
const KEY_RE = /^(?:[A-Z0-9]|F(?:[1-9]|1[0-2])|Space|Left|Right|Up|Down|Home|End|PageUp|PageDown|Insert|Delete)$/

let getMain: () => BrowserWindow | null = () => null
let send: (command: DesktopCommand) => void = () => undefined
let openMini: () => void = () => undefined
let showMain: () => void = () => undefined
let onTrack: (info: NowPlayingInfo) => void = () => undefined
let tray: Tray | null = null
let icons: Partial<Record<keyof DesktopIcons, NativeImage>> = {}
let now: NowPlayingInfo = { track: null, playing: false, position: 0, duration: 0, liked: false }
let lastKey = ''
let quitting = false
let busy: ShortcutId[] = []

function prefs(): Stored {
  const p = prefsFile.read()
  return { ...p, shortcuts: { ...DEFAULT_SHORTCUTS, ...(p.shortcuts ?? {}) } }
}

export function desktopState(): DesktopState {
  const { trayHintShown: _hint, ...rest } = prefs()
  return { prefs: rest, busy, packaged: app.isPackaged }
}

/** «Ctrl+Alt+D» válido: como mucho una tecla normal y modificadores conocidos. */
export function validKeys(keys: string): boolean {
  const parts = keys.split('+')
  const key = parts.pop() ?? ''
  return parts.every((p) => MODIFIERS.has(p)) && new Set(parts).size === parts.length && KEY_RE.test(key)
}

const canBeGlobal = (keys: string): boolean => /(^|\+)(Ctrl|Alt)\+/.test(keys)

// ── Ventana, bandeja y barra de tareas ─────────────────────────────────────────

export function initDesktop(options: {
  main: () => BrowserWindow | null
  command: (command: DesktopCommand) => void
  openMini: () => void
  show: () => void
  onTrack: (info: NowPlayingInfo) => void
}): void {
  getMain = options.main
  send = options.command
  openMini = options.openMini
  showMain = options.show
  onTrack = options.onTrack
  applyShortcuts()
  applyLoginItem()
}

/** La ventana principal: al cerrarla puede quedarse en la bandeja. */
export function attachWindow(win: BrowserWindow): void {
  win.on('close', (event) => {
    if (quitting || !prefs().closeToTray || !tray) return
    event.preventDefault()
    win.hide()
    const p = prefs()
    if (!p.trayHintShown) {
      prefsFile.write({ ...p, trayHintShown: true })
      notify('Dezzy sigue aquí', 'La música sigue en la bandeja, junto al reloj. Puedes cambiarlo en Ajustes › Windows.')
    }
  })
  win.on('show', updateThumbar)
}

export function markQuitting(): void {
  quitting = true
}

function img(name: keyof DesktopIcons): NativeImage {
  return icons[name] ?? nativeImage.createEmpty()
}

export function setIcons(urls: Partial<DesktopIcons>): void {
  for (const [name, url] of Object.entries(urls)) {
    if (typeof url !== 'string' || !url.startsWith('data:image/png;base64,') || url.length > 200_000) continue
    const buffer = Buffer.from(url.slice('data:image/png;base64,'.length), 'base64')
    const image = nativeImage.createFromBuffer(buffer, { scaleFactor: 2 })
    if (!image.isEmpty()) icons[name as keyof DesktopIcons] = image
  }
  ensureTray()
  updateThumbar()
}

function ensureTray(): void {
  if (tray || !icons.app) return
  tray = new Tray(img('app'))
  tray.setToolTip('Dezzy')
  tray.on('click', () => showMain())
  updateTray()
}

function updateThumbar(): void {
  const win = getMain()
  if (!win || win.isDestroyed() || process.platform !== 'win32' || !icons.play) return
  const has = now.track !== null
  win.setThumbarButtons([
    { tooltip: 'Anterior', icon: img('prev'), flags: has ? [] : ['disabled'], click: () => send('prev') },
    { tooltip: now.playing ? 'Pausar' : 'Reproducir', icon: img(now.playing ? 'pause' : 'play'), flags: has ? [] : ['disabled'], click: () => send('toggle') },
    { tooltip: 'Siguiente', icon: img('next'), flags: has ? [] : ['disabled'], click: () => send('next') },
    { tooltip: now.liked ? 'Quitar de Me gusta' : 'Me gusta', icon: img(now.liked ? 'liked' : 'like'), flags: has ? [] : ['disabled'], click: () => send('like') },
  ])
}

function updateTray(): void {
  if (!tray) return
  const t = now.track
  tray.setToolTip(t ? `Dezzy · ${t.title} · ${t.artists}`.slice(0, 127) : 'Dezzy')
  const has = t !== null
  tray.setContextMenu(
    Menu.buildFromTemplate([
      ...(t ? [{ label: `${t.title} · ${t.artists}`.slice(0, 60), enabled: false }, { type: 'separator' as const }] : []),
      { label: now.playing ? 'Pausar' : 'Reproducir', enabled: has, click: () => send('toggle') },
      { label: 'Siguiente', enabled: has, click: () => send('next') },
      { label: 'Anterior', enabled: has, click: () => send('prev') },
      { label: now.liked ? 'Quitar de Me gusta' : 'Me gusta', enabled: has, click: () => send('like') },
      { label: 'Mini reproductor', enabled: has, click: () => openMini() },
      { type: 'separator' },
      { label: 'Abrir Dezzy', click: () => showMain() },
      {
        label: 'Salir',
        click: () => {
          quitting = true
          app.quit()
        },
      },
    ]),
  )
}

export function setNowPlaying(info: NowPlayingInfo): void {
  const before = now
  now = info
  const key = info.track ? `${info.track.videoId ?? ''}|${info.track.title}` : ''
  const changed = key !== lastKey
  lastKey = key
  if (changed || before.playing !== info.playing || before.liked !== info.liked) {
    updateThumbar()
    updateTray()
  }
  if (changed && info.track && info.playing) void notifyTrack(info)
  else if (changed && info.track) pendingNotify = key
  else if (pendingNotify === key && info.playing && info.track) {
    pendingNotify = ''
    void notifyTrack(info)
  }
  onTrack(info)
}

let pendingNotify = ''

// ── Avisos ─────────────────────────────────────────────────────────────────────

function notify(title: string, body: string, icon?: NativeImage): void {
  if (!Notification.isSupported()) return
  const n = new Notification({ title, body, silent: true, ...(icon ? { icon } : {}) })
  n.on('click', () => showMain())
  n.show()
}

async function cover(url: string | null): Promise<NativeImage | undefined> {
  if (!url) return undefined
  try {
    const host = new URL(url).hostname
    if (!/(^|\.)(ytimg\.com|googleusercontent\.com|ggpht\.com|scdn\.co|spotifycdn\.com)$/.test(host)) return undefined
    const res = await net.fetch(url)
    if (!res.ok) return undefined
    const buf = Buffer.from(await res.arrayBuffer())
    if (buf.length > 2_000_000) return undefined
    const image = nativeImage.createFromBuffer(buf)
    return image.isEmpty() ? undefined : image.resize({ width: 96, height: 96 })
  } catch {
    return undefined
  }
}

async function notifyTrack(info: NowPlayingInfo): Promise<void> {
  const win = getMain()
  if (!prefs().notifyOnChange || !info.track || (win?.isVisible() && win.isFocused())) return
  const t = info.track
  notify(t.title, t.artists || 'Dezzy', await cover(t.thumbnail))
}

// ── Ajustes ────────────────────────────────────────────────────────────────────

export function setPrefs(patch: Partial<DesktopPrefs>): DesktopState {
  const p = prefs()
  const next: Stored = { ...p }
  if (typeof patch.closeToTray === 'boolean') next.closeToTray = patch.closeToTray
  if (typeof patch.openAtLogin === 'boolean') next.openAtLogin = patch.openAtLogin
  if (typeof patch.notifyOnChange === 'boolean') next.notifyOnChange = patch.notifyOnChange
  if (patch.shortcuts && typeof patch.shortcuts === 'object') {
    const shortcuts = { ...p.shortcuts }
    for (const id of SHORTCUT_IDS) {
      const s = (patch.shortcuts as Partial<Record<ShortcutId, Shortcut>>)[id]
      if (!s || typeof s.keys !== 'string' || !validKeys(s.keys)) continue
      shortcuts[id] = { keys: s.keys, global: s.global === true && canBeGlobal(s.keys) }
    }
    next.shortcuts = shortcuts
  }
  prefsFile.write(next)
  applyShortcuts()
  applyLoginItem()
  return desktopState()
}

export function resetShortcuts(): DesktopState {
  prefsFile.write({ ...prefs(), shortcuts: { ...DEFAULT_SHORTCUTS } })
  applyShortcuts()
  return desktopState()
}

function applyLoginItem(): void {
  // En desarrollo apuntaría al electron.exe suelto: sólo en la app instalada.
  if (!app.isPackaged || process.platform !== 'win32') return
  app.setLoginItemSettings({ openAtLogin: prefs().openAtLogin, args: ['--hidden'] })
}

function applyShortcuts(): void {
  globalShortcut.unregisterAll()
  busy = []
  const { shortcuts } = prefs()
  for (const id of SHORTCUT_IDS) {
    const s = shortcuts[id]
    if (!s.global || !canBeGlobal(s.keys)) continue
    const accelerator = s.keys.replace(/^Ctrl\+|\+Ctrl\+/, (m) => m.replace('Ctrl', 'CommandOrControl'))
    let ok = false
    try {
      ok = globalShortcut.register(accelerator, () => {
        if (id === 'show') toggleMain()
        else if (id === 'mini') openMini()
        else send(id)
      })
    } catch {
      ok = false
    }
    if (!ok) busy.push(id)
  }
}

function toggleMain(): void {
  const win = getMain()
  if (win?.isVisible() && win.isFocused()) win.hide()
  else showMain()
}

export function closeDesktop(): void {
  globalShortcut.unregisterAll()
  tray?.destroy()
  tray = null
}
