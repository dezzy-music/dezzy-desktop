/**
 * Descargas para escuchar sin conexión. Guarda el mismo audio que suena (el mejor que da
 * YouTube para esa canción) en la carpeta Música › Dezzy, y el reproductor lo usa en vez de la
 * red cuando la canción está descargada. Cuando el resolver lossless esté desplegado, la
 * calidad FLAC entrará aquí como otra fuente.
 */
import { app, dialog, net, shell } from 'electron'
import { createReadStream, existsSync, mkdirSync, statSync, statfsSync, unlinkSync } from 'node:fs'
import { open, rename } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { Readable } from 'node:stream'
import type { Track } from '@shared/music'
import { VIDEO_ID_RE } from '@shared/music'
import type { DownloadItem, DownloadPrefs, DownloadsState } from '@shared/sections'
import { jsonFile } from './jsonFile'
import { resolveStream } from './stream'

/** Trozos de 8 MB: YouTube corta las peticiones muy largas. */
const CHUNK = 8 * 1024 * 1024

interface Stored {
  items: (DownloadItem & { file: string | null; mime: string | null })[]
  queueClearedAt: number
  paused?: boolean
}

const file = jsonFile<Stored>('downloads.json', () => ({ items: [], queueClearedAt: 0 }))
/** `folder` vacío = Música › Dezzy. */
const prefsFile = jsonFile<DownloadPrefs>('downloadPrefs.json', () => ({ folder: '', concurrency: 2, limitGB: 0 }))
let listener: ((state: DownloadsState) => void) | null = null
let active = 0
let lastEmit = 0
/** Descargas en curso que hay que parar (al pausar). */
const stopping = new Set<string>()

class Stopped extends Error {}

function defaultFolder(): string {
  return join(app.getPath('music'), 'Dezzy')
}

export function downloadsFolder(): string {
  return prefsFile.read().folder || defaultFolder()
}

function prefs(): DownloadPrefs {
  const p = prefsFile.read()
  return { folder: downloadsFolder(), concurrency: Math.min(4, Math.max(1, p.concurrency || 2)), limitGB: Math.max(0, p.limitGB || 0) }
}

function freeBytes(): number | null {
  try {
    let dir = downloadsFolder()
    while (!existsSync(dir) && dirname(dir) !== dir) dir = dirname(dir)
    const st = statfsSync(dir)
    return Number(st.bavail) * Number(st.bsize)
  } catch {
    return null
  }
}

function doneBytes(items: Stored['items']): number {
  return items.filter((i) => i.state === 'done').reduce((s, i) => s + i.bytes, 0)
}

function publicState(): DownloadsState {
  const { items, queueClearedAt, paused } = file.read()
  const formats = new Map<string, { format: string; bytes: number; count: number }>()
  for (const i of items) {
    if (i.state !== 'done') continue
    const key = i.format ?? 'Audio'
    const f = formats.get(key) ?? { format: key, bytes: 0, count: 0 }
    f.bytes += i.bytes
    f.count++
    formats.set(key, f)
  }
  return {
    items: items.map(({ file: _f, mime: _m, ...rest }) => rest),
    folder: downloadsFolder(),
    totalBytes: doneBytes(items),
    queueClearedAt,
    paused: paused === true,
    prefs: prefs(),
    freeBytes: freeBytes(),
    byFormat: [...formats.values()].sort((a, b) => b.bytes - a.bytes),
  }
}

function emit(force = false): void {
  // El progreso llega muy seguido: como mucho 5 avisos por segundo.
  if (!force && Date.now() - lastEmit < 200) return
  lastEmit = Date.now()
  listener?.(publicState())
}

function update(videoId: string, patch: Partial<Stored['items'][number]>, force = true): void {
  const stored = file.read()
  file.write({ ...stored, items: stored.items.map((i) => (i.videoId === videoId ? { ...i, ...patch } : i)) })
  emit(force)
}

function safeName(track: Track): string {
  const base = `${track.artists ? `${track.artists} - ` : ''}${track.title}`
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120)
  return base || 'Canción'
}

function formatLabel(mime: string): { ext: string; label: string } {
  if (mime.includes('webm')) return { ext: 'webm', label: 'Opus' }
  if (mime.includes('mp4')) return { ext: 'm4a', label: 'AAC' }
  return { ext: 'audio', label: 'Audio' }
}

