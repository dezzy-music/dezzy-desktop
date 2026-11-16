/**
 * Resolución de audio de YouTube y protocolo interno `dezzy-media://track/<videoId>`.
 *
 * Probado en 2026-11: sin PoToken YouTube corta todos los clientes tras el primer MB.
 * El cliente TV_SIMPLY con descifrado del reproductor + PoToken de BotGuard (ligado al
 * visitorData) sirve la canción completa, con rangos abiertos. Las peticiones de streaming
 * van sin cookie de cuenta, para que las ráfagas no afecten a la sesión del usuario.
 */
import { net, protocol } from 'electron'
import { Innertube, Platform } from 'youtubei.js'
import type { Types } from 'youtubei.js'

type InnerTubeClient = Types.InnerTubeClient
import { MEDIA_SCHEME, VIDEO_ID_RE, type AudioQuality, type StreamInfo } from '@shared/music'
import { evalInSandbox, mintPoToken, resetPoToken } from './potoken'

/** Orden de clientes: el primero es el que funciona hoy; los demás, por si YouTube cambia. */
const CLIENTS: InnerTubeClient[] = ['TV_SIMPLY', 'YTMUSIC', 'MWEB', 'IOS']
const SESSION_TTL_MS = 6 * 60 * 60 * 1000
const PROBE_OFFSET = 1_200_000

interface Resolved {
  url: string
  mime: string
  length: number
  expiresAt: number
  codec: string
  kbps: number
  loudnessDb: number | null
}

/** Calidad elegida en Ajustes › Reproductor y audio. «Máxima» usará el lossless cuando exista. */
let quality: AudioQuality = 'auto'

export function setQuality(q: AudioQuality): void {
  if (q === quality) return
  quality = q
  // Lo ya resuelto se pidió con la calidad anterior.
  cache.clear()
}

/** Formato de una canción ya resuelta, para la etiqueta del reproductor. */
export function streamInfo(videoId: string): StreamInfo | null {
  const r = cache.get(videoId)
  return r ? { codec: r.codec, kbps: r.kbps, loudnessDb: r.loudnessDb } : null
}

let session: { yt: Promise<Innertube>; createdAt: number } | null = null
const cache = new Map<string, Resolved>()
const inFlight = new Map<string, Promise<Resolved>>()

Platform.shim.eval = async (data, env) => {
  const props: string[] = []
  if (env.n) props.push(`n: exportedVars.nFunction(${JSON.stringify(env.n)})`)
  if (env.sig) props.push(`sig: exportedVars.sigFunction(${JSON.stringify(env.sig)})`)
  return (await evalInSandbox(`${data.output}\nreturn { ${props.join(', ')} }`)) as Record<string, string>
}

/** Sesión anónima de streaming (visitorData real del servidor + reproductor para descifrar). */
function streamingSession(): Promise<Innertube> {
  if (!session || Date.now() - session.createdAt > SESSION_TTL_MS) {
    const yt = Innertube.create({ retrieve_player: true, generate_session_locally: false })
    yt.catch(() => {
      if (session?.yt === yt) session = null
    })
    session = { yt, createdAt: Date.now() }
    cache.clear()
  }
  return session.yt
}

function expiryOf(url: string): number {
  const expire = Number(new URL(url).searchParams.get('expire'))
  const fallback = Date.now() + 60 * 60 * 1000
  return Number.isFinite(expire) && expire > 0 ? expire * 1000 - 5 * 60 * 1000 : fallback
}

/** Comprueba que la URL sirve más allá del primer MB (lo que YouTube corta sin PoToken). */
async function probe(url: string, length: number): Promise<boolean> {
  const start = length > PROBE_OFFSET + 1 ? PROBE_OFFSET : 0
  try {
    const res = await net.fetch(url, { headers: { Range: `bytes=${start}-${start}` } })
    await res.arrayBuffer()
    return res.status === 206 || res.status === 200
  } catch {
    return false
  }
}

