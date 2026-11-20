/**
 * Dezzy Connect («dezzy-connect-v1»): encuentra los Dezzy de tu grupo en la red de casa y habla
 * con ellos directamente, sin servidores. La otra mitad vive en Android
 * (`com.dezzy.music.connect.DezzyConnect`); los dos lados deben cambiar a la vez.
 *
 * Grupo: el móvil genera una clave de 32 bytes y la manda al vincular (campo `connect.key` de
 * dezzy-link-v1). Todo lo que tenga esa clave es tuyo. De ella salen
 *   disc = HMAC-SHA256(clave, "dezzy-connect-v1|disc")   para los avisos en la red
 *   auth = HMAC-SHA256(clave, "dezzy-connect-v1|auth")   para abrir conexiones
 *
 * Avisos (UDP 47830, difusión): "DZC1" + iv(12) + AES-256-GCM(disc, JSON) + etiqueta(16), con
 * JSON {v:1, t:"here"|"look", id, name, kind:"pc"|"phone", port}. «look» pide a los demás que
 * contesten con «here» directamente a quien pregunta. Sin la clave no se entiende nada.
 *
 * Conexión (TCP al `port` del aviso). Tramas: longitud (4 bytes, big endian) + cuerpo.
 *   1. cliente → {v:1, t:"hi", id, name, kind, n}                     (JSON en claro; n = 16 bytes hex)
 *   2. servidor → {v:1, t:"hi", id, name, kind, n, mac: HMAC(auth, "srv|nC|nS")}
 *   3. cliente → {t:"auth", mac: HMAC(auth, "cli|nC|nS")}
 *   Clave de sesión = HMAC(auth, "sess|nC|nS"). Desde ahí cada cuerpo es AES-256-GCM (texto +
 *   etiqueta) con iv = [dirección (0 cliente, 1 servidor), 0, 0, 0, contador de 8 bytes big endian];
 *   el contador empieza en 0 por dirección y sube de uno en uno: repetir o reordenar corta.
 *   Mensajes: {t:"ping", a} → {t:"pong", a, b} para medir el reloj; {t:"bye"}; el resto los
 *   entiende la interfaz (ConnectMessage). `pb.at` viaja en el reloj de quien lo manda.
 */
import { app, safeStorage } from 'electron'
import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import dgram from 'node:dgram'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import { join } from 'node:path'
import type { ConnectEvent, ConnectMessage, ConnectState, DeviceKind } from '@shared/connect'
import { jsonFile } from './jsonFile'

const PORT = 47830
const MAGIC = Buffer.from('DZC1')
const ANNOUNCE_MS = 15_000
const SEARCH_MS = 12_000
const SEARCH_EVERY_MS = 3_000
const AVAILABLE_MS = 40_000
const HANDSHAKE_MS = 6_000
const OPEN_TRIES = 3
const REFRESH_WAIT_MS = 2_000
const PING_MS = 4_000
const IDLE_MS = 20_000
const MAX_FRAME = 512 * 1024
const MAX_DEVICES = 20
const ID_RE = /^[0-9a-f]{16}$/
const HEX64 = /^[0-9a-f]{64}$/
const NONCE_RE = /^[0-9a-f]{32}$/
const FORWARDED = new Set(['take', 'state', 'cmd', 'stop', 'drift', 'offset', 'ctrl'])
/** Conexiones abiertas a la vez (4 dispositivos con este). */
const MAX_LINKS = 3

interface Known {
  id: string
  name: string
  kind: DeviceKind
}

const store = jsonFile<{ id: string; devices: Known[] }>('connect.json', () => ({
  id: randomBytes(8).toString('hex'),
  devices: [],
}))

interface Peer {
  sock: net.Socket
  incoming: boolean
  /** 0 si abrimos nosotros, 1 si nos llamaron. */
  dir: 0 | 1
  id: string
  name: string
  kind: DeviceKind
  nonce: Buffer
  theirNonce: Buffer | null
  key: Buffer | null
  sendCtr: bigint
  recvCtr: bigint
  buf: Buffer
  /** Su reloj menos el nuestro, en ms. */
  offset: number
  rtt: number | null
  samples: { rtt: number; offset: number }[]
  lastRx: number
  timers: NodeJS.Timeout[]
  closed: boolean
  onReady?: (ok: boolean, message?: string) => void
}