async function save(item: Stored['items'][number]): Promise<void> {
  update(item.videoId, { state: 'resolving', error: null, progress: 0 })
  const resolved = await resolveStream(item.videoId, true)
  const { ext, label } = formatLabel(resolved.mime)
  const folder = downloadsFolder()
  mkdirSync(folder, { recursive: true })
  let target = join(folder, `${safeName(item.track)}.${ext}`)
  if (existsSync(target)) target = join(folder, `${safeName(item.track)} (${item.videoId}).${ext}`)
  update(item.videoId, { state: 'saving', format: label, mime: resolved.mime })

  const total = resolved.length
  const handle = await open(`${target}.part`, 'w')
  let written = 0
  try {
    while (total <= 0 || written < total) {
      if (stopping.has(item.videoId)) throw new Stopped()
      const end = total > 0 ? Math.min(written + CHUNK, total) - 1 : written + CHUNK - 1
      let res = await net.fetch(resolved.url, { headers: { Range: `bytes=${written}-${end}` } })
      if (res.status === 403 || res.status === 410) {
        // La URL caducó a mitad: se pide otra y se sigue donde iba.
        await res.body?.cancel()
        const fresh = await resolveStream(item.videoId, true)
        res = await net.fetch(fresh.url, { headers: { Range: `bytes=${written}-${end}` } })
      }
      if (!res.ok || !res.body) throw new Error(`El audio respondió ${res.status}`)
      const buf = Buffer.from(await res.arrayBuffer())
      if (!buf.length) break
      await handle.write(buf, 0, buf.length, written)
      written += buf.length
      update(item.videoId, { progress: total > 0 ? written / total : 0, bytes: written }, false)
      if (total <= 0 && buf.length < CHUNK) break
    }
  } catch (error) {
    await handle.close()
    try {
      unlinkSync(`${target}.part`)
    } catch {
      // No llegó a crearse.
    }
    throw error
  }
  await handle.close()
  await rename(`${target}.part`, target)
  update(item.videoId, { state: 'done', progress: 1, bytes: written, file: target, finishedAt: Date.now() })
}

function pump(): void {
  const { concurrency, limitGB } = prefs()
  while (active < concurrency) {
    const stored = file.read()
    if (stored.paused) return
    const next = stored.items.find((i) => i.state === 'queued')
    if (!next) return
    if (limitGB > 0 && doneBytes(stored.items) >= limitGB * 1024 ** 3) {
      update(next.videoId, { state: 'error', error: 'Se alcanzó el límite de espacio', finishedAt: Date.now() })
      continue
    }
    active++
    update(next.videoId, { state: 'resolving' })
    save(next)
      .catch((error) => {
        if (error instanceof Stopped) {
          update(next.videoId, { state: 'queued', progress: 0, bytes: 0 })
          return
        }
        update(next.videoId, {
          state: 'error',
          error: error instanceof Error ? error.message : 'No se pudo descargar',
          finishedAt: Date.now(),
        })
      })
      .finally(() => {
        stopping.delete(next.videoId)
        active--
        pump()
      })
  }
}

/** «Pausar todo»: para lo que se está bajando (vuelve a la cola) y no empieza nada más. */
export function setPaused(paused: boolean): DownloadsState {
  file.write({ ...file.read(), paused })
  if (paused) {
    for (const i of file.read().items) if (i.state === 'resolving' || i.state === 'saving') stopping.add(i.videoId)
  } else pump()
  emit(true)
  return publicState()
}

/** Reintenta todas las que fallaron. */
export function retryFailed(): DownloadsState {
  const stored = file.read()
  file.write({ ...stored, items: stored.items.map((i) => (i.state === 'error' ? { ...i, state: 'queued' as const, error: null } : i)) })
  emit(true)
  pump()
  return publicState()
}

export function setPrefs(patch: Partial<DownloadPrefs>): DownloadsState {
  const cur = prefsFile.read()
  const next: DownloadPrefs = {
    folder: typeof patch.folder === 'string' ? (patch.folder === defaultFolder() ? '' : patch.folder) : cur.folder,
    concurrency: typeof patch.concurrency === 'number' ? Math.min(4, Math.max(1, Math.round(patch.concurrency))) : cur.concurrency,
    limitGB: typeof patch.limitGB === 'number' ? Math.min(2000, Math.max(0, Math.round(patch.limitGB))) : cur.limitGB,
  }
  prefsFile.write(next)
  emit(true)
  pump()
  return publicState()
}

