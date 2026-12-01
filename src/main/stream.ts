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
import { evalInSandbox, mintPoToken, resetBotGuard, resetPoToken } from './potoken'
import { innertubeFetch } from './innertubeFetch'
import { backgroundResponse } from './appearance'
import { artworkResponse } from './artwork'

/** Orden de clientes: el primero es el que funciona hoy; los demás, por si YouTube cambia. */
const CLIENTS: InnerTubeClient[] = ['TV_SIMPLY', 'YTMUSIC', 'MWEB', 'IOS']
const SESSION_TTL_MS = 6 * 60 * 60 * 1000
const PROBE_OFFSET = 1_200_000
/**
 * Tiempos límite. Sin ellos, una petición colgada (red que cambió, PC que despertó de la
 * suspensión, ventana de BotGuard muerta) dejaba la canción cargando para siempre.
 */
const SESSION_TIMEOUT_MS = 12_000
const INFO_TIMEOUT_MS = 8_000
const PROBE_TIMEOUT_MS = 6_000
const HEADERS_TIMEOUT_MS = 10_000
const RESOLVE_DEADLINE_MS = 35_000
/** Ventaja del cliente que ganó la última vez antes de lanzar a los demás en paralelo. */
const HEAD_START_MS = 1_500

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`tiempo agotado en ${label}`)), ms)
    promise.then(
      (v) => {
        clearTimeout(timer)
        resolve(v)
      },
      (e) => {
        clearTimeout(timer)
        reject(e)
      },
    )
  })
}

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

/** Tipo MIME (sin códecs) de una canción ya resuelta; lo necesita el Chromecast. */
export function streamMime(videoId: string): string | null {
  return cache.get(videoId)?.mime.split(';')[0].trim() || null
}

/** Formato de una canción ya resuelta, para la etiqueta del reproductor. */
export function streamInfo(videoId: string): StreamInfo | null {
  const r = cache.get(videoId)
  return r ? { codec: r.codec, kbps: r.kbps, loudnessDb: r.loudnessDb } : null
}

let session: { yt: Promise<Innertube>; createdAt: number } | null = null
const cache = new Map<string, Resolved>()
const inFlight = new Map<string, Promise<Resolved>>()

Platform.shim.fetch = innertubeFetch

Platform.shim.eval = async (data, env) => {
  const props: string[] = []
  if (env.n) props.push(`n: exportedVars.nFunction(${JSON.stringify(env.n)})`)
  if (env.sig) props.push(`sig: exportedVars.sigFunction(${JSON.stringify(env.sig)})`)
  return (await evalInSandbox(`${data.output}\nreturn { ${props.join(', ')} }`)) as Record<string, string>
}

