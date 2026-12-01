/**
 * Google Cast desde el ordenador (Chromecast, teles con Google TV, altavoces Nest), sin
 * paquetes nuevos:
 * - Búsqueda mDNS de `_googlecast._tcp.local` con `dgram`.
 * - Protocolo Cast v2: TLS al puerto 8009 y mensajes `CastMessage` (protobuf) escritos a mano.
 * - El audio lo sirve este ordenador por HTTP en la red local (con rangos, para poder saltar);
 *   el dispositivo lo pide aquí, así que si se cierra Dezzy la música para.
 *
 * Se usa el receptor multimedia por defecto de Google (`CC1AD845`): sólo audio, con
 * carátula, título y artista en la tele.
 */
import { randomBytes } from 'node:crypto'
import dgram from 'node:dgram'
import http from 'node:http'
import os from 'node:os'
import { Readable } from 'node:stream'
import tls from 'node:tls'
import type { CastDevice, CastKind, CastLoad, CastPlayerState, CastSession, CastState } from '@shared/cast'
import { VIDEO_ID_RE } from '@shared/music'
import { streamMime, trackResponse } from './stream'
import * as wifiCast from './wifiCast'

const MDNS_ADDR = '224.0.0.251'
const MDNS_PORT = 5353
const SERVICE = '_googlecast._tcp.local'
const DEFAULT_RECEIVER = 'CC1AD845'

const NS_CONNECTION = 'urn:x-cast:com.google.cast.tp.connection'
const NS_HEARTBEAT = 'urn:x-cast:com.google.cast.tp.heartbeat'
const NS_RECEIVER = 'urn:x-cast:com.google.cast.receiver'
const NS_MEDIA = 'urn:x-cast:com.google.cast.media'

/* ── Estado ── */

interface Found extends CastDevice {
  ip: string
  port: number
  seen: number
}

const found = new Map<string, Found>()
let searching = false
let lastError: string | null = null
let session: CastSession | null = null
let emit: (state: CastState) => void = () => undefined

export function castState(): CastState {
  const cutoff = Date.now() - 10 * 60_000
  const devices = [...found.values()]
    .filter((d) => d.seen >= cutoff)
    .sort((a, b) => a.name.localeCompare(b.name, 'es'))
    .map(({ id, name, model, kind }) => ({ id, name, model, kind }))
  return { searching, devices, session: session ? { ...session } : null, error: lastError, wifi: wifiCast.wifiState() }
}

function changed(): void {
  emit(castState())
}

export function initCast(onState: (state: CastState) => void): void {
  emit = onState
  wifiCast.initWifiCast(changed)
}

/* ── mDNS ── */

function encodeName(name: string): Buffer {
  const parts = name.split('.').map((label) => {
    const bytes = Buffer.from(label, 'utf8')
    return Buffer.concat([Buffer.from([bytes.length]), bytes])
  })
  return Buffer.concat([...parts, Buffer.from([0])])
}

/** Pregunta PTR por los Cast de la red. */
function queryPacket(): Buffer {
  const header = Buffer.alloc(12)
  header.writeUInt16BE(1, 4) // una pregunta
  const tail = Buffer.alloc(4)
  tail.writeUInt16BE(12, 0) // PTR
  tail.writeUInt16BE(1, 2) // IN
  return Buffer.concat([header, encodeName(SERVICE), tail])
}

function readName(buf: Buffer, start: number): [string, number] {
  const labels: string[] = []
  let off = start
  let end = -1
  for (let guard = 0; guard < 128; guard++) {
    if (off >= buf.length) throw new Error('nombre cortado')
    const len = buf[off]
    if (len === 0) {
      off += 1
      break
    }
    if ((len & 0xc0) === 0xc0) {
      if (end < 0) end = off + 2
      off = ((len & 0x3f) << 8) | buf[off + 1]
      continue
    }
    labels.push(buf.toString('utf8', off + 1, off + 1 + len))
    off += 1 + len
  }
  return [labels.join('.'), end >= 0 ? end : off]
}

