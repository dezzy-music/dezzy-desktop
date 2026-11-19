/**
 * Actualizaciones de la app de escritorio. Canal propio: las versiones de GitHub con etiqueta
 * `desktop-X.Y.Z` (las del móvil no se tocan). Se descarga el instalador en segundo plano,
 * se comprueba su huella y se instala en silencio al reiniciar o al cerrar Dezzy.
 */
import { app, net, shell } from 'electron'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createWriteStream, existsSync, mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { AboutInfo, ReleaseNote, UpdateStatus } from '@shared/desktop'
import { jsonFile } from './jsonFile'

const REPO = 'dezzy-music/Dezzy'
const RELEASES = `https://api.github.com/repos/${REPO}/releases?per_page=30`
const TAG = /^desktop-(\d+)\.(\d+)\.(\d+)$/

interface Release {
  tag_name?: string
  draft?: boolean
  prerelease?: boolean
  published_at?: string
  body?: string | null
  assets?: { name?: string; browser_download_url?: string; size?: number; digest?: string | null }[]
}

const prefsFile = jsonFile<{ checkOnStart: boolean }>('updates.json', () => ({ checkOnStart: true }))
let status: UpdateStatus = { status: 'idle' }
let installer: string | null = null
let installOnQuit = false
let emit: (info: AboutInfo) => void = () => undefined
let releasesCache: Release[] | null = null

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
  if (app.isPackaged && prefsFile.read().checkOnStart) setTimeout(() => void checkUpdates(), 8000)
}

export function setCheckOnStart(on: boolean): AboutInfo {
  prefsFile.write({ checkOnStart: on })
  return aboutInfo()
}

function parse(v: string): number[] | null {
  const m = TAG.exec(v) ?? /^(\d+)\.(\d+)\.(\d+)/.exec(v)
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null
}

function newer(a: number[], b: number[]): boolean {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i]
  return false
}

/** Las líneas «- algo» de la nota de la versión. */
function notesOf(body: string | null | undefined): string[] {
  return (body ?? '')
    .split(/\r?\n/)
    .map((l) => /^\s*[-*•]\s+(.+)$/.exec(l)?.[1]?.replace(/\*\*|`/g, '').trim() ?? '')
    .filter(Boolean)
    .slice(0, 12)
    .map((l) => l.slice(0, 200))
}

async function releases(): Promise<Release[]> {
  const res = await net.fetch(RELEASES, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Dezzy-Desktop' } })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const list = (await res.json()) as Release[]
  releasesCache = list.filter((r) => !r.draft && !r.prerelease && TAG.test(r.tag_name ?? ''))
  return releasesCache
}

export async function releaseNotes(): Promise<ReleaseNote[]> {
  try {
    const list = releasesCache ?? (await releases())
    return list.slice(0, 10).map((r) => ({
      version: (r.tag_name ?? '').replace('desktop-', ''),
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
      .sort((a, b) => (newer(a.v, b.v) ? -1 : 1))[0]
    if (!best) {
      set({ status: 'latest', checkedAt: Date.now() })
      return aboutInfo()
    }
    const asset = best.r.assets?.find((a) => /\.exe$/i.test(a.name ?? '') && a.browser_download_url?.startsWith('https://github.com/'))
    const version = best.v.join('.')
    const notes = notesOf(best.r.body)
    if (!asset?.browser_download_url || process.platform !== 'win32') {
      set({ status: 'error', message: `Hay una versión nueva (${version}), pero sin instalador para este equipo.` })
      return aboutInfo()
    }
    void download(asset.browser_download_url, asset.size ?? 0, asset.digest ?? null, version, notes)
  } catch {
    set({ status: 'error', message: 'No se pudo comprobar. Revisa la conexión.' })
  }
  return aboutInfo()
}

async function download(url: string, size: number, digest: string | null, version: string, notes: string[]): Promise<void> {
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
  } catch {
    rmSync(file, { force: true })
    set({ status: 'error', message: 'La descarga falló. Se volverá a intentar la próxima vez.' })
  }
}

function runInstaller(restart: boolean): boolean {
  if (!installer || !existsSync(installer) || !app.isPackaged) return false
  const child = spawn(installer, restart ? ['/S', '--force-run'] : ['/S'], { detached: true, stdio: 'ignore' })
  child.unref()
  installer = null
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
    `https://github.com/${REPO}/issues/new?labels=desktop&title=${encodeURIComponent('[Escritorio] ')}&body=${encodeURIComponent(body)}`,
  )
}