/** Sesión anónima de streaming (visitorData real del servidor + reproductor para descifrar). */
function streamingSession(): Promise<Innertube> {
  if (!session || Date.now() - session.createdAt > SESSION_TTL_MS) {
    const yt = withTimeout(
      Innertube.create({ retrieve_player: true, generate_session_locally: false, fetch: innertubeFetch }),
      SESSION_TIMEOUT_MS,
      'crear la sesión',
    )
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

/**
 * Cliente + PoToken que ya sirvieron más allá del primer MB hace poco. Mientras dure la
 * confianza no se repite la sonda (un viaje de ida y vuelta menos por canción); si aun así
 * YouTube devolviera 403, el protocolo vuelve a resolver con sonda.
 */
const PROBE_TRUST_MS = 15 * 60 * 1000
const probeTrust = new Map<string, number>()
let lastWinner: InnerTubeClient | null = null

function trusted(client: InnerTubeClient, pot: string): boolean {
  return (probeTrust.get(`${client}|${pot}`) ?? 0) > Date.now()
}

function trust(client: InnerTubeClient, pot: string): void {
  probeTrust.set(`${client}|${pot}`, Date.now() + PROBE_TRUST_MS)
}

/** Clientes en orden: el que ganó la última vez primero. */
function orderedClients(): InnerTubeClient[] {
  return lastWinner ? [lastWinner, ...CLIENTS.filter((c) => c !== lastWinner)] : [...CLIENTS]
}

/**
 * Carrera de clientes, como en Android: el que ganó la última vez sale primero con una
 * pequeña ventaja; si falla o tarda más de HEAD_START_MS, salen todos los demás a la vez.
 * El primero que devuelve audio válido gana y no se espera a los lentos.
 */
function raceClients<T>(clients: InnerTubeClient[], attempt: (c: InnerTubeClient) => Promise<T | null>): Promise<T | null> {
  return new Promise<T | null>((resolve) => {
    if (clients.length === 0) return resolve(null)
    let running = 0
    let restStarted = false
    let settled = false
    const finish = (value: T | null): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(value)
    }
    const run = (client: InnerTubeClient): void => {
      running += 1
      attempt(client)
        .catch(() => null)
        .then((value) => {
          running -= 1
          if (value) return finish(value)
          if (client === clients[0]) startRest()
          if (running === 0 && restStarted) finish(null)
        })
    }
    const startRest = (): void => {
      if (restStarted) return
      restStarted = true
      for (const client of clients.slice(1)) run(client)
      if (running === 0) finish(null)
    }
    const timer = setTimeout(startRest, HEAD_START_MS)
    run(clients[0])
  })
}

/** Comprueba que la URL sirve más allá del primer MB (lo que YouTube corta sin PoToken). */
async function probe(url: string, length: number): Promise<boolean> {
  const start = length > PROBE_OFFSET + 1 ? PROBE_OFFSET : 0
  try {
    const res = await net.fetch(url, { headers: { Range: `bytes=${start}-${start}` }, signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) })
    await res.arrayBuffer()
    return res.status === 206 || res.status === 200
  } catch {
    return false
  }
}