interface Records {
  ptr: string[]
  srv: Map<string, { port: number; target: string }>
  txt: Map<string, Record<string, string>>
  a: Map<string, string>
}

function parsePacket(buf: Buffer): Records {
  const out: Records = { ptr: [], srv: new Map(), txt: new Map(), a: new Map() }
  if (buf.length < 12) return out
  const qd = buf.readUInt16BE(4)
  const total = buf.readUInt16BE(6) + buf.readUInt16BE(8) + buf.readUInt16BE(10)
  let off = 12
  for (let i = 0; i < qd; i++) off = readName(buf, off)[1] + 4
  for (let i = 0; i < total && off < buf.length; i++) {
    const [name, next] = readName(buf, off)
    off = next
    const type = buf.readUInt16BE(off)
    const rdlen = buf.readUInt16BE(off + 8)
    const rd = off + 10
    off = rd + rdlen
    const key = name.toLowerCase()
    if (type === 12) {
      out.ptr.push(readName(buf, rd)[0])
    } else if (type === 33) {
      out.srv.set(key, { port: buf.readUInt16BE(rd + 4), target: readName(buf, rd + 6)[0].toLowerCase() })
    } else if (type === 16) {
      const txt: Record<string, string> = {}
      let p = rd
      while (p < rd + rdlen) {
        const len = buf[p]
        const entry = buf.toString('utf8', p + 1, p + 1 + len)
        const eq = entry.indexOf('=')
        if (eq > 0) txt[entry.slice(0, eq).toLowerCase()] = entry.slice(eq + 1)
        p += 1 + len
      }
      out.txt.set(key, txt)
    } else if (type === 1 && rdlen === 4) {
      out.a.set(key, `${buf[rd]}.${buf[rd + 1]}.${buf[rd + 2]}.${buf[rd + 3]}`)
    }
  }
  return out
}

function kindOf(model: string, caps: number): CastKind {
  if (/group/i.test(model)) return 'group'
  // Bit 0 de «ca»: tiene salida de vídeo.
  return caps & 1 ? 'tv' : 'speaker'
}

function onPacket(msg: Buffer, from: dgram.RemoteInfo): void {
  let rec: Records
  try {
    rec = parsePacket(msg)
  } catch {
    return
  }
  const instances = new Set<string>([...rec.ptr.map((p) => p.toLowerCase()), ...rec.txt.keys(), ...rec.srv.keys()])
  let added = false
  for (const instance of instances) {
    if (!instance.endsWith(SERVICE.toLowerCase())) continue
    const txt = rec.txt.get(instance)
    if (!txt) continue
    const srv = rec.srv.get(instance)
    const id = txt.id || instance
    const model = txt.md || 'Google Cast'
    const prev = found.get(id)
    const device: Found = {
      id,
      name: txt.fn || prev?.name || model,
      model,
      kind: kindOf(model, Number(txt.ca) || 0),
      ip: (srv && rec.a.get(srv.target)) || prev?.ip || from.address,
      port: srv?.port ?? prev?.port ?? 8009,
      seen: Date.now(),
    }
    if (!prev || prev.name !== device.name || prev.ip !== device.ip || prev.port !== device.port) added = true
    found.set(id, device)
  }
  if (added) changed()
}

let searchTimer: NodeJS.Timeout | null = null

/** Busca durante unos segundos. Pregunta desde un puerto propio (respuesta directa) y escucha también el 5353. */
export function search(): void {
  if (searching) return
  searching = true
  lastError = null
  changed()
  wifiCast.searchDlna()
  const sockets: dgram.Socket[] = []
  const packet = queryPacket()

  const direct = dgram.createSocket({ type: 'udp4', reuseAddr: true })
  direct.on('message', onPacket)
  direct.on('error', () => undefined)
  direct.bind(0, () => {
    try {
      direct.setMulticastTTL(255)
    } catch {
      // Sin TTL propio: vale el del sistema.
    }
    for (const delay of [0, 900, 2500]) {
      setTimeout(() => direct.send(packet, MDNS_PORT, MDNS_ADDR, () => undefined), delay)
    }
  })
  sockets.push(direct)

  // Respuestas multicast (algunos altavoces contestan sólo así). Si el sistema tiene el
  // 5353 ocupado en exclusiva, se sigue con el socket directo.
  const shared = dgram.createSocket({ type: 'udp4', reuseAddr: true })
  shared.on('message', onPacket)
  shared.on('error', () => undefined)
  shared.bind(MDNS_PORT, () => {
    for (const ip of localIPv4s()) {
      try {
        shared.addMembership(MDNS_ADDR, ip.address)
      } catch {
        // Interfaz sin multicast.
      }
    }
  })
  sockets.push(shared)

  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    searchTimer = null
    for (const s of sockets) {
      try {
        s.close()
      } catch {
        // Ya cerrado.
      }
    }
    searching = false
    changed()
  }, 5000)
}