let disc: Buffer | null = null
let auth: Buffer | null = null
let udp: dgram.Socket | null = null
let server: net.Server | null = null
let tcpPort = 0
/** Conexiones abiertas, por id del otro. */
const links = new Map<string, Peer>()
let pending = 0
let lastError: string | null = null
let searchUntil = 0
let searchTimer: NodeJS.Timeout | null = null
let announceTimer: NodeJS.Timeout | null = null
let refreshTimer: NodeJS.Timeout | null = null
let emitTimer: NodeJS.Timeout | null = null
const seen = new Map<string, { ip: string; port: number; lastSeen: number }>()
let onEvent: (event: ConnectEvent) => void = () => undefined

/* ── Cifrado ── */

function hmac(key: Buffer, text: string): Buffer {
  return createHmac('sha256', key).update(text).digest()
}

function encrypt(key: Buffer, iv: Buffer, data: Buffer): Buffer {
  const c = createCipheriv('aes-256-gcm', key, iv)
  return Buffer.concat([c.update(data), c.final(), c.getAuthTag()])
}

function decrypt(key: Buffer, iv: Buffer, body: Buffer): Buffer | null {
  if (body.length < 16) return null
  try {
    const d = createDecipheriv('aes-256-gcm', key, iv)
    d.setAuthTag(body.subarray(body.length - 16))
    return Buffer.concat([d.update(body.subarray(0, body.length - 16)), d.final()])
  } catch {
    return null
  }
}

function ivFor(dir: number, counter: bigint): Buffer {
  const iv = Buffer.alloc(12)
  iv[0] = dir
  iv.writeBigUInt64BE(counter, 4)
  return iv
}

function handMac(label: 'srv' | 'cli', client: Buffer, server: Buffer): string {
  return hmac(auth!, `${label}|${client.toString('hex')}|${server.toString('hex')}`).toString('hex')
}

function sameHex(a: unknown, b: string): boolean {
  if (typeof a !== 'string' || a.length !== b.length || !/^[0-9a-f]+$/.test(a)) return false
  return timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'))
}

/* ── Clave de grupo ── */

const keyFile = () => join(app.getPath('userData'), 'connect.bin')

function applyKey(hex: string | null): void {
  if (hex && HEX64.test(hex)) {
    const key = Buffer.from(hex, 'hex')
    disc = hmac(key, 'dezzy-connect-v1|disc')
    auth = hmac(key, 'dezzy-connect-v1|auth')
    key.fill(0)
  } else {
    disc = auth = null
  }
}

/** Llega al vincular el móvil (o null al desvincular). */
export function setConnectKey(hex: string | null): void {
  for (const p of [...links.values()]) closePeer(p, true)
  applyKey(hex)
  try {
    if (disc && hex && safeStorage.isEncryptionAvailable()) writeFileSync(keyFile(), safeStorage.encryptString(hex))
    else rmSync(keyFile(), { force: true })
  } catch (error) {
    console.warn('[connect] clave', error)
  }
  if (!disc) {
    seen.clear()
    store.write({ ...store.read(), devices: [] })
  } else {
    void start()
  }
  emitState()
}

/* ── Estado ── */

function deviceName(): string {
  return os.hostname().slice(0, 60) || 'Ordenador'
}

function isAvailable(id: string): boolean {
  const s = seen.get(id)
  return !!s && Date.now() - s.lastSeen < AVAILABLE_MS
}

export function connectState(): ConnectState {
  const s = store.read()
  const live = [...links.values()].filter((p) => p.key && !p.closed)
  const peers = live.map((p) => ({ id: p.id, name: p.name, kind: p.kind, incoming: p.incoming, rtt: p.rtt }))
  return {
    ready: disc !== null,
    searching: Date.now() < searchUntil,
    self: { id: s.id, name: deviceName() },
    devices: s.devices.map((d) => ({ ...d, available: isAvailable(d.id), connected: live.some((p) => p.id === d.id) })),
    peers,
    peer: peers[0] ?? null,
    rtt: peers[0]?.rtt ?? null,
    error: lastError,
  }
}