async function tryClient(yt: Innertube, videoId: string, client: InnerTubeClient, pot: string): Promise<Resolved | null> {
  const info = await withTimeout(yt.getBasicInfo(videoId, { client, po_token: pot }), INFO_TIMEOUT_MS, client)
  const formats = info.streaming_data?.adaptive_formats ?? []
  const audio = formats
    .filter((f) => f.has_audio && !f.has_video)
    // Chromium reproduce Opus/WebM y AAC/MP4; por defecto, el de más bitrate.
    .sort((a, b) => b.bitrate - a.bitrate)
  // «Baja» ahorra datos con el más ligero; «Alta» se queda por debajo de 200 kbps de media
  // (el pico de bitrate del mejor Opus pasa de 200 y hacía caer a un formato mucho peor).
  const avg = (f: (typeof audio)[number]) => f.average_bitrate ?? f.bitrate
  const format =
    quality === 'low' ? audio[audio.length - 1] : quality === 'high' ? (audio.find((f) => avg(f) <= 200_000) ?? audio[0]) : audio[0]
  if (!format) return null
  let url = format.url && client === 'IOS' ? format.url : await format.decipher(yt.session.player)
  if (!url) return null
  if (!/[?&]pot=/.test(url)) url += `&pot=${encodeURIComponent(pot)}`
  const length = format.content_length ?? 0
  if (!trusted(client, pot)) {
    if (!(await probe(url, length))) return null
    trust(client, pot)
  }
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

/** Algo falló por dentro (BotGuard o la sesión): se rehace antes del reintento. */
function resetStreaming(hard: boolean): void {
  probeTrust.clear()
  session = null
  if (hard) resetBotGuard()
  else resetPoToken()
}

function looksStuck(errors: string[]): boolean {
  return errors.some((e) => /BotGuard|tiempo agotado|cerrado/i.test(e))
}

/** Sesión + PoToken; si fallan (ventana muerta, red caída), se rehacen una vez desde cero. */
async function sessionAndToken(): Promise<{ yt: Innertube; pot: string }> {
  const get = async (): Promise<{ yt: Innertube; pot: string }> => {
    const yt = await streamingSession()
    return { yt, pot: await mintPoToken(yt.session.context.client.visitorData ?? '') }
  }
  try {
    return await get()
  } catch (error) {
    console.warn('[dezzy-media] sesión o PoToken fallaron; se rehacen', error)
    resetStreaming(true)
    return get()
  }
}

async function resolveFresh(videoId: string, retried = false): Promise<Resolved> {
  const started = Date.now()
  const { yt, pot } = await sessionAndToken()
  const errors: string[] = []
  const attempt = async (client: InnerTubeClient): Promise<Resolved | null> => {
    try {
      const resolved = await tryClient(yt, videoId, client, pot)
      if (resolved) {
        console.info(`[dezzy-media] ${videoId} resuelto con ${client} en ${Date.now() - started} ms · ${resolved.codec} ${resolved.kbps} kbps`)
        lastWinner = client
        return resolved
      }
      errors.push(`${client}: sin audio válido`)
    } catch (error) {
      errors.push(`${client}: ${error instanceof Error ? error.message : String(error)}`)
    }
    return null
  }
  const resolved = await raceClients(orderedClients(), attempt)
  if (resolved) return resolved
  if (!retried) {
    console.warn(`[dezzy-media] ${videoId} sin audio en el primer intento; se rehace la sesión`, errors.join('; '))
    // Token o sesión caducados (o BotGuard colgado): se rehacen una vez.
    resetStreaming(looksStuck(errors))
    return resolveFresh(videoId, true)
  }
  throw new Error(`No se pudo obtener el audio (${errors.join('; ')})`)
}

export async function resolveStream(videoId: string, force = false): Promise<Resolved> {
  if (!VIDEO_ID_RE.test(videoId)) throw new Error('videoId no válido')
  const cached = cache.get(videoId)
  if (!force && cached && Date.now() < cached.expiresAt) return cached
  if (force) {
    cache.delete(videoId)
    probeTrust.clear()
  }
  let pending = inFlight.get(videoId)
  if (!pending) {
    // Plazo total: si algo se cuelga, la petición falla y la siguiente empieza de nuevo en vez
    // de esperar para siempre a la misma promesa.
    pending = withTimeout(resolveFresh(videoId), RESOLVE_DEADLINE_MS, 'resolver la canción')
      .then((r) => {
        cache.set(videoId, r)
        return r
      })
      .finally(() => inFlight.delete(videoId))
    inFlight.set(videoId, pending)
  }
  return pending
}

interface ResolvedVideo {
  url: string
  mime: string
  expiresAt: number
}
const videoCache = new Map<string, ResolvedVideo>()
const videoInFlight = new Map<string, Promise<ResolvedVideo>>()
const VIDEO_COOLDOWN_MS = 2_500
const videoCooldown = new Map<string, number>()

async function tryVideoClient(
  yt: Innertube,
  videoId: string,
  maxHeight: number,
  client: InnerTubeClient,
  pot: string,
): Promise<ResolvedVideo | null> {
  const info = await withTimeout(yt.getBasicInfo(videoId, { client, po_token: pot }), INFO_TIMEOUT_MS, client)
  const formats = (info.streaming_data?.adaptive_formats ?? [])
    .filter((f) => f.has_video && !f.has_audio && (f.height ?? 0) <= maxHeight && /avc1|vp9|vp09/.test(f.mime_type))
    // Más alto primero; a igual altura, H.264 (decodificación por hardware casi siempre).
    .sort((a, b) => (b.height ?? 0) - (a.height ?? 0) || Number(/avc1/.test(b.mime_type)) - Number(/avc1/.test(a.mime_type)))
  const format = formats[0]
  if (!format) return null
  let url = format.url && client === 'IOS' ? format.url : await format.decipher(yt.session.player)
  if (!url) return null
  if (!/[?&]pot=/.test(url)) url += `&pot=${encodeURIComponent(pot)}`
  if (!trusted(client, pot)) {
    if (!(await probe(url, format.content_length ?? 0))) return null
    trust(client, pot)
  }
  return { url, mime: format.mime_type.split(';')[0] || 'video/mp4', expiresAt: expiryOf(url) }
}

async function resolveVideoFresh(videoId: string, maxHeight: number, retried = false): Promise<ResolvedVideo> {
  const { yt, pot } = await sessionAndToken()
  const errors: string[] = []
  const attempt = (client: InnerTubeClient): Promise<ResolvedVideo | null> =>
    tryVideoClient(yt, videoId, maxHeight, client, pot).catch((error) => {
      errors.push(String(error))
      return null
    })
  const resolved = await raceClients(orderedClients(), attempt)
  if (resolved) return resolved
  if (!retried) {
    resetStreaming(looksStuck(errors))
    return resolveVideoFresh(videoId, maxHeight, true)
  }
  throw new Error('Sin vídeo disponible')
}

/**
 * Pista de vídeo sin audio del videoclip (el audio sigue siendo el de la canción, así la
 * calidad, el fundido y la normalización no cambian). Se elige la mayor altura ≤ maxHeight.
 * El reproductor pide varios rangos casi a la vez al empezar: todos comparten una resolución.
 */
async function resolveVideo(videoId: string, maxHeight: number, force = false): Promise<ResolvedVideo> {
  const key = `${videoId}@${maxHeight}`
  if (force) {
    videoCache.delete(key)
    probeTrust.clear()
  } else {
    const cached = videoCache.get(key)
    if (cached && Date.now() < cached.expiresAt) return cached
  }
  let pending = videoInFlight.get(key)
  if (!pending) {
    pending = withTimeout(resolveVideoFresh(videoId, maxHeight), RESOLVE_DEADLINE_MS, 'resolver el vídeo')
      .then((r) => {
        videoCooldown.delete(key)
        videoCache.set(key, r)
        return r
      })
      .catch((error) => {
        videoCooldown.set(key, Date.now() + VIDEO_COOLDOWN_MS)
        throw error
      })
      .finally(() => videoInFlight.delete(key))
    videoInFlight.set(key, pending)
  }
  return pending
}

/**
 * Trozo por petición a YouTube. Una sola petición larga (`bytes=0-`) YouTube la estrangula a ~1×
 * tiempo real y el videoclip vivía atascado; en trozos cada petición va a toda velocidad.
 * Al reproductor se le da igualmente UNA respuesta continua (los trozos encadenados): si se le
 * contesta con un trozo más corto de lo pedido, Chromium cree que el vídeo se acabó.
 */
const VIDEO_CHUNK = 2 * 1024 * 1024

export async function serveVideo(videoId: string, maxHeight: number, range: string): Promise<Response> {
  const key = `${videoId}@${maxHeight}`
  if ((videoCooldown.get(key) ?? 0) > Date.now()) {
    return new Response(null, { status: 503 })
  }
  let resolved = await resolveVideo(videoId, maxHeight)
  let refreshed = false
  const fetchRange = async (r: string): Promise<Response> => {
    for (let i = 0; i < 2; i++) {
      try {
        const up = await fetchWithHeadersTimeout(resolved.url, r)
        if ((up.status !== 403 && up.status !== 410) || refreshed) return up
        // URL caducada: se resuelve otra vez (una sola) y se sigue desde el mismo byte.
        await up.body?.cancel()
      } catch (error) {
        if (refreshed) {
          videoCache.delete(key)
          videoCooldown.set(key, Date.now() + VIDEO_COOLDOWN_MS)
          throw error
        }
      }
      refreshed = true
      resolved = await resolveVideo(videoId, maxHeight, true)
    }
    throw new Error('No se pudo obtener el rango de vídeo')
  }
  const headers = new Headers({ 'content-type': resolved.mime, 'accept-ranges': 'bytes', 'access-control-allow-origin': '*' })
  const passthrough = (up: Response): Response => {
    for (const name of ['content-length', 'content-range']) {
      const value = up.headers.get(name)
      if (value) headers.set(name, value)
    }
    headers.set('content-type', resolved.mime)
    return new Response(up.body, { status: up.status, headers })
  }

  const m = /^bytes=(\d+)-(\d*)$/.exec(range.trim())
  if (!m) return passthrough(await fetchRange(range))
  const start = Number(m[1])
  const wanted = m[2] ? Number(m[2]) : Infinity
  const first = await fetchRange(`bytes=${start}-${Math.min(wanted, start + VIDEO_CHUNK - 1)}`)
  const total = Number(/\/(\d+)\s*$/.exec(first.headers.get('content-range') ?? '')?.[1] ?? NaN)
  if (first.status !== 206 || !first.body || !Number.isFinite(total)) return passthrough(first)
  const end = Math.min(wanted, total - 1)

  let pos = start
  let reader = first.body.getReader()
  // El siguiente trozo se pide en cuanto empieza el actual: así no hay pausa entre trozos.
  let chunkEnd = Math.min(end, start + VIDEO_CHUNK - 1)
  let ahead: Promise<Response | null> | null = null
  const prefetch = (): void => {
    ahead = chunkEnd < end ? fetchRange(`bytes=${chunkEnd + 1}-${Math.min(end, chunkEnd + VIDEO_CHUNK)}`).catch(() => null) : null
  }
  const dropAhead = (): void => {
    void ahead?.then((r) => r?.body?.cancel())
    ahead = null
  }
  prefetch()
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      for (;;) {
        const { done, value } = await reader.read()
        if (!done) {
          pos += value.byteLength
          controller.enqueue(value)
          return
        }
        if (pos > end) return controller.close()
        // Si el trozo llegó entero se usa el pedido por adelantado; si llegó corto, se pide desde donde quedó.
        let next = pos === chunkEnd + 1 && ahead ? await ahead : null
        if (!next) {
          dropAhead()
          next = await fetchRange(`bytes=${pos}-${Math.min(end, pos + VIDEO_CHUNK - 1)}`)
        }
        if (next.status !== 206 || !next.body) {
          await next.body?.cancel()
          return controller.error(new Error(`vídeo: trozo ${next.status}`))
        }
        chunkEnd = Math.min(end, pos + VIDEO_CHUNK - 1)
        reader = next.body.getReader()
        prefetch()
      }
    },
    // El reproductor salta o cierra: se cortan también las peticiones a YouTube.
    cancel: () => {
      dropAhead()
      return reader.cancel()
    },
  })
  headers.set('content-length', String(end - start + 1))
  headers.set('content-range', `bytes ${start}-${end}/${total}`)
  return new Response(body, { status: 206, headers })
}