/* ── Red local ── */

function localIPv4s(): os.NetworkInterfaceInfoIPv4[] {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((i): i is os.NetworkInterfaceInfoIPv4 => !!i && i.family === 'IPv4' && !i.internal)
}

function toInt(ip: string): number {
  return ip.split('.').reduce((acc, part) => ((acc << 8) | Number(part)) >>> 0, 0)
}

/** La IP de este ordenador en la misma subred que el dispositivo. */
function localIpFor(target: string): string | null {
  const t = toInt(target)
  const list = localIPv4s()
  const same = list.find((i) => ((toInt(i.address) ^ t) & toInt(i.netmask)) === 0)
  return (same ?? list[0])?.address ?? null
}

/* ── Servidor de audio para el dispositivo ── */

const token = randomBytes(16).toString('hex')
let server: http.Server | null = null
let serverPort = 0

function ensureServer(): Promise<number> {
  if (server && serverPort) return Promise.resolve(serverPort)
  return new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => void serve(req, res))
    srv.on('error', reject)
    srv.listen(0, '0.0.0.0', () => {
      server = srv
      serverPort = (srv.address() as { port: number }).port
      resolve(serverPort)
    })
  })
}

async function serve(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  const match = /^\/cast\/([0-9a-f]{32})\/([A-Za-z0-9_-]{11})$/.exec(req.url ?? '')
  if (!match || match[1] !== token || !VIDEO_ID_RE.test(match[2]) || (req.method !== 'GET' && req.method !== 'HEAD')) {
    res.writeHead(404).end()
    return
  }
  const asked = typeof req.headers.range === 'string' ? req.headers.range : null
  try {
    const upstream = await trackResponse(match[2], asked)
    const headers: Record<string, string> = {}
    upstream.headers.forEach((value, name) => {
      headers[name] = value
    })
    let status = upstream.status
    // Sin «Range» en la petición, se contesta como archivo entero (200), no como trozo.
    if (!asked && status === 206) {
      status = 200
      const total = /\/(\d+)$/.exec(headers['content-range'] ?? '')?.[1]
      delete headers['content-range']
      if (total) headers['content-length'] = total
    }
    res.writeHead(status, headers)
    if (req.method === 'HEAD' || !upstream.body) {
      await upstream.body?.cancel()
      res.end()
      return
    }
    const body = Readable.fromWeb(upstream.body as import('node:stream/web').ReadableStream)
    res.on('close', () => body.destroy())
    body.on('error', () => res.destroy())
    body.pipe(res)
  } catch (error) {
    console.warn('[cast] audio', error)
    if (!res.headersSent) res.writeHead(502)
    res.end()
  }
}

/* ── Protocolo Cast v2 ── */

function varint(n: number): Buffer {
  const out: number[] = []
  while (n > 127) {
    out.push((n & 0x7f) | 0x80)
    n >>>= 7
  }
  out.push(n)
  return Buffer.from(out)
}

function stringField(num: number, value: string): Buffer {
  const bytes = Buffer.from(value, 'utf8')
  return Buffer.concat([varint((num << 3) | 2), varint(bytes.length), bytes])
}

