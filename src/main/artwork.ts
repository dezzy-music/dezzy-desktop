/**
 * Validación y caché local de portadas (equivalente a `OfflineArtworkCache.kt` de Android):
 * - Verifica cabecera y cierre real de JPEG, PNG, WebP y GIF.
 * - Rechaza placeholders grises pequeños de YouTube (<= 121x91 px).
 * - Escribe de forma atómica (.tmp -> rename) para evitar carátulas corruptas.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, net } from 'electron'

const MIN_IMAGE_BYTES = 128
const GRAY_PLACEHOLDER_MAX_W = 121
const GRAY_PLACEHOLDER_MAX_H = 91
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const PNG_IEND = Buffer.from([0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82])

function isGrayPlaceholder(width: number, height: number): boolean {
  return width > 0 && height > 0 && (width <= GRAY_PLACEHOLDER_MAX_W || height <= GRAY_PLACEHOLDER_MAX_H)
}

export function detectImageMime(buf: Buffer): string | null {
  if (buf.length < 12) return null
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg'
  if (buf.subarray(0, 8).equals(PNG_MAGIC)) return 'image/png'
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp'
  const hdr = buf.subarray(0, 6).toString('ascii')
  if (hdr === 'GIF87a' || hdr === 'GIF89a') return 'image/gif'
  return null
}

function pngDimensions(buf: Buffer): [number, number] | null {
  if (buf.length < 24 || buf.subarray(12, 16).toString('ascii') !== 'IHDR') return null
  return [buf.readUInt32BE(16), buf.readUInt32BE(20)]
}

function jpegDimensions(buf: Buffer): [number, number] | null {
  let i = 2
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) break
    const marker = buf[i + 1]
    if (marker === 0xd9 || marker === 0xda) break
    const len = buf.readUInt16BE(i + 2)
    if (len < 2 || i + 2 + len > buf.length) break
    if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7) || (marker >= 0xc9 && marker <= 0xcb)) {
      if (i + 9 <= buf.length) return [buf.readUInt16BE(i + 7), buf.readUInt16BE(i + 5)]
    }
    i += 2 + len
  }
  return null
}

function gifDimensions(buf: Buffer): [number, number] | null {
  if (buf.length < 10) return null
  return [buf.readUInt16LE(6), buf.readUInt16LE(8)]
}

/** Verifica integridad estructural del contenedor de imagen y descarta placeholders grises pequeños. */
export function isValidArtworkBuffer(buf: Buffer): { ok: boolean; mime: string | null } {
  if (buf.length < MIN_IMAGE_BYTES) return { ok: false, mime: null }
  const mime = detectImageMime(buf)
  if (!mime) return { ok: false, mime: null }

  const tail = buf.subarray(Math.max(0, buf.length - 256))
  if (mime === 'image/jpeg') {
    if (!tail.includes(Buffer.from([0xff, 0xd9]))) return { ok: false, mime }
    const dim = jpegDimensions(buf)
    if (dim && isGrayPlaceholder(dim[0], dim[1])) return { ok: false, mime }
    return { ok: true, mime }
  }
  if (mime === 'image/png') {
    if (!tail.includes(PNG_IEND)) return { ok: false, mime }
    const dim = pngDimensions(buf)
    if (dim && isGrayPlaceholder(dim[0], dim[1])) return { ok: false, mime }
    return { ok: true, mime }
  }
  if (mime === 'image/webp') {
    const riffSize = buf.readUInt32LE(4) + 8
    if (riffSize > buf.length) return { ok: false, mime }
    return { ok: true, mime }
  }
  if (mime === 'image/gif') {
    if (buf[buf.length - 1] !== 0x3b) return { ok: false, mime }
    const dim = gifDimensions(buf)
    if (dim && isGrayPlaceholder(dim[0], dim[1])) return { ok: false, mime }
    return { ok: true, mime }
  }
  return { ok: false, mime: null }
}

function extForMime(mime: string): string {
  if (mime === 'image/png') return 'png'
  if (mime === 'image/webp') return 'webp'
  if (mime === 'image/gif') return 'gif'
  return 'jpg'
}

function cacheDir(): string {
  const dir = join(app.getPath('userData'), 'artwork-cache')
  mkdirSync(dir, { recursive: true })
  return dir
}

function candidateUrls(rawUrl: string): string[] {
  const urls = [rawUrl]
  if (/i\.ytimg\.com\/vi\/[^/]+\/maxresdefault\.jpg/i.test(rawUrl)) {
    urls.push(rawUrl.replace(/maxresdefault\.jpg/i, 'sddefault.jpg'))
    urls.push(rawUrl.replace(/maxresdefault\.jpg/i, 'hqdefault.jpg'))
  }
  return urls
}

const inFlight = new Map<string, Promise<Response>>()

/** Sirve una carátula validada (y cacheada en disco de forma atómica) bajo `dezzy-media://art?u=<url>`. */
export async function artworkResponse(rawUrl: string | null): Promise<Response> {
  if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) return new Response(null, { status: 400 })
  const key = createHash('sha256').update(rawUrl).digest('hex').slice(0, 32)
  const dir = cacheDir()

  for (const ext of ['jpg', 'png', 'webp', 'gif']) {
    const file = join(dir, `${key}.${ext}`)
    if (existsSync(file)) {
      try {
        const buf = readFileSync(file)
        const check = isValidArtworkBuffer(buf)
        if (check.ok && check.mime) {
          return new Response(buf, {
            status: 200,
            headers: {
              'content-type': check.mime,
              'cache-control': 'public, max-age=86400',
              'access-control-allow-origin': '*',
            },
          })
        }
        rmSync(file, { force: true })
      } catch {
        rmSync(file, { force: true })
      }
    }
  }

  const running = inFlight.get(key)
  if (running) return (await running).clone()

  const task = (async (): Promise<Response> => {
    for (const url of candidateUrls(rawUrl)) {
      try {
        const res = await net.fetch(url, {
          headers: { 'user-agent': 'Mozilla/5.0 Dezzy/1.0' },
          signal: AbortSignal.timeout(10_000),
        })
        if (!res.ok) continue
        const buf = Buffer.from(await res.arrayBuffer())
        const check = isValidArtworkBuffer(buf)
        if (!check.ok || !check.mime) continue

        const ext = extForMime(check.mime)
        const dest = join(dir, `${key}.${ext}`)
        const tmp = `${dest}.tmp.${process.pid}`
        try {
          writeFileSync(tmp, buf)
          renameSync(tmp, dest)
        } catch {
          rmSync(tmp, { force: true })
        }

        return new Response(buf, {
          status: 200,
          headers: {
            'content-type': check.mime,
            'cache-control': 'public, max-age=86400',
            'access-control-allow-origin': '*',
          },
        })
      } catch {
        // Probar siguiente candidato de resolución.
      }
    }
    return new Response(null, { status: 404 })
  })()

  inFlight.set(key, task)
  try {
    return (await task).clone()
  } finally {
    inFlight.delete(key)
  }
}