/**
 * Prepara la sesión de streaming (reproductor de YouTube para descifrar) y el PoToken de
 * BotGuard en segundo plano al abrir la app: la primera canción ya no paga esos segundos.
 */
export function warmUpStreaming(): void {
  streamingSession()
    .then((yt) => mintPoToken(yt.session.context.client.visitorData ?? ''))
    .catch(() => undefined)
}

/** Pre-resuelve el videoclip (cuando el modo vídeo está activo) antes de que se pida. */
export function prefetchVideo(videoId: string, maxHeight = 720): void {
  if (VIDEO_ID_RE.test(videoId)) resolveVideo(videoId, maxHeight).catch(() => undefined)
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

/**
 * Pide a YouTube con plazo para las cabeceras; el cuerpo (la canción) tarda lo que haga falta.
 *
 * Ojo: en `net.fetch`, cancelar el cuerpo (`body.cancel()`, o que el reproductor suelte la
 * respuesta al saltar o cambiar de canción) NO corta la descarga de abajo. La conexión se
 * quedaba ocupada a medio bajar y, cuando se juntaban varias en el mismo servidor de YouTube
 * (con tu proveedor suele ser siempre el mismo par), las peticiones nuevas no recibían
 * respuesta nunca: «No se pudo reproducir» en canciones que no estaban ya resueltas. Por eso
 * el cuerpo se envuelve y, al cancelarlo, se aborta la petición de verdad.
 */
async function fetchWithHeadersTimeout(url: string, range: string): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), HEADERS_TIMEOUT_MS)
  let res: Response
  try {
    res = await net.fetch(url, { headers: { Range: range }, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
  return abortOnCancel(res, controller)
}

/** El mismo `Response`, pero cancelar su cuerpo aborta la petición y libera la conexión. */
function abortOnCancel(res: Response, controller: AbortController): Response {
  if (!res.body) return res
  const reader = res.body.getReader()
  const body = new ReadableStream<Uint8Array>({
    async pull(stream) {
      try {
        const { done, value } = await reader.read()
        if (done) stream.close()
        else stream.enqueue(value)
      } catch (error) {
        stream.error(error)
      }
    },
    cancel(reason) {
      controller.abort(reason)
      return reader.cancel(reason).catch(() => undefined)
    },
  })
  return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers })
}