function emitState(): void {
  if (emitTimer) clearTimeout(emitTimer)
  emitTimer = null
  onEvent({ type: 'state', state: connectState() })
}

function emitStateSoon(): void {
  emitTimer ??= setTimeout(emitState, 120)
}

function remember(device: Known): void {
  const s = store.read()
  const old = s.devices.find((d) => d.id === device.id)
  if (old && old.name === device.name && old.kind === device.kind) return
  const devices = [device, ...s.devices.filter((d) => d.id !== device.id)].slice(0, MAX_DEVICES)
  store.write({ ...s, devices })
}

/* ── Avisos en la red ── */

function broadcastTargets(): string[] {
  const out = new Set(['255.255.255.255'])
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family !== 'IPv4' || a.internal) continue
      const ip = a.address.split('.').map(Number)
      const mask = a.netmask.split('.').map(Number)
      out.add(ip.map((b, i) => b | (~mask[i] & 255)).join('.'))
    }
  }
  return [...out]
}

function announce(t: 'here' | 'look', to?: { address: string; port: number }): void {
  if (!udp || !disc || !tcpPort) return
  const body = Buffer.from(JSON.stringify({ v: 1, t, id: store.read().id, name: deviceName(), kind: 'pc', port: tcpPort }))
  const iv = randomBytes(12)
  const packet = Buffer.concat([MAGIC, iv, encrypt(disc, iv, body)])
  for (const ip of to ? [to.address] : broadcastTargets()) {
    udp.send(packet, to?.port ?? PORT, ip, () => undefined)
  }
}

function onDatagram(msg: Buffer, rinfo: dgram.RemoteInfo): void {
  if (!disc || msg.length < 34 || msg.length > 2048 || !msg.subarray(0, 4).equals(MAGIC)) return
  const plain = decrypt(disc, msg.subarray(4, 16), msg.subarray(16))
  if (!plain) return
  let d: Record<string, unknown>
  try {
    d = JSON.parse(plain.toString('utf8')) as Record<string, unknown>
  } catch {
    return
  }
  const id = d['id']
  if (d['v'] !== 1 || typeof id !== 'string' || !ID_RE.test(id) || id === store.read().id) return
  const port = Number(d['port'])
  if (!Number.isInteger(port) || port < 1 || port > 65535) return
  const kind: DeviceKind = d['kind'] === 'phone' ? 'phone' : 'pc'
  const raw = typeof d['name'] === 'string' ? d['name'].trim() : ''
  seen.set(id, { ip: rinfo.address, port, lastSeen: Date.now() })
  remember({ id, name: raw.slice(0, 60) || (kind === 'phone' ? 'Móvil' : 'Ordenador'), kind })
  if (d['t'] === 'look') announce('here', rinfo)
  emitStateSoon()
}

function listen(srv: net.Server, port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const onError = (error: Error) => {
      srv.off('listening', onListening)
      reject(error)
    }
    const onListening = () => {
      srv.off('error', onError)
      resolve((srv.address() as net.AddressInfo).port)
    }
    srv.once('error', onError)
    srv.once('listening', onListening)
    srv.listen(port, '0.0.0.0')
  })
}

async function start(): Promise<void> {
  if (!disc) return
  try {
    if (!server) {
      const srv = net.createServer(onIncoming)
      server = srv
      // Si el puerto está ocupado (otra copia de Dezzy) vale cualquiera: va en el aviso.
      tcpPort = await listen(srv, PORT).catch(() => listen(srv, 0))
    }
    if (!udp) {
      const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true })
      await new Promise<void>((resolve, reject) => {
        sock.once('error', reject)
        sock.bind(PORT, () => {
          sock.off('error', reject)
          resolve()
        })
      })
      sock.setBroadcast(true)
      sock.on('message', onDatagram)
      sock.on('error', (error) => {
        console.warn('[connect] udp', error.message)
        if (udp === sock) udp = null
        sock.close()
      })
      udp = sock
    }
    lastError = null
  } catch (error) {
    lastError = 'No se pudo usar la red local'
    console.warn('[connect]', error)
  }
  announce('here')
  emitStateSoon()
}