function encodeMessage(source: string, destination: string, namespace: string, payload: string): Buffer {
  const body = Buffer.concat([
    varint((1 << 3) | 0), varint(0), // protocol_version = CASTV2_1_0
    stringField(2, source),
    stringField(3, destination),
    stringField(4, namespace),
    varint((5 << 3) | 0), varint(0), // payload_type = STRING
    stringField(6, payload),
  ])
  const length = Buffer.alloc(4)
  length.writeUInt32BE(body.length, 0)
  return Buffer.concat([length, body])
}

interface CastMessage {
  source: string
  destination: string
  namespace: string
  data: Record<string, unknown>
}

function decodeMessage(buf: Buffer): CastMessage | null {
  const strings = new Map<number, string>()
  let off = 0
  const readVarint = (): number => {
    let result = 0
    let shift = 0
    while (off < buf.length) {
      const byte = buf[off++]
      result += (byte & 0x7f) * 2 ** shift
      if (!(byte & 0x80)) break
      shift += 7
    }
    return result
  }
  while (off < buf.length) {
    const key = readVarint()
    const num = key >>> 3
    const wire = key & 7
    if (wire === 0) readVarint()
    else if (wire === 2) {
      const len = readVarint()
      strings.set(num, buf.toString('utf8', off, off + len))
      off += len
    } else if (wire === 1) off += 8
    else if (wire === 5) off += 4
    else return null
  }
  const payload = strings.get(6)
  if (!payload) return null
  try {
    return {
      source: strings.get(2) ?? '',
      destination: strings.get(3) ?? '',
      namespace: strings.get(4) ?? '',
      data: JSON.parse(payload) as Record<string, unknown>,
    }
  } catch {
    return null
  }
}

type Waiter = { test(msg: CastMessage): boolean; resolve(msg: CastMessage): void; reject(error: Error): void; timer: NodeJS.Timeout }

class CastClient {
  private socket: tls.TLSSocket
  private buffer = Buffer.alloc(0)
  private requestId = 1
  private waiters = new Set<Waiter>()
  private heartbeat: NodeJS.Timeout | null = null
  closed = false

  constructor(
    ip: string,
    port: number,
    private onMessage: (msg: CastMessage) => void,
    private onClose: () => void,
  ) {
    // Los Cast usan certificados propios: no hay CA que comprobar en la red local.
    this.socket = tls.connect({ host: ip, port, rejectUnauthorized: false })
    this.socket.setKeepAlive(true, 10_000)
    this.socket.on('data', (chunk: Buffer) => this.onData(chunk))
    this.socket.on('error', () => this.close())
    this.socket.on('close', () => this.close())
  }

  ready(): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('No contesta')), 8000)
      this.socket.once('secureConnect', () => {
        clearTimeout(timer)
        this.send(NS_CONNECTION, 'receiver-0', { type: 'CONNECT' })
        this.heartbeat = setInterval(() => this.send(NS_HEARTBEAT, 'receiver-0', { type: 'PING' }), 5000)
        resolve()
      })
      this.socket.once('error', (e) => {
        clearTimeout(timer)
        reject(e)
      })
    })
  }

  send(namespace: string, destination: string, data: Record<string, unknown>): void {
    if (this.closed) return
    this.socket.write(encodeMessage('sender-0', destination, namespace, JSON.stringify(data)))
  }

  /** Manda una orden con `requestId` y espera la respuesta que lo lleve. */
  request(namespace: string, destination: string, data: Record<string, unknown>, timeoutMs = 10_000): Promise<CastMessage> {
    const requestId = this.requestId++
    const answer = this.waitFor((m) => m.data.requestId === requestId, timeoutMs)
    this.send(namespace, destination, { ...data, requestId })
    return answer
  }

  waitFor(test: (msg: CastMessage) => boolean, timeoutMs = 10_000): Promise<CastMessage> {
    return new Promise((resolve, reject) => {
      const waiter: Waiter = {
        test,
        resolve,
        reject,
        timer: setTimeout(() => {
          this.waiters.delete(waiter)
          reject(new Error('Sin respuesta del dispositivo'))
        }, timeoutMs),
      }
      this.waiters.add(waiter)
    })
  }

  nextRequestId(): number {
    return this.requestId++
  }

  private onData(chunk: Buffer): void {
    this.buffer = Buffer.concat([this.buffer, chunk])
    while (this.buffer.length >= 4) {
      const len = this.buffer.readUInt32BE(0)
      if (len > 1_000_000) {
        this.close()
        return
      }
      if (this.buffer.length < 4 + len) break
      const msg = decodeMessage(this.buffer.subarray(4, 4 + len))
      this.buffer = this.buffer.subarray(4 + len)
      if (!msg) continue
      if (msg.namespace === NS_HEARTBEAT && msg.data.type === 'PING') {
        this.send(NS_HEARTBEAT, msg.source, { type: 'PONG' })
        continue
      }
      for (const w of [...this.waiters]) {
        if (w.test(msg)) {
          clearTimeout(w.timer)
          this.waiters.delete(w)
          w.resolve(msg)
        }
      }
      this.onMessage(msg)
    }
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    if (this.heartbeat) clearInterval(this.heartbeat)
    for (const w of this.waiters) {
      clearTimeout(w.timer)
      w.reject(new Error('Conexión cerrada'))
    }
    this.waiters.clear()
    this.socket.destroy()
    this.onClose()
  }
}

