/**
 * Fondos desde Pinterest. Todo pasa aquí, en el proceso principal: el renderer sólo manda el texto pegado.
 *
 * Acepta pin.it/…, pinterest.<país>/pin/… y enlaces directos a i.pinimg.com / v1.pinimg.com.
 * Cada salto (redirecciones incluidas) se comprueba contra la lista de hosts de Pinterest, y cada
 * descarga tiene tiempo límite, tipo comprobado (cabecera + firma de los primeros bytes) y tope de tamaño.
 */
import { net } from 'electron'

export type PinMedia = { video?: string; image?: string; title: string }
export type PinResult = { ok: true; bytes: Uint8Array; kind: 'image' | 'video'; ext: string; name: string } | { ok: false; error: string }

const PAGE_TIMEOUT = 15_000
const MEDIA_TIMEOUT = 90_000
const PAGE_MAX = 8 * 1024 * 1024
const IMAGE_MAX = 40 * 1024 * 1024
const VIDEO_MAX = 300 * 1024 * 1024
const MAX_HOPS = 5
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'

const IMAGE_TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif' }
const VIDEO_TYPES: Record<string, string> = { 'video/mp4': 'mp4', 'video/webm': 'webm' }

const ERR = {
  invalid: 'Ese enlace no es de un pin de Pinterest. Copia el enlace del pin (pin.it/… o pinterest.com/pin/…).',
  gone: 'No se encuentra ese pin: puede ser privado o haberse borrado.',
  offline: 'Sin conexión. Prueba otra vez cuando vuelva internet.',
  timeout: 'Pinterest tarda demasiado en responder. Prueba otra vez.',
  big: 'La imagen o el video del pin pesa demasiado.',
  type: 'Ese pin no tiene una imagen ni un video que Dezzy pueda usar.',
  fail: 'No se pudo bajar el pin. Prueba otra vez en un rato.',
}

class PinError extends Error {}

const PINTEREST_HOST = /^(?:[a-z0-9-]+\.)?pinterest\.(?:com|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/
const PINIMG_HOST = /^(?:i|v|v1|v2)\.pinimg\.com$/

const isPinterestHost = (h: string): boolean => h === 'pin.it' || PINTEREST_HOST.test(h)
const isPinimgHost = (h: string): boolean => PINIMG_HOST.test(h)

/** ¿Lo pegado parece de Pinterest? Sirve para mandarlo aquí en vez de a la descarga genérica. */
export function isPinterestUrl(raw: string): boolean {
  const u = parse(raw)
  return !!u && (isPinterestHost(u.hostname) || isPinimgHost(u.hostname))
}

function parse(raw: string): URL | null {
  let s = raw.trim()
  if (!/^[a-z]+:\/\//i.test(s)) s = `https://${s}` // «pin.it/abc» sin https:// también vale
  try {
    const u = new URL(s)
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
    u.protocol = 'https:'
    u.hostname = u.hostname.toLowerCase()
    return u.username || u.password || u.port ? null : u
  } catch {
    return null
  }
}

const pinId = (u: URL): string | null => /\/pin\/(?:[^/]*--)?(\d{5,22})(?:\/|$)/.exec(u.pathname)?.[1] ?? null

/** fetch con tiempo límite y redirecciones a mano: cada salto tiene que seguir en hosts permitidos. */
async function get(start: URL, allow: (host: string) => boolean, timeout: number, accept: string): Promise<{ res: Response; url: URL }> {
  const signal = AbortSignal.timeout(timeout)
  let url = start
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    if (url.protocol !== 'https:' || !allow(url.hostname)) throw new PinError(ERR.invalid)
    let res: Response
    try {
      // fetch de Node, no net.fetch: con la pila de Chromium (cabeceras sec-ch-ua de Electron) Pinterest
      // devuelve una página sin los datos del pin ni og:image. Sigue siendo el proceso principal.
      res = await fetch(url.toString(), {
        redirect: 'manual',
        signal,
        headers: { 'user-agent': UA, accept, 'accept-language': 'es-ES,es;q=0.9,en;q=0.8' },
      })
    } catch (e) {
      if (signal.aborted) throw new PinError(ERR.timeout)
      throw new PinError(net.isOnline() ? ERR.fail : ERR.offline, { cause: e })
    }
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location')
      void res.body?.cancel()
      if (!loc) throw new PinError(ERR.fail)
      url = new URL(loc, url)
      continue
    }
    return { res, url }
  }
  throw new PinError(ERR.fail)
}

/** Lee el cuerpo entero sin pasar de `max` bytes (corta la descarga en cuanto se pasa). */
async function readCapped(res: Response, max: number, tooBig: string): Promise<Uint8Array> {
  if (Number(res.headers.get('content-length') ?? 0) > max) {
    void res.body?.cancel()
    throw new PinError(tooBig)
  }
  if (!res.body) return new Uint8Array(await res.arrayBuffer())
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > max) {
      void reader.cancel()
      throw new PinError(tooBig)
    }
    chunks.push(value)
  }
  const out = new Uint8Array(total)
  let at = 0
  for (const c of chunks) {
    out.set(c, at)
    at += c.byteLength
  }
  return out
}