export function search(): void {
  if (!disc) return
  void start().then(() => {
    searchUntil = Date.now() + SEARCH_MS
    const tick = () => {
      if (searchTimer) clearTimeout(searchTimer)
      searchTimer = null
      emitState()
      if (Date.now() >= searchUntil) return
      announce('look')
      searchTimer = setTimeout(tick, SEARCH_EVERY_MS)
    }
    tick()
  })
}

/* ── Conexiones ── */

function writeFrame(p: Peer, body: Buffer): void {
  if (p.closed) return
  const head = Buffer.alloc(4)
  head.writeUInt32BE(body.length)
  p.sock.write(Buffer.concat([head, body]))
}

function sendPlain(p: Peer, value: object): void {
  writeFrame(p, Buffer.from(JSON.stringify(value)))
}

function sendSecure(p: Peer, value: object): void {
  if (!p.key) return
  writeFrame(p, encrypt(p.key, ivFor(p.dir, p.sendCtr++), Buffer.from(JSON.stringify(value))))
}

function hello(p: Peer): Record<string, unknown> {
  return { v: 1, t: 'hi', id: store.read().id, name: deviceName(), kind: 'pc', n: p.nonce.toString('hex') }
}

function validHello(d: Record<string, unknown>): boolean {
  return (
    d['v'] === 1 &&
    d['t'] === 'hi' &&
    typeof d['id'] === 'string' &&
    ID_RE.test(d['id']) &&
    d['id'] !== store.read().id &&
    typeof d['n'] === 'string' &&
    NONCE_RE.test(d['n'])
  )
}

function setIdentity(p: Peer, d: Record<string, unknown>): void {
  p.id = d['id'] as string
  p.kind = d['kind'] === 'phone' ? 'phone' : 'pc'
  const raw = typeof d['name'] === 'string' ? d['name'].trim().slice(0, 60) : ''
  p.name = raw || (p.kind === 'phone' ? 'Móvil' : 'Ordenador')
}

function closePeer(p: Peer, bye: boolean): void {
  if (p.closed) return
  if (bye && p.key) sendSecure(p, { t: 'bye' })
  p.closed = true
  for (const t of p.timers) clearTimeout(t)
  p.sock.end()
  setTimeout(() => p.sock.destroy(), 500)
  p.onReady?.(false, 'Se cortó la conexión')
  p.onReady = undefined
  if (links.get(p.id) === p) {
    links.delete(p.id)
    emitState()
  }
}

function drop(p: Peer, message?: string): false {
  const report = p.onReady
  p.onReady = undefined
  closePeer(p, false)
  report?.(false, message)
  return false
}

function ready(p: Peer): boolean {
  const old = links.get(p.id)
  if (old && old !== p) closePeer(old, false)
  else if (!old && links.size >= MAX_LINKS) return drop(p, 'Ya hay 4 dispositivos conectados')
  links.set(p.id, p)
  remember({ id: p.id, name: p.name, kind: p.kind })
  const ping = () => {
    if (p.closed) return
    if (Date.now() - p.lastRx > IDLE_MS) {
      drop(p)
      return
    }
    sendSecure(p, { t: 'ping', a: Date.now() })
    p.timers.push(setTimeout(ping, PING_MS))
  }
  ping()
  const report = p.onReady
  p.onReady = undefined
  report?.(true)
  emitState()
  return true
}

function handshake(p: Peer, body: Buffer): boolean {
  if (!auth) return drop(p)
  let d: Record<string, unknown>
  try {
    d = JSON.parse(body.toString('utf8')) as Record<string, unknown>
  } catch {
    return drop(p)
  }
  if (p.incoming) {
    if (!p.theirNonce) {
      if (!validHello(d)) return drop(p)
      p.theirNonce = Buffer.from(d['n'] as string, 'hex')
      setIdentity(p, d)
      sendPlain(p, { ...hello(p), mac: handMac('srv', p.theirNonce, p.nonce) })
      return true
    }
    if (d['t'] !== 'auth' || !sameHex(d['mac'], handMac('cli', p.theirNonce, p.nonce))) return drop(p)
    p.key = hmac(auth, `sess|${p.theirNonce.toString('hex')}|${p.nonce.toString('hex')}`)
    return ready(p)
  }
  if (!validHello(d) || d['id'] !== p.id) return drop(p, 'Ese dispositivo ya no responde igual; busca otra vez')
  p.theirNonce = Buffer.from(d['n'] as string, 'hex')
  if (!sameHex(d['mac'], handMac('srv', p.nonce, p.theirNonce))) return drop(p, 'Ese dispositivo no es de tu grupo')
  sendPlain(p, { t: 'auth', mac: handMac('cli', p.nonce, p.theirNonce) })
  p.key = hmac(auth, `sess|${p.nonce.toString('hex')}|${p.theirNonce.toString('hex')}`)
  setIdentity(p, d)
  return ready(p)
}