/* ── Transmisión ── */

let client: CastClient | null = null
let transportId: string | null = null
let appSessionId: string | null = null
let mediaSessionId: number | null = null
let statusTimer: NodeJS.Timeout | null = null
let device: Found | null = null

function appOf(data: Record<string, unknown>): { transportId: string; sessionId: string; appId: string } | null {
  const status = data.status as { applications?: { appId: string; transportId: string; sessionId: string }[] } | undefined
  return status?.applications?.find((a) => a.appId === DEFAULT_RECEIVER) ?? null
}

function onCastMessage(msg: CastMessage): void {
  if (!session) return
  const data = msg.data
  if (msg.namespace === NS_RECEIVER && data.type === 'RECEIVER_STATUS') {
    const status = data.status as { volume?: { level?: number } } | undefined
    if (typeof status?.volume?.level === 'number') session.volume = status.volume.level
    // Otra app (o el mando de la tele) ha cerrado la nuestra.
    if (transportId && !appOf(data)) {
      endSession(`La transmisión se cerró en ${session.name}`)
      return
    }
    changed()
  } else if (msg.namespace === NS_MEDIA && data.type === 'MEDIA_STATUS') {
    const list = data.status as { mediaSessionId: number; playerState: CastPlayerState; currentTime?: number; idleReason?: string }[] | undefined
    const st = list?.[0]
    if (!st) return
    mediaSessionId = st.mediaSessionId
    session.playerState = st.playerState
    if (typeof st.currentTime === 'number') {
      session.time = st.currentTime
      session.at = Date.now()
    }
    if (st.playerState === 'IDLE' && st.idleReason === 'ERROR') lastError = `${session.name} no pudo reproducir la canción`
    changed()
  } else if (msg.namespace === NS_MEDIA && (data.type === 'LOAD_FAILED' || data.type === 'LOAD_CANCELLED')) {
    lastError = `${session.name} no pudo cargar la canción`
    changed()
  } else if (msg.namespace === NS_CONNECTION && data.type === 'CLOSE' && msg.source === transportId) {
    endSession(`La transmisión se cerró en ${session.name}`)
  }
}

function endSession(error: string | null): void {
  if (statusTimer) clearInterval(statusTimer)
  statusTimer = null
  const c = client
  client = null
  transportId = null
  appSessionId = null
  mediaSessionId = null
  device = null
  session = null
  lastError = error
  c?.close()
  changed()
}