async function tryClient(yt: Innertube, videoId: string, client: InnerTubeClient, pot: string): Promise<Resolved | null> {
  const info = await yt.getBasicInfo(videoId, { client, po_token: pot })
  const formats = info.streaming_data?.adaptive_formats ?? []
  const audio = formats
    .filter((f) => f.has_audio && !f.has_video)
    // Chromium reproduce Opus/WebM y AAC/MP4; por defecto, el de más bitrate.
    .sort((a, b) => b.bitrate - a.bitrate)
  // «Baja» ahorra datos con el más ligero; «Alta» se queda por debajo de 200 kbps.
  const format =
    quality === 'low' ? audio[audio.length - 1] : quality === 'high' ? (audio.find((f) => f.bitrate <= 200_000) ?? audio[0]) : audio[0]
  if (!format) return null
  let url = format.url && client === 'IOS' ? format.url : await format.decipher(yt.session.player)
  if (!url) return null
  if (!/[?&]pot=/.test(url)) url += `&pot=${encodeURIComponent(pot)}`
  const length = format.content_length ?? 0
  if (!(await probe(url, length))) return null
  const codec = /codecs="?([a-z0-9]+)/i.exec(format.mime_type)?.[1] ?? format.mime_type.split('/')[1] ?? ''
  return {
    url,
    mime: format.mime_type.split(';')[0] || 'audio/webm',
    length,
    expiresAt: expiryOf(url),
    codec: (codec.startsWith('mp4a') ? 'AAC' : codec).toUpperCase(),
    kbps: Math.round((format.average_bitrate ?? format.bitrate) / 1000),
    loudnessDb: typeof format.loudness_db === 'number' ? format.loudness_db : null,
  }
}

async function resolveFresh(videoId: string, retried = false): Promise<Resolved> {
  const yt = await streamingSession()
  const visitor = yt.session.context.client.visitorData ?? ''
  const pot = await mintPoToken(visitor)
  const errors: string[] = []
  for (const client of CLIENTS) {
    try {
      const resolved = await tryClient(yt, videoId, client, pot)
      if (resolved) return resolved
      errors.push(`${client}: sin audio válido`)
    } catch (error) {
      errors.push(`${client}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  if (!retried) {
    // Token o sesión caducados: se rehacen una vez.
    resetPoToken()
    session = null
    return resolveFresh(videoId, true)
  }
  throw new Error(`No se pudo obtener el audio (${errors.join('; ')})`)
}

export async function resolveStream(videoId: string, force = false): Promise<Resolved> {
  if (!VIDEO_ID_RE.test(videoId)) throw new Error('videoId no válido')
  const cached = cache.get(videoId)
  if (!force && cached && Date.now() < cached.expiresAt) return cached
  let pending = inFlight.get(videoId)
  if (!pending) {
    pending = resolveFresh(videoId)
      .then((r) => {
        cache.set(videoId, r)
        return r
      })
      .finally(() => inFlight.delete(videoId))
    inFlight.set(videoId, pending)
  }
  return pending
}

/** Pre-resuelve la siguiente canción para que empiece sin espera. */
export function prefetchStream(videoId: string): void {
  if (VIDEO_ID_RE.test(videoId)) resolveStream(videoId).catch(() => undefined)
}

/** Debe llamarse antes de `app.ready`. */
export function registerMediaScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: MEDIA_SCHEME, privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, corsEnabled: true } },
  ])
}

async function fetchUpstream(videoId: string, range: string, force: boolean): Promise<Response> {
  const resolved = await resolveStream(videoId, force)
  return net.fetch(resolved.url, { headers: { Range: range } })
}

type LocalSource = (videoId: string, range: string | null) => Response | null
let localSource: LocalSource | null = null

/** Las canciones descargadas se sirven desde el disco, sin red. */
export function setLocalSource(source: LocalSource): void {
  localSource = source
}

/** Sirve el audio con soporte de rangos (para poder saltar a cualquier punto). */
export function handleMediaScheme(): void {
  protocol.handle(MEDIA_SCHEME, async (request) => {
    const { host, pathname } = new URL(request.url)
    const videoId = pathname.replace(/^\//, '')
    if (host !== 'track' || !VIDEO_ID_RE.test(videoId)) return new Response(null, { status: 404 })
    const local = localSource?.(videoId, request.headers.get('Range'))
    if (local) {
      // El audio pasa por Web Audio (saltar silencio), que pide CORS.
      const headers = new Headers(local.headers)
      headers.set('access-control-allow-origin', '*')
      return new Response(local.body, { status: local.status, headers })
    }
    const range = request.headers.get('Range') ?? 'bytes=0-'
    try {
      let upstream = await fetchUpstream(videoId, range, false)
      if (upstream.status === 403 || upstream.status === 410) {
        await upstream.body?.cancel()
        upstream = await fetchUpstream(videoId, range, true)
      }
      const resolved = cache.get(videoId)
      const headers = new Headers()
      for (const name of ['content-length', 'content-range']) {
        const value = upstream.headers.get(name)
        if (value) headers.set(name, value)
      }
      headers.set('content-type', resolved?.mime ?? upstream.headers.get('content-type') ?? 'audio/webm')
      headers.set('accept-ranges', 'bytes')
      headers.set('access-control-allow-origin', '*')
      return new Response(upstream.body, { status: upstream.status, headers })
    } catch (error) {
      console.error('[dezzy-media]', videoId, error)
      return new Response(null, { status: 502 })
    }
  })
}