function onSecure(p: Peer, msg: Record<string, unknown>): void {
  const t = msg['t']
  if (t === 'ping' && typeof msg['a'] === 'number') {
    sendSecure(p, { t: 'pong', a: msg['a'], b: Date.now() })
    return
  }
  if (t === 'pong' && typeof msg['a'] === 'number' && typeof msg['b'] === 'number') {
    const now = Date.now()
    const rtt = now - msg['a']
    if (rtt < 0 || rtt > 10_000) return
    p.samples = [...p.samples, { rtt, offset: msg['b'] - (msg['a'] + rtt / 2) }].slice(-8)
    // La medida con menos ida y vuelta es la más fiable.
    const best = p.samples.reduce((a, b) => (b.rtt < a.rtt ? b : a))
    p.offset = best.offset
    const changed = p.rtt === null || Math.abs(p.rtt - rtt) > 5
    p.rtt = rtt
    if (changed) emitStateSoon()
    return
  }
  if (t === 'bye') {
    closePeer(p, false)
    return
  }
  if (links.get(p.id) !== p || typeof t !== 'string' || !FORWARDED.has(t)) return
  const pb = msg['pb'] as Record<string, unknown> | undefined
  if (pb && typeof pb['at'] === 'number') pb['at'] = pb['at'] - p.offset
  onEvent({ type: 'message', message: msg as unknown as ConnectMessage, from: p.id, name: p.name })
}

function onFrame(p: Peer, body: Buffer): boolean {
  if (!p.key) return handshake(p, body)
  const plain = decrypt(p.key, ivFor(1 - p.dir, p.recvCtr), body)
  if (!plain) return drop(p)
  p.recvCtr++
  try {
    onSecure(p, JSON.parse(plain.toString('utf8')) as Record<string, unknown>)
  } catch {
    return drop(p)
  }
  return !p.closed
}

function attach(sock: net.Socket, incoming: boolean, id: string): Peer {
  const p: Peer = {
    sock,
    incoming,
    dir: incoming ? 1 : 0,
    id,
    name: '',
    kind: 'pc',
    nonce: randomBytes(16),
    theirNonce: null,
    key: null,
    sendCtr: 0n,
    recvCtr: 0n,
    buf: Buffer.alloc(0),
    offset: 0,
    rtt: null,
    samples: [],
    lastRx: Date.now(),
    timers: [],
    closed: false,
  }
  sock.setNoDelay(true)
  p.timers.push(
    setTimeout(() => {
      if (!p.key) drop(p, 'No responde')
    }, HANDSHAKE_MS),
  )
  sock.on('data', (chunk: Buffer) => {
    p.buf = p.buf.length ? Buffer.concat([p.buf, chunk]) : chunk
    while (!p.closed && p.buf.length >= 4) {
      const len = p.buf.readUInt32BE(0)
      if (len > MAX_FRAME || (!p.key && len > 4096)) {
        drop(p)
        return
      }
      if (p.buf.length < 4 + len) return
      const body = Buffer.from(p.buf.subarray(4, 4 + len))
      p.buf = p.buf.subarray(4 + len)
      p.lastRx = Date.now()
      if (!onFrame(p, body)) return
    }
  })
  sock.on('error', () => drop(p, 'No se pudo conectar'))
  sock.on('close', () => drop(p, 'Se cortó la conexión'))
  return p
}

function onIncoming(sock: net.Socket): void {
  if (!disc || pending >= 4) {
    sock.destroy()
    return
  }
  pending++
  attach(sock, true, '')
  sock.once('close', () => pending--)
}

