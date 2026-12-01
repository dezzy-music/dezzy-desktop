import { DEFAULT_SHORTCUTS, type DesktopCommand, type DesktopIcons, type DesktopState, type ShortcutId } from '@shared/desktop'
import type { Track } from '@shared/music'
import { audioTime, currentTrack, usePlayer } from '../store/player'
import { likeKey, useLikes } from '../store/likes'
import { useConnect } from '../store/connect'
import { useUi } from '../store/ui'
import { openMini } from './miniBridge'
import { useSettings } from '../store/settings'
import { iconPng, iconStyleOf } from './appIcon'

/**
 * Dezzy como app de Windows, lado de la ventana: dibuja los iconos de la barra de tareas y la
 * bandeja, le cuenta al proceso principal qué suena, ejecuta las órdenes que llegan de ahí
 * (bandeja, barra, atajos globales) y lleva los atajos de teclado dentro de la ventana.
 */

// Trazos de Material Symbols (24 × 24): así no dependen de que la fuente ya esté cargada.
const PATHS = {
  prev: 'M6 6h2v12H6zm3.5 6l8.5 6V6z',
  play: 'M8 5v14l11-7z',
  pause: 'M6 19h4V5H6v14zm8-14v14h4V5h-4z',
  next: 'M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z',
  like: 'M16.5 3c-1.74 0-3.41.81-4.5 2.09C10.91 3.81 9.24 3 7.5 3 4.42 3 2 5.42 2 8.5c0 3.78 3.4 6.86 8.55 11.54L12 21.35l1.45-1.32C18.6 15.36 22 12.28 22 8.5 22 5.42 19.58 3 16.5 3zm-4.4 15.55l-.1.1-.1-.1C7.14 14.24 4 11.39 4 8.5 4 6.5 5.5 5 7.5 5c1.54 0 3.04.99 3.57 2.36h1.87C13.46 5.99 14.96 5 16.5 5c2 0 3.5 1.5 3.5 3.5 0 2.89-3.14 5.74-7.9 10.05z',
  liked: 'M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z',
  note: 'M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z',
}

function draw(fn: (ctx: CanvasRenderingContext2D) => void): string {
  const canvas = document.createElement('canvas')
  canvas.width = 32
  canvas.height = 32
  const ctx = canvas.getContext('2d')
  if (!ctx) return ''
  fn(ctx)
  return canvas.toDataURL('image/png')
}

function glyph(path: string, color: string): string {
  return draw((ctx) => {
    ctx.scale(32 / 24, 32 / 24)
    ctx.fillStyle = color
    ctx.fill(new Path2D(path), 'evenodd')
  })
}

function makeIcons(): DesktopIcons {
  const css = getComputedStyle(document.documentElement)
  const primary = css.getPropertyValue('--primary').trim() || '#ffb2b9'
  const icon = iconStyleOf(useSettings.getState())
  return {
    prev: glyph(PATHS.prev, '#ffffff'),
    play: glyph(PATHS.play, '#ffffff'),
    pause: glyph(PATHS.pause, '#ffffff'),
    next: glyph(PATHS.next, '#ffffff'),
    like: glyph(PATHS.like, '#ffffff'),
    liked: glyph(PATHS.liked, primary),
    // Icono de la app con la forma y los colores de Ajustes › Apariencia › Icono.
    app: iconPng(icon, 32, 0.25),
    window: iconPng(icon, 256, 0.22),
  }
}

// ── Lo que suena y los scrobbles ───────────────────────────────────────────────

/** Este ordenador manda (o va solo): sólo él hace scrobble, nunca el que escucha a la par. */
function isLeader(): boolean {
  const role = useConnect.getState().role
  return role === null || role === 'host' || role === 'leader'
}

let sentKey = ''
let lastPos = 0
let lastTick = 0
let listenFor = ''
let listened = 0
let startedAt = 0
let scrobbled = false

function push(force = false): void {
  const p = usePlayer.getState()
  const track = currentTrack(p)
  const playing = p.status === 'playing'
  const liked = track ? useLikes.getState().keys.has(likeKey(track)) : false
  const position = audioTime()
  const duration = p.duration || track?.duration || 0
  const key = `${track ? likeKey(track) : ''}|${playing}|${liked}|${Math.round(duration)}`
  // Un salto (no el avance normal del segundo) también se cuenta, para Discord.
  const now = performance.now()
  const expected = lastPos + (playing ? (now - lastTick) / 1000 : 0)
  const jumped = Math.abs(position - expected) > 3
  lastPos = position
  lastTick = now
  if (!force && key === sentKey && !jumped) return
  sentKey = key
  window.dezzy.desktop.nowPlaying({ track, playing, position, duration, liked }, isLeader())
}

function countListen(): void {
  const p = usePlayer.getState()
  const track = currentTrack(p)
  if (!track) return
  const key = likeKey(track)
  if (key !== listenFor) {
    listenFor = key
    listened = 0
    scrobbled = false
    startedAt = Date.now()
  }
  if (p.status !== 'playing' || scrobbled) return
  listened += 1
  const duration = p.duration || track.duration || 0
  // La regla de siempre: canciones de más de 30 s, escuchadas la mitad o 4 minutos.
  if (duration > 30 && listened >= Math.min(duration / 2, 240)) {
    scrobbled = true
    if (isLeader()) window.dezzy.integrations.scrobble(track, startedAt, duration)
  }
}

// ── Órdenes y atajos ───────────────────────────────────────────────────────────