/** Firma de los primeros bytes: que el archivo sea de verdad lo que dice la cabecera. */
function sniff(b: Uint8Array): string | null {
  if (b.byteLength < 12) return null
  const ascii = (from: number, to: number): string => String.fromCharCode(...b.subarray(from, to))
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg'
  if (b[0] === 0x89 && ascii(1, 4) === 'PNG') return 'png'
  if (ascii(0, 4) === 'GIF8') return 'gif'
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'webp'
  if (ascii(4, 8) === 'ftyp') return /^avi[fs]/.test(ascii(8, 12)) ? 'avif' : 'mp4'
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'webm'
  return null
}

const unescapeJson = (s: string): string => s.replace(/\\u002F/gi, '/').replace(/\\\//g, '/')

/** Saca del HTML del pin el mejor medio del propio pin (no de los relacionados que vienen debajo). */
function pickFromPage(html: string, id: string): PinMedia | null {
  // Bloque de datos del pin pedido: Pinterest lo manda como respuesta Relay de «v3GetPinQueryv2».
  const at = html.indexOf('"v3GetPinQueryv2"')
  const end = at < 0 ? -1 : html.indexOf('</script>', at)
  const raw = at < 0 ? '' : unescapeJson(html.slice(at, end < 0 ? at + 200_000 : end))
  // Sólo vale si es el pin pedido; si no, se tira de og:image, que siempre es el del pin.
  const block = raw.includes(`"entityId":"${id}"`) ? raw : ''
  const title = (/"seoTitle":"([^"]{1,200})"/.exec(block)?.[1] ?? /<meta content="([^"]{1,200})"[^>]*og:title"/.exec(html)?.[1] ?? '')
    .replace(/\\u([0-9a-f]{4})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")

  let video: string | undefined
  if (block) {
    // Pin de video normal: el MP4 de 720p es H.264 (los «hevcMp4» no se ven en todos los PC).
    video =
      /"v720P":\{[^}]*?"url":"(https:\/\/v1\.pinimg\.com\/[^"]+\.mp4)"/.exec(block)?.[1] ??
      /"(https:\/\/v1\.pinimg\.com\/videos\/mc\/[^"]+\.mp4)"/.exec(block)?.[1] ??
      // Pin de idea (storyPinData): sólo trae HLS; el MP4 se saca luego de su lista maestra.
      /"(https:\/\/v1\.pinimg\.com\/videos\/iht\/hls\/[0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f]{32}\.m3u8)"/.exec(block)?.[1]
  }
  let image: string | undefined
  const sig = /"imageSignature":"([0-9a-f]{32})"/.exec(block)?.[1] ?? /i\.pinimg\.com\/\w+\/[0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f]{2}\/([0-9a-f]{32})/.exec(ogImage(html) ?? '')?.[1]
  if (sig) image = new RegExp(`https://i\\.pinimg\\.com/originals/[0-9a-f/]{9}${sig}\\.(jpg|jpeg|png|webp|gif)`).exec(unescapeJson(html))?.[0]
  image ??= ogImage(html) ?? undefined
  return video || image ? { video, image, title } : null
}

