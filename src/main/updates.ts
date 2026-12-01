/**
 * Actualizaciones de la app de escritorio (misma experiencia que en Android):
 * detecta lanzamientos nuevos en `dezzy-music/dezzy-desktop` (y fallback `desktop-X.Y.Z`
 * en `dezzy-music/Dezzy`), muestra una tarjeta in-app con las notas de la versión,
 * descarga el instalador con barra de progreso dentro de la app y aplica la actualización
 * silenciosamente al terminar, reiniciando Dezzy automáticamente.
 */
import { app, net, shell } from 'electron'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createWriteStream, existsSync, mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { AboutInfo, ReleaseNote, UpdateStatus } from '@shared/desktop'
import { jsonFile } from './jsonFile'

const DESKTOP_REPO = 'dezzy-music/dezzy-desktop'
const LEGACY_REPO = 'dezzy-music/Dezzy'
const DESKTOP_RELEASES = `https://api.github.com/repos/${DESKTOP_REPO}/releases?per_page=20`
const LEGACY_RELEASES = `https://api.github.com/repos/${LEGACY_REPO}/releases?per_page=30`
const DESKTOP_TAG = /^(?:desktop-|v)?(\d+)\.(\d+)\.(\d+)$/
const LEGACY_TAG = /^desktop-(\d+)\.(\d+)\.(\d+)$/
const AUTO_CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000

interface Release {
  tag_name?: string
  draft?: boolean
  prerelease?: boolean
  published_at?: string
  body?: string | null
  assets?: { name?: string; browser_download_url?: string; size?: number; digest?: string | null }[]
}

interface PendingRelease {
  version: string
  url: string
  size: number
  digest: string | null
  notes: string[]
}

const prefsFile = jsonFile<{ checkOnStart: boolean }>('updates.json', () => ({ checkOnStart: true }))
let status: UpdateStatus = { status: 'idle' }
let pendingRelease: PendingRelease | null = null
let installer: string | null = null
let installOnQuit = false
let emit: (info: AboutInfo) => void = () => undefined
let releasesCache: Release[] | null = null
let periodicTimer: ReturnType<typeof setInterval> | null = null

export function aboutInfo(): AboutInfo {
  const arch = process.arch === 'x64' ? '64 bits' : process.arch
  const platform = process.platform === 'win32' ? `Windows · ${arch}` : `${process.platform} · ${arch}`
  return { version: app.getVersion(), platform, checkOnStart: prefsFile.read().checkOnStart, update: status }
}

function set(next: UpdateStatus): void {
  status = next
  emit(aboutInfo())
}

export function initUpdates(onChange: (info: AboutInfo) => void): void {
  emit = onChange
  if (app.isPackaged && prefsFile.read().checkOnStart) {
    setTimeout(() => void checkUpdates(), 8000)
    if (!periodicTimer) {
      periodicTimer = setInterval(() => {
        if (prefsFile.read().checkOnStart) void checkUpdates()
      }, AUTO_CHECK_INTERVAL_MS)
    }
  }
}

export function setCheckOnStart(on: boolean): AboutInfo {
  prefsFile.write({ checkOnStart: on })
  return aboutInfo()
}

function parse(v: string, pattern = DESKTOP_TAG): number[] | null {
  const m = pattern.exec(v.trim())
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null
}

function newer(a: number[], b: number[]): boolean {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i]
  return false
}