/** Elige otra carpeta; lo ya descargado se queda donde estaba. */
export async function chooseFolder(): Promise<DownloadsState> {
  const res = await dialog.showOpenDialog({
    title: 'Carpeta de descargas',
    defaultPath: downloadsFolder(),
    properties: ['openDirectory', 'createDirectory'],
  })
  if (!res.canceled && res.filePaths[0]) return setPrefs({ folder: res.filePaths[0] })
  return publicState()
}

export function initDownloads(onChange: (state: DownloadsState) => void): void {
  listener = onChange
  // Lo que se quedó a medias al cerrar vuelve a la cola.
  const stored = file.read()
  file.write({
    ...stored,
    items: stored.items.map((i) => (i.state === 'resolving' || i.state === 'saving' ? { ...i, state: 'queued', progress: 0 } : i)),
  })
  pump()
}

export function downloadsState(): DownloadsState {
  return publicState()
}

export function enqueue(tracks: Track[]): DownloadsState {
  const stored = file.read()
  const known = new Set(stored.items.map((i) => i.videoId))
  const fresh = tracks
    .filter((t) => t.videoId && VIDEO_ID_RE.test(t.videoId) && !known.has(t.videoId))
    .slice(0, 500)
    .map(
      (t): Stored['items'][number] => ({
        videoId: t.videoId!,
        track: {
          videoId: t.videoId,
          title: String(t.title).slice(0, 300),
          artists: String(t.artists ?? '').slice(0, 300),
          album: t.album ? String(t.album).slice(0, 300) : null,
          thumbnail: typeof t.thumbnail === 'string' && t.thumbnail.startsWith('https://') ? t.thumbnail : null,
          duration: typeof t.duration === 'number' ? t.duration : null,
        },
        state: 'queued',
        progress: 0,
        bytes: 0,
        format: null,
        error: null,
        addedAt: Date.now(),
        finishedAt: null,
        file: null,
        mime: null,
      }),
    )
  // Reintento: las que fallaron vuelven a la cola.
  const retry = new Set(tracks.map((t) => t.videoId))
  file.write({
    ...stored,
    items: [
      ...stored.items.map((i) => (i.state === 'error' && retry.has(i.videoId) ? { ...i, state: 'queued' as const, error: null } : i)),
      ...fresh,
    ],
  })
  emit(true)
  pump()
  return publicState()
}

/** Borra la descarga (y su archivo) de este ordenador. */
export function remove(videoId: string): DownloadsState {
  const stored = file.read()
  const item = stored.items.find((i) => i.videoId === videoId)
  if (item?.state === 'resolving' || item?.state === 'saving') return publicState()
  if (item?.file) {
    try {
      unlinkSync(item.file)
    } catch {
      // Ya no estaba: no pasa nada.
    }
  }
  file.write({ ...stored, items: stored.items.filter((i) => i.videoId !== videoId) })
  emit(true)
  return publicState()
}

export function clearFinished(): DownloadsState {
  const stored = file.read()
  file.write({ ...stored, items: stored.items.filter((i) => i.state !== 'error'), queueClearedAt: Date.now() })
  emit(true)
  return publicState()
}

export async function openFolder(): Promise<void> {
  const folder = downloadsFolder()
  mkdirSync(folder, { recursive: true })
  await shell.openPath(folder)
}

/** Si la canción está descargada, la sirve desde el disco (con rangos para poder saltar). */
export function localResponse(videoId: string, range: string | null): Response | null {
  const item = file.read().items.find((i) => i.videoId === videoId && i.state === 'done')
  if (!item?.file || !existsSync(item.file)) return null
  const size = statSync(item.file).size
  const m = /bytes=(\d*)-(\d*)/.exec(range ?? '')
  let start = m?.[1] ? Number(m[1]) : 0
  let end = m?.[2] ? Number(m[2]) : size - 1
  if (!m?.[1] && m?.[2]) {
    start = Math.max(0, size - Number(m[2]))
    end = size - 1
  }
  if (start >= size || start > end) {
    return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } })
  }
  end = Math.min(end, size - 1)
  const body = Readable.toWeb(createReadStream(item.file, { start, end })) as ReadableStream
  return new Response(body, {
    status: range ? 206 : 200,
    headers: {
      'content-type': item.mime ?? 'audio/webm',
      'content-length': String(end - start + 1),
      'accept-ranges': 'bytes',
      ...(range ? { 'content-range': `bytes ${start}-${end}/${size}` } : {}),
    },
  })
}

export function isDownloaded(videoId: string): boolean {
  return file.read().items.some((i) => i.videoId === videoId && i.state === 'done')
}