async function fetchUpstream(videoId: string, range: string, force: boolean): Promise<Response> {
  const resolved = await resolveStream(videoId, force)
  return fetchWithHeadersTimeout(resolved.url, range)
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
    const { host, pathname, searchParams } = new URL(request.url)
    const videoId = pathname.replace(/^\//, '')
    if (host === 'bg') return backgroundResponse(videoId, request.headers.get('Range'))
    if (host === 'art') return artworkResponse(searchParams.get('u'))
    if (host === 'video' && VIDEO_ID_RE.test(videoId)) {
      const h = Number(searchParams.get('h'))
      const maxHeight = [360, 480, 720, 1080].includes(h) ? h : 720
      try {
        return await serveVideo(videoId, maxHeight, request.headers.get('Range') ?? 'bytes=0-')
      } catch (error) {
        console.error('[dezzy-media] vídeo', videoId, error)
        return new Response(null, { status: 502 })
      }
    }
    if (host !== 'track' || !VIDEO_ID_RE.test(videoId)) return new Response(null, { status: 404 })
    try {
      return await trackResponse(videoId, request.headers.get('Range'))
    } catch (error) {
      console.error('[dezzy-media]', videoId, error)
      return new Response(null, { status: 502 })
    }
  })
}

/**
 * El audio de una canción con soporte de rangos: del disco si está descargada, si no de
 * YouTube. Lo usan el protocolo interno y el servidor del Chromecast (cast.ts).
 */
export async function trackResponse(videoId: string, rangeHeader: string | null): Promise<Response> {
  const local = localSource?.(videoId, rangeHeader)
  if (local) {
    // El audio pasa por Web Audio (saltar silencio), que pide CORS.
    const headers = new Headers(local.headers)
    headers.set('access-control-allow-origin', '*')
    return new Response(local.body, { status: local.status, headers })
  }
  const range = rangeHeader ?? 'bytes=0-'
  let upstream: Response
  try {
    upstream = await fetchUpstream(videoId, range, false)
  } catch (error) {
    // YouTube no contestó a la URL guardada (timeout o fallo de DNS/red): se resuelve otra vez.
    console.warn('[dezzy-media] fallo al leer stream; se resuelve de nuevo', videoId, (error as Error)?.message ?? error)
    try {
      upstream = await fetchUpstream(videoId, range, true)
    } catch (retryError) {
      cache.delete(videoId)
      throw retryError
    }
  }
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
}