type OpenResult = { ok: true } | { ok: false; message: string }

/**
 * Abre conexión con un dispositivo del grupo. Reintenta sola hasta OPEN_TRIES veces: lo normal es
 * que el primer intento falle porque la dirección que teníamos del otro ya no vale (cambió de
 * puerto, el Wi-Fi del móvil se durmió o aún no había contestado a la búsqueda). Antes de cada
 * reintento se le pregunta «¿dónde estás?» y se espera un momento a su respuesta.
 */
export async function open(id: string): Promise<OpenResult> {
  let last: OpenResult = { ok: false, message: 'No se pudo conectar' }
  for (let attempt = 0; attempt < OPEN_TRIES; attempt++) {
    if (attempt > 0) await refresh(id)
    const { result, retry } = await openOnce(id)
    if (result.ok) return result
    last = result
    if (!retry) break
  }
  return last
}

/** Pide al dispositivo que se anuncie y espera (poco) a que conteste con su dirección. */
async function refresh(id: string): Promise<void> {
  if (!udp) await start()
  const before = seen.get(id)
  announce('look')
  // También directo a la última dirección conocida, por si la difusión se pierde.
  if (before) announce('look', { address: before.ip, port: PORT })
  const since = before?.lastSeen ?? 0
  const until = Date.now() + REFRESH_WAIT_MS
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, 150))
    if ((seen.get(id)?.lastSeen ?? 0) > since) return
  }
}

/** Un intento; `retry` dice si merece la pena volver a probar. */
function openOnce(id: string): Promise<{ result: OpenResult; retry: boolean }> {
  const fail = (message: string, retry: boolean) => Promise.resolve({ result: { ok: false as const, message }, retry })
  if (!disc) return fail('Vincula el móvil para usar Dispositivos', false)
  const linked = links.get(id)
  if (linked?.key && !linked.closed) return Promise.resolve({ result: { ok: true }, retry: false })
  if (links.size >= MAX_LINKS) return fail('Ya suena en 4 dispositivos, el máximo', false)
  const where = seen.get(id)
  if (!where || !isAvailable(id)) return fail('No disponible ahora', true)
  return new Promise((resolve) => {
    const sock = net.connect({ host: where.ip, port: where.port })
    const p = attach(sock, false, id)
    p.onReady = (ok, message) => {
      if (ok) resolve({ result: { ok: true }, retry: false })
      else {
        const text = message ?? 'No se pudo conectar'
        resolve({ result: { ok: false, message: text }, retry: !/^Ya hay|no es de tu grupo/.test(text) })
      }
    }
    sock.once('connect', () => sendPlain(p, hello(p)))
  })
}

export function send(message: ConnectMessage, to?: string, except?: string): void {
  for (const p of [...links.values()]) {
    if (!p.key || p.closed || (to && p.id !== to) || p.id === except) continue
    sendSecure(p, message)
  }
}

export function close(id?: string): void {
  for (const p of [...links.values()]) if (!id || p.id === id) closePeer(p, true)
}

export function forget(id: string): void {
  const linked = links.get(id)
  if (linked) closePeer(linked, true)
  seen.delete(id)
  const s = store.read()
  store.write({ ...s, devices: s.devices.filter((d) => d.id !== id) })
  emitState()
}

export function initConnect(listener: (event: ConnectEvent) => void): void {
  onEvent = listener
  // Guarda el identificador la primera vez para que no cambie en cada arranque.
  store.write(store.read())
  try {
    if (existsSync(keyFile()) && safeStorage.isEncryptionAvailable()) {
      applyKey(safeStorage.decryptString(readFileSync(keyFile())))
    }
  } catch {
    applyKey(null)
  }
  void start()
  announceTimer = setInterval(() => announce('here'), ANNOUNCE_MS)
  // Los que dejan de anunciarse pasan a «No disponible ahora».
  refreshTimer = setInterval(() => {
    if (store.read().devices.length) emitStateSoon()
  }, 10_000)
}

export function closeConnect(): void {
  for (const p of [...links.values()]) closePeer(p, true)
  for (const t of [announceTimer, refreshTimer, searchTimer]) if (t) clearTimeout(t)
  udp?.close()
  udp = null
  server?.close()
  server = null
}