function ogImage(html: string): string | null {
  const m = /<meta[^>]+content="(https:\/\/i\.pinimg\.com\/[^"]+)"[^>]*property="og:image"/.exec(html) ?? /<meta[^>]+property="og:image"[^>]*content="(https:\/\/i\.pinimg\.com\/[^"]+)"/.exec(html)
  return m?.[1] ?? null
}

/** Para un enlace directo a i.pinimg.com: prueba antes el original a toda resolución. */
function originalsFor(u: URL): URL[] {
  const m = /^\/[^/]+\/([0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f]{32})\.(\w+)$/.exec(u.pathname)
  if (!m || u.pathname.startsWith('/originals/')) return [u]
  const exts = [m[2], 'jpg', 'png', 'webp', 'gif'].filter((e, i, a) => a.indexOf(e) === i)
  return [...exts.map((e) => new URL(`https://i.pinimg.com/originals/${m[1]}.${e}`)), u]
}

async function download(u: URL, kind: 'image' | 'video'): Promise<{ bytes: Uint8Array; ext: string; kind: 'image' | 'video' }> {
  const { res } = await get(u, isPinimgHost, MEDIA_TIMEOUT, kind === 'video' ? 'video/*' : 'image/avif,image/webp,image/*')
  if (res.status === 403 || res.status === 404) {
    void res.body?.cancel()
    throw new PinError(ERR.gone)
  }
  if (!res.ok) {
    void res.body?.cancel()
    throw new PinError(ERR.fail)
  }
  const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
  const isVideo = type in VIDEO_TYPES
  if (!(type in IMAGE_TYPES) && !isVideo) {
    void res.body?.cancel()
    throw new PinError(ERR.type)
  }
  const bytes = await readCapped(res, isVideo ? VIDEO_MAX : IMAGE_MAX, ERR.big)
  const real = sniff(bytes)
  // La firma manda: un .jpg que en realidad es WebP se guarda como .webp; algo que no es imagen/video, fuera.
  const allowed = isVideo ? Object.values(VIDEO_TYPES) : Object.values(IMAGE_TYPES)
  if (!real || !allowed.includes(real)) throw new PinError(ERR.type)
  return { bytes, ext: real, kind: isVideo ? 'video' : 'image' }
}

/** Busca el medio del pin. No descarga nada todavía. */
export async function resolvePin(raw: string): Promise<PinMedia> {
  const start = parse(raw)
  if (!start || !(isPinterestHost(start.hostname) || isPinimgHost(start.hostname))) throw new PinError(ERR.invalid)
  if (isPinimgHost(start.hostname)) {
    return start.hostname === 'i.pinimg.com' ? { image: start.toString(), title: '' } : { video: start.toString(), title: '' }
  }

  let url = start
  if (start.hostname === 'pin.it') {
    // El acortador lleva a api.pinterest.com y de ahí al pin. Se sigue con la misma lista de hosts.
    const { res, url: landed } = await get(start, isPinterestHost, PAGE_TIMEOUT, 'text/html')
    void res.body?.cancel()
    if (res.status === 404) throw new PinError(ERR.gone)
    url = landed
  }
  const id = pinId(url)
  if (!id) throw new PinError(start.hostname === 'pin.it' ? ERR.gone : ERR.invalid)

  const { res } = await get(new URL(`https://www.pinterest.com/pin/${id}/`), isPinterestHost, PAGE_TIMEOUT, 'text/html')
  if (res.status === 404 || res.status === 410) {
    void res.body?.cancel()
    throw new PinError(ERR.gone)
  }
  if (!res.ok) {
    void res.body?.cancel()
    throw new PinError(ERR.fail)
  }
  const html = new TextDecoder().decode(await readCapped(res, PAGE_MAX, ERR.fail))
  const media = pickFromPage(html, id)
  if (!media) throw new PinError(ERR.gone)
  return media
}

/**
 * HLS de un pin de idea → MP4 H.264 equivalentes, del más ancho al más estrecho (hasta 1920 px).
 * Pinterest publica cada ancho de la lista maestra también como `iht/expMp4/<hash>_<ancho>w.mp4`.
 */
async function mp4sFromHls(m3u8: URL): Promise<URL[]> {
  const m = /^\/videos\/iht\/hls\/([0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f]{32})\.m3u8$/.exec(m3u8.pathname)
  if (!m) return []
  const mp4 = (w: number): URL => new URL(`https://v1.pinimg.com/videos/iht/expMp4/${m[1]}_${w}w.mp4`)
  let widths: number[] = []
  try {
    const { res } = await get(m3u8, isPinimgHost, PAGE_TIMEOUT, 'application/vnd.apple.mpegurl,*/*')
    if (res.ok) {
      const text = new TextDecoder().decode(await readCapped(res, 256 * 1024, ERR.fail))
      widths = [...text.matchAll(/_(\d{3,4})w\.m3u8/g)].map((x) => Number(x[1]))
    } else void res.body?.cancel()
  } catch (e) {
    if (e instanceof PinError && e.message === ERR.offline) throw e
  }
  const list = [...new Set([...widths.filter((w) => w <= 1920), 720])].sort((x, y) => y - x)
  return list.map(mp4)
}

/** Enlace de Pinterest → bytes listos para guardar como fondo. Si el video no se puede bajar, queda la imagen. */
export async function fetchPinterest(raw: string): Promise<PinResult> {
  try {
    const media = await resolvePin(raw)
    const label = media.title.trim()
    const name = label ? `Pinterest · ${label}` : 'Pin de Pinterest'
    const groups: { kind: 'image' | 'video'; urls: () => Promise<URL[]> }[] = []
    if (media.video) {
      const v = new URL(media.video)
      groups.push({ kind: 'video', urls: async () => (v.pathname.endsWith('.m3u8') ? mp4sFromHls(v) : [v]) })
    }
    if (media.image) {
      const i = new URL(media.image)
      groups.push({ kind: 'image', urls: async () => originalsFor(i) })
    }
    let last: unknown = null
    for (const g of groups) {
      for (const u of await g.urls()) {
        try {
          const got = await download(u, g.kind)
          return { ok: true, ...got, name }
        } catch (e) {
          last = e
          if (e instanceof PinError && e.message === ERR.offline) throw e
          // «No existe esa resolución» → se prueba la siguiente; otro fallo → se pasa al siguiente grupo.
          if (!(e instanceof PinError) || e.message !== ERR.gone) break
        }
      }
    }
    throw last ?? new PinError(ERR.fail)
  } catch (e) {
    return { ok: false, error: e instanceof PinError ? e.message : ERR.fail }
  }
}