/** Extrae puntos o frases limpias de las notas del release. */
function notesOf(body: string | null | undefined): string[] {
  const lines = (body ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
  const bullets = lines
    .map((l) => /^\s*[-*•]\s+(.+)$/.exec(l)?.[1] ?? l)
    .map((l) => l.replace(/\*\*|`/g, '').trim())
    .filter(Boolean)
  return bullets.slice(0, 12).map((l) => l.slice(0, 220))
}

async function fetchRepoReleases(url: string, tagPattern: RegExp): Promise<Release[]> {
  const res = await net.fetch(url, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Dezzy-Desktop' } })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const list = (await res.json()) as Release[]
  return list.filter((r) => !r.draft && !r.prerelease && tagPattern.test((r.tag_name ?? '').trim()))
}

async function releases(): Promise<Release[]> {
  const [desktopRes, legacyRes] = await Promise.allSettled([
    fetchRepoReleases(DESKTOP_RELEASES, DESKTOP_TAG),
    fetchRepoReleases(LEGACY_RELEASES, LEGACY_TAG),
  ])
  const desktopList = desktopRes.status === 'fulfilled' ? desktopRes.value : []
  const legacyList = legacyRes.status === 'fulfilled' ? legacyRes.value : []
  if (desktopRes.status === 'rejected' && legacyRes.status === 'rejected') {
    throw desktopRes.reason
  }
  const byVersion = new Map<string, Release>()
  for (const r of [...desktopList, ...legacyList]) {
    const v = parse(r.tag_name ?? '')
    if (!v) continue
    const key = v.join('.')
    if (!byVersion.has(key)) byVersion.set(key, r)
  }
  releasesCache = [...byVersion.values()]
  return releasesCache
}

export async function releaseNotes(): Promise<ReleaseNote[]> {
  try {
    const list = releasesCache ?? (await releases())
    return list
      .map((r) => ({ r, v: parse(r.tag_name ?? '') }))
      .filter((x): x is { r: Release; v: number[] } => x.v !== null)
      .sort((a, b) => (newer(a.v, b.v) ? -1 : newer(b.v, a.v) ? 1 : 0))
      .slice(0, 10)
      .map(({ r, v }) => ({
        version: v.join('.'),
        date: r.published_at ?? '',
        notes: notesOf(r.body),
      }))
  } catch {
    return []
  }
}

export async function checkUpdates(): Promise<AboutInfo> {
  if (status.status === 'checking' || status.status === 'downloading' || status.status === 'ready') return aboutInfo()
  set({ status: 'checking' })
  try {
    const current = parse(app.getVersion()) ?? [0, 0, 0]
    const best = (await releases())
      .map((r) => ({ r, v: parse(r.tag_name ?? '') }))
      .filter((x): x is { r: Release; v: number[] } => x.v !== null && newer(x.v, current))
      .sort((a, b) => (newer(a.v, b.v) ? -1 : newer(b.v, a.v) ? 1 : 0))[0]
    if (!best) {
      pendingRelease = null
      set({ status: 'latest', checkedAt: Date.now() })
      return aboutInfo()
    }
    const asset = best.r.assets?.find((a) => /\.exe$/i.test(a.name ?? '') && a.browser_download_url?.startsWith('https://github.com/'))
    const version = best.v.join('.')
    const notes = notesOf(best.r.body)
    if (!asset?.browser_download_url || process.platform !== 'win32') {
      pendingRelease = null
      set({ status: 'error', message: `Hay una versión nueva (${version}), pero sin instalador para este equipo.` })
      return aboutInfo()
    }
    pendingRelease = {
      version,
      url: asset.browser_download_url,
      size: asset.size ?? 0,
      digest: asset.digest ?? null,
      notes,
    }
    set({ status: 'available', version, notes })
  } catch {
    set({ status: 'error', message: 'No se pudo comprobar. Revisa la conexión.' })
  }
  return aboutInfo()
}

/** Inicia la descarga de la actualización detectada sin salir de la app y la instala al completar. */
export async function downloadUpdate(): Promise<AboutInfo> {
  if (status.status === 'downloading') return aboutInfo()
  if (status.status === 'ready') {
    installNow()
    return aboutInfo()
  }
  if (!pendingRelease) {
    await checkUpdates()
  }
  const target = pendingRelease
  if (!target) return aboutInfo()
  void download(target, true)
  return aboutInfo()
}

async function download(target: PendingRelease, autoInstall: boolean): Promise<void> {
  const { url, size, digest, version, notes } = target
  const dir = join(app.getPath('userData'), 'updates')
  const file = join(dir, `Dezzy-${version}-setup.exe`)
  set({ status: 'downloading', version, progress: 0, notes })
  try {
    mkdirSync(dir, { recursive: true })
    rmSync(file, { force: true })
    const res = await net.fetch(url)
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`)
    const total = Number(res.headers.get('content-length')) || size
    const hash = createHash('sha256')
    const out = createWriteStream(file)
    const reader = res.body.getReader()
    let got = 0
    let shown = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      hash.update(value)
      got += value.length
      if (!out.write(value)) await new Promise((r) => out.once('drain', r))
      const pct = total ? Math.min(99, Math.floor((got / total) * 100)) : 0
      if (pct - shown >= 2) {
        shown = pct
        set({ status: 'downloading', version, progress: pct, notes })
      }
    }
    await new Promise<void>((resolve, reject) => out.end((err?: Error | null) => (err ? reject(err) : resolve())))
    const expected = digest?.startsWith('sha256:') ? digest.slice(7).toLowerCase() : null
    if (expected && hash.digest('hex') !== expected) {
      rmSync(file, { force: true })
      throw new Error('Huella distinta')
    }
    installer = file
    installOnQuit = true
    set({ status: 'ready', version, notes })
    if (autoInstall && app.isPackaged) {
      setTimeout(() => installNow(), 450)
    }
  } catch {
    rmSync(file, { force: true })
    set({ status: 'error', message: 'La descarga falló. Reintenta desde la tarjeta o Ajustes.' })
  }
}

function runInstaller(restart: boolean): boolean {
  if (!installer || !existsSync(installer) || !app.isPackaged) return false
  const installerExe = installer
  installer = null
  installOnQuit = false
  // Espera a que Dezzy termine de cerrarse antes de lanzar el instalador silencioso (/S)
  // y reabre la app automáticamente al concluir si se pidió reinicio.
  const psScript =
    'Wait-Process -Id ([int]$env:DEZZY_WAIT_PID) -Timeout 20 -ErrorAction SilentlyContinue; ' +
    'Start-Process -FilePath $env:DEZZY_UPDATER_EXE -ArgumentList "/S" -Wait; ' +
    'if ($env:DEZZY_RELAUNCH_EXE -and (Test-Path -LiteralPath $env:DEZZY_RELAUNCH_EXE)) { ' +
    'Start-Process -FilePath $env:DEZZY_RELAUNCH_EXE }'
  const child = spawn('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', psScript], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    env: {
      ...process.env,
      DEZZY_WAIT_PID: String(process.pid),
      DEZZY_UPDATER_EXE: installerExe,
      DEZZY_RELAUNCH_EXE: restart ? process.execPath : '',
    },
  })
  child.unref()
  return true
}

/** «Reiniciar y actualizar». */
export function installNow(): void {
  if (runInstaller(true)) app.quit()
}

/** Al cerrar Dezzy con una versión ya descargada. */
export function installOnExit(): void {
  if (installOnQuit) runInstaller(false)
}

export function reportProblem(): void {
  const info = aboutInfo()
  const body = `**Versión:** ${info.version} (${info.platform})\n\n**Qué pasó:**\n\n**Qué esperabas:**\n`
  void shell.openExternal(
    `https://github.com/${DESKTOP_REPO}/issues/new?title=${encodeURIComponent('[Escritorio] ')}&body=${encodeURIComponent(body)}`,
  )
}