export function runCommand(command: DesktopCommand | 'show'): void {
  const p = usePlayer.getState()
  const track: Track | null = currentTrack(p)
  switch (command) {
    case 'toggle':
      if (track) p.toggle()
      break
    case 'next':
      p.next()
      break
    case 'prev':
      p.prev()
      break
    case 'forward':
    case 'back':
      if (track) p.seek(Math.max(0, audioTime() + (command === 'back' ? -10 : 10)))
      break
    case 'volUp':
    case 'volDown':
      p.setVolume(Math.min(1, Math.max(0, p.volume + (command === 'volUp' ? 0.05 : -0.05))))
      break
    case 'like':
      if (track) useLikes.getState().toggle(track)
      break
    case 'search':
      useUi.getState().navigate('search')
      break
    case 'mini':
      openMini()
      break
    case 'show':
      break
  }
  push()
}

const CODE_KEYS: Record<string, string> = {
  Space: 'Space',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  Insert: 'Insert',
  Delete: 'Delete',
}

/** Tecla pulsada en formato de atajo («Ctrl+Alt+D»); null si sólo son modificadores u otra. */
export function eventToKeys(e: KeyboardEvent): string | null {
  let key: string | undefined = CODE_KEYS[e.code]
  if (!key && /^Key[A-Z]$/.test(e.code)) key = e.code.slice(3)
  if (!key && /^Digit[0-9]$/.test(e.code)) key = e.code.slice(5)
  if (!key && /^F([1-9]|1[0-2])$/.test(e.code)) key = e.code
  if (!key) return null
  const mods = [e.ctrlKey || e.metaKey ? 'Ctrl' : '', e.altKey ? 'Alt' : '', e.shiftKey ? 'Shift' : ''].filter(Boolean)
  return [...mods, key].join('+')
}

/** «Ctrl+Alt+D» → «Ctrl + Alt + D», con flechas como símbolos. */
export function keysLabel(keys: string): string {
  const names: Record<string, string> = { Left: '←', Right: '→', Up: '↑', Down: '↓', Space: 'Espacio', Delete: 'Supr', Insert: 'Insert', PageUp: 'RePág', PageDown: 'AvPág', Home: 'Inicio', End: 'Fin' }
  return keys
    .split('+')
    .map((k) => names[k] ?? k)
    .join(' + ')
}

let state: DesktopState | null = null
const listeners = new Set<(s: DesktopState) => void>()

export function desktopState(): DesktopState | null {
  return state
}

export function setDesktopState(next: DesktopState): void {
  state = next
  listeners.forEach((l) => l(next))
}

export function onDesktopState(listener: (s: DesktopState) => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Mientras se graba un atajo nuevo en Ajustes, los atajos no actúan. */
let capturing = false
export function setCapturing(on: boolean): void {
  capturing = on
}

function onKey(e: KeyboardEvent): void {
  if (capturing || e.defaultPrevented) return
  const el = e.target as HTMLElement | null
  const tag = el?.tagName ?? ''
  const typing = (tag === 'INPUT' && (el as HTMLInputElement).type !== 'range') || tag === 'TEXTAREA' || tag === 'SELECT' || el?.isContentEditable
  const keys = eventToKeys(e)
  if (!keys || typing) return
  // En un diálogo abierto, las teclas son del diálogo.
  if (document.querySelector('[aria-modal="true"]')) return
  const shortcuts = state?.prefs.shortcuts ?? DEFAULT_SHORTCUTS
  const busy = state?.busy ?? []
  const id = (Object.keys(shortcuts) as ShortcutId[]).find((k) => shortcuts[k].keys === keys && (!shortcuts[k].global || busy.includes(k)))
  if (!id || id === 'show') return
  if (e.repeat && !['forward', 'back', 'volUp', 'volDown'].includes(id)) return
  // Espacio sobre un botón lo pulsa; las flechas sobre un deslizador lo mueven.
  if (keys === 'Space' && (tag === 'BUTTON' || tag === 'A')) return
  if (/^(Left|Right|Up|Down)$/.test(keys) && (tag === 'INPUT' || el?.getAttribute('role') === 'slider' || el?.closest('[role="radiogroup"],[role="tablist"],[role="listbox"],[role="menu"]'))) return
  e.preventDefault()
  runCommand(id)
}

let started = false

/** Se llama una vez al arrancar la ventana principal. */
export function startDesktopBridge(): () => void {
  if (started) return () => undefined
  started = true
  void window.dezzy.desktop.get().then(setDesktopState)
  const sendIcons = (): void => window.dezzy.desktop.icons(makeIcons())
  if (document.readyState === 'complete') sendIcons()
  else window.addEventListener('load', sendIcons, { once: true })
  // Al cambiar el icono (o el color de «Me gusta») se vuelven a mandar, con un respiro para
  // no saturar mientras se arrastra una barra de color.
  let iconTimer = 0
  const offIcon = useSettings.subscribe((s, prev) => {
    if (
      s.iconShape === prev.iconShape &&
      s.iconBg === prev.iconBg &&
      s.iconFg === prev.iconFg &&
      s.iconAc === prev.iconAc &&
      s.iconFinish === prev.iconFinish &&
      s.palette === prev.palette
    ) {
      return
    }
    window.clearTimeout(iconTimer)
    iconTimer = window.setTimeout(sendIcons, 250)
  })
  const offCommand = window.dezzy.desktop.onCommand(runCommand)
  const offPlayer = usePlayer.subscribe(() => push())
  const offLikes = useLikes.subscribe(() => push())
  const timer = window.setInterval(() => {
    push()
    countListen()
  }, 1000)
  window.addEventListener('keydown', onKey)
  push(true)
  return () => {
    started = false
    offIcon()
    window.clearTimeout(iconTimer)
    offCommand()
    offPlayer()
    offLikes()
    window.clearInterval(timer)
    window.removeEventListener('keydown', onKey)
  }
}