export async function connectTo(id: string): Promise<{ ok: boolean; message?: string }> {
  const target = found.get(id)
  if (!target) return { ok: false, message: 'Ese dispositivo ya no está en la red' }
  if (session) stop()
  lastError = null
  device = target
  session = {
    deviceId: target.id,
    name: target.name,
    kind: target.kind,
    status: 'connecting',
    playerState: null,
    time: null,
    at: Date.now(),
    volume: null,
    videoId: null,
  }
  changed()
  const c = new CastClient(target.ip, target.port, onCastMessage, () => {
    if (client === c) endSession(session ? `Se perdió la conexión con ${session.name}` : null)
  })
  client = c
  try {
    await c.ready()
    c.send(NS_RECEIVER, 'receiver-0', { type: 'LAUNCH', appId: DEFAULT_RECEIVER, requestId: c.nextRequestId() })
    const launched = await c.waitFor((m) => m.namespace === NS_RECEIVER && m.data.type === 'RECEIVER_STATUS' && !!appOf(m.data)?.transportId, 20_000)
    if (client !== c) return { ok: false }
    const app = appOf(launched.data)!
    transportId = app.transportId
    appSessionId = app.sessionId
    c.send(NS_CONNECTION, transportId, { type: 'CONNECT' })
    if (session) session.status = 'connected'
    statusTimer = setInterval(() => {
      if (client && transportId && mediaSessionId !== null) {
        client.send(NS_MEDIA, transportId, { type: 'GET_STATUS', mediaSessionId, requestId: client.nextRequestId() })
      }
    }, 4000)
    changed()
    return { ok: true }
  } catch (error) {
    if (client === c) endSession(`No se pudo conectar con ${target.name}`)
    return { ok: false, message: (error as Error).message }
  }
}

export async function load(item: CastLoad): Promise<void> {
  const c = client
  if (!c || !transportId || !device || !session || !VIDEO_ID_RE.test(item.videoId)) return
  const ip = localIpFor(device.ip)
  if (!ip) {
    lastError = 'Este ordenador no tiene red local'
    changed()
    return
  }
  let port: number
  try {
    port = await ensureServer()
  } catch {
    lastError = 'No se pudo preparar el audio para la tele'
    changed()
    return
  }
  const url = `http://${ip}:${port}/cast/${token}/${item.videoId}`
  session.videoId = item.videoId
  mediaSessionId = null
  changed()
  try {
    const answer = await c.request(NS_MEDIA, transportId, {
      type: 'LOAD',
      sessionId: appSessionId,
      autoplay: item.playing,
      currentTime: Math.max(0, item.at),
      media: {
        contentId: url,
        contentUrl: url,
        streamType: 'BUFFERED',
        contentType: streamMime(item.videoId) ?? 'audio/webm',
        metadata: {
          metadataType: 3,
          title: item.title,
          artist: item.artist,
          ...(item.album ? { albumName: item.album } : {}),
          images: item.thumbnail ? [{ url: item.thumbnail }] : [],
        },
      },
    }, 20_000)
    if (answer.data.type === 'LOAD_FAILED') {
      lastError = `${session?.name ?? 'El dispositivo'} no pudo cargar la canción`
      changed()
    }
  } catch {
    // El estado llega igualmente por MEDIA_STATUS; si no, el panel lo dirá al refrescar.
  }
}

function media(type: string, extra: Record<string, unknown> = {}): void {
  if (!client || !transportId || mediaSessionId === null) return
  client.send(NS_MEDIA, transportId, { type, mediaSessionId, requestId: client.nextRequestId(), ...extra })
}

export function play(): void {
  media('PLAY')
}

export function pause(): void {
  media('PAUSE')
}

export function seek(seconds: number): void {
  if (Number.isFinite(seconds)) media('SEEK', { currentTime: Math.max(0, seconds) })
}

export function volume(level: number): void {
  if (!client || !Number.isFinite(level)) return
  const v = Math.min(1, Math.max(0, level))
  client.send(NS_RECEIVER, 'receiver-0', { type: 'SET_VOLUME', volume: { level: v }, requestId: client.nextRequestId() })
  if (session) session.volume = v
}

export function stop(): void {
  if (client && appSessionId) {
    client.send(NS_RECEIVER, 'receiver-0', { type: 'STOP', sessionId: appSessionId, requestId: client.nextRequestId() })
  }
  endSession(null)
}

export function closeCast(): void {
  stop()
  wifiCast.stopWifiServer()
  if (searchTimer) clearTimeout(searchTimer)
  server?.close()
  server = null
}
