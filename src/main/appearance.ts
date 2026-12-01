/**
 * Fondo de Dezzy Style: una imagen o un video horizontal que el usuario elige del PC o pega como URL.
 * Se copia a la carpeta de Dezzy (así no se pierde si el original se mueve) y se sirve como
 * `dezzy-media://bg/<archivo>`. Sólo se guarda uno: al poner otro, el anterior se borra.
 */
import { app, dialog, net } from 'electron'
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { Readable } from 'node:stream'
import type { BackgroundResult } from '@shared/desktop'
import { fetchPinterest, isPinterestUrl } from './pinterest'

const MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
  gif: 'image/gif',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
}
const IMAGE_EXT = ['jpg', 'jpeg', 'png', 'webp', 'avif', 'gif']
const VIDEO_EXT = ['mp4', 'm4v', 'webm']
const NAME_RE = /^bg-\d{10,16}\.(jpg|jpeg|png|webp|avif|gif|mp4|m4v|webm)$/
const MAX_BYTES = 300 * 1024 * 1024

const dir = (): string => join(app.getPath('userData'), 'backgrounds')

function clearFolder(): void {
  if (!existsSync(dir())) return
  for (const f of readdirSync(dir())) if (NAME_RE.test(f)) rmSync(join(dir(), f), { force: true })
}

function store(bytes: Uint8Array, ext: string, name: string): BackgroundResult {
  mkdirSync(dir(), { recursive: true })
  clearFolder()
  const file = `bg-${Date.now()}.${ext}`
  writeFileSync(join(dir(), file), bytes)
  return { ok: true, url: `dezzy-media://bg/${file}`, kind: VIDEO_EXT.includes(ext) ? 'video' : 'image', name: name.slice(0, 120) }
}

/** Abre el selector de archivos del sistema. null = cancelado. */
export async function pickBackground(kind: 'image' | 'video'): Promise<BackgroundResult | null> {
  const res = await dialog.showOpenDialog({
    title: kind === 'video' ? 'Elige un video para el fondo' : 'Elige una imagen para el fondo',
    properties: ['openFile'],
    filters: [kind === 'video' ? { name: 'Videos', extensions: VIDEO_EXT } : { name: 'Imágenes', extensions: IMAGE_EXT }],
  })
  const path = res.filePaths[0]
  if (res.canceled || !path) return null
  const ext = extname(path).slice(1).toLowerCase()
  if (!MIME[ext]) return { ok: false, error: 'Ese formato no vale. Usa JPG, PNG o WebP, o un video MP4 o WebM.' }
  if (statSync(path).size > MAX_BYTES) return { ok: false, error: 'El archivo pesa más de 300 MB.' }
  return store(readFileSync(path), ext, path.split(/[\\/]/).pop() ?? 'fondo')
}

/** Descarga una imagen o un video desde una URL https. */
export async function backgroundFromUrl(raw: string): Promise<BackgroundResult> {
  if (isPinterestUrl(raw)) {
    const pin = await fetchPinterest(raw)
    return pin.ok ? store(pin.bytes, pin.ext, pin.name) : pin
  }
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    return { ok: false, error: 'Esa URL no es válida.' }
  }
  if (url.protocol !== 'https:') return { ok: false, error: 'La URL tiene que empezar por https://' }
  try {
    const res = await net.fetch(url.toString(), { redirect: 'follow' })
    if (!res.ok) return { ok: false, error: `No se pudo bajar (error ${res.status}).` }
    const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
    const ext = Object.entries(MIME).find(([, m]) => m === type)?.[0] ?? extname(url.pathname).slice(1).toLowerCase()
    if (!MIME[ext]) return { ok: false, error: 'Esa URL no es una imagen ni un video que Dezzy pueda usar.' }
    if (Number(res.headers.get('content-length') ?? 0) > MAX_BYTES) return { ok: false, error: 'El archivo pesa más de 300 MB.' }
    const bytes = new Uint8Array(await res.arrayBuffer())
    if (bytes.byteLength > MAX_BYTES) return { ok: false, error: 'El archivo pesa más de 300 MB.' }
    return store(bytes, ext, url.pathname.split('/').pop() || url.hostname)
  } catch {
    return { ok: false, error: 'No se pudo bajar. Revisa la URL y la conexión.' }
  }
}

export function clearBackground(): void {
  clearFolder()
}

/** Sirve el fondo con soporte de rangos (el video se repite y salta sin cortes). */
export function backgroundResponse(requested: string, range: string | null): Response {
  if (!NAME_RE.test(requested)) return new Response(null, { status: 404 })
  let name = requested
  // Sólo se guarda un fondo: si el nombre guardado ya no existe (se cambió desde otra ventana o perfil),
  // se sirve el que haya del mismo tipo en vez de dejar una imagen rota.
  if (!existsSync(join(dir(), name)) && existsSync(dir())) {
    const video = VIDEO_EXT.includes(extname(name).slice(1))
    name = readdirSync(dir()).find((f) => NAME_RE.test(f) && VIDEO_EXT.includes(extname(f).slice(1)) === video) ?? name
  }
  const path = join(dir(), name)
  if (!existsSync(path)) return new Response(null, { status: 404 })
  const size = statSync(path).size
  const mime = MIME[extname(name).slice(1)] ?? 'application/octet-stream'
  const m = /bytes=(\d*)-(\d*)/.exec(range ?? '')
  let start = m?.[1] ? Number(m[1]) : 0
  let end = m?.[2] ? Number(m[2]) : size - 1
  if (m && !m[1] && m[2]) {
    start = Math.max(0, size - Number(m[2]))
    end = size - 1
  }
  if (start >= size || start > end) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } })
  end = Math.min(end, size - 1)
  const body = Readable.toWeb(createReadStream(path, { start, end })) as ReadableStream
  return new Response(body, {
    status: range ? 206 : 200,
    headers: {
      'content-type': mime,
      'content-length': String(end - start + 1),
      'accept-ranges': 'bytes',
      ...(range ? { 'content-range': `bytes ${start}-${end}/${size}` } : {}),
    },
  })
}
