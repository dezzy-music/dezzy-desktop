/**
 * Vinculación con Dezzy en el móvil.
 *
 * El escritorio nunca inicia sesión en ningún servicio: el móvil le pasa las sesiones que ya
 * tiene, cifradas de extremo a extremo, a través de relés Nostr públicos (sin servidores de
 * Dezzy). Protocolo «dezzy-link-v1»; la otra mitad vive en la app de Android
 * (`com.dezzy.music.p2p.DesktopLink`) y las dos deben cambiar a la vez.
 *
 * 1. El escritorio muestra un código de 8 caracteres en base32 de Crockford y un QR con
 *    `dezzy://link?c=CODIGO`. Del código salen, con PBKDF2-HMAC-SHA512 (sal «dezzy-link-v1»,
 *    100 000 iteraciones, 64 bytes): `lookup` = hex de los bytes 0..15 y `auth` = bytes 32..63.
 * 2. Cada lado usa una clave Nostr efímera al azar que no sale del código: quien grabe el
 *    tráfico no puede descifrar nada, ni siquiera si más tarde adivina el código.
 * 3. Todos los eventos son de tipo 21337 (efímero: los relés no lo guardan):
 *    - hola (móvil): etiqueta ["t", lookup], contenido vacío.
 *    - oferta (escritorio → móvil): ["p", pkMóvil] y NIP-44 de
 *      {v:1, type:"offer", mac: HMAC-SHA256(auth, "offer|" + pkEscritorio + "|" + pkMóvil)}.
 *    - sesiones (móvil → escritorio): ["p", pkEscritorio] y NIP-44 de {v:1, type:"sessions",
 *      mac: HMAC-SHA256(auth, "sessions|" + pkMóvil + "|" + pkEscritorio), device, youtube?, spotify?, social?,
 *      connect?: {key}} (clave de grupo de Dezzy Connect, 32 bytes en hex; ver connect.ts).
 *    - acuse (escritorio → móvil): ["p", pkMóvil] y NIP-44 de {v:1, type:"ack", ok, message?}.
 *    Las mac (en hex) prueban que el otro lado conoce el código; sin él nadie puede colarse.
 * 4. El código caduca a los 10 minutos (se genera otro solo) o al primer envío correcto.
 */
import { createHmac, pbkdf2, randomInt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import QRCode from 'qrcode'
import { finalizeEvent, generateSecretKey, getPublicKey, type Event } from 'nostr-tools/pure'
import { SimplePool, useWebSocketImplementation, type SubCloser } from 'nostr-tools/pool'
import * as nip44 from 'nostr-tools/nip44'
import type { LinkState } from '@shared/accounts'

useWebSocketImplementation(globalThis.WebSocket)

const KIND = 21337
const SALT = 'dezzy-link-v1'
const ITERATIONS = 100_000
const TTL_MS = 10 * 60 * 1000
const PUBLISH_TIMEOUT_MS = 8000
const MAX_CONTENT = 96 * 1024
const MAX_PEERS = 8
/** Los mismos relés que usa la app de Android (RelayPool.DEFAULT_RELAYS). */
export const RELAYS = [
  'wss://relay.damus.io',
  'wss://nos.lol',
  'wss://relay.primal.net',
  'wss://nostr.mom',
  'wss://offchain.pub',
  'wss://relay.nostr.band',
]
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

/** Lo que llega del móvil, ya validado. */
export interface LinkedSessions {
  device: string | null
  youtube: { cookie: string; name: string | null; handle: string | null } | null
  spotify: { spDc: string } | null
  /** Clave privada (hex) de la identidad social P2P del móvil. */
  social: { sk: string } | null
  /** Clave de grupo de Dezzy Connect (hex). */
  connect: { key: string } | null
}

interface Active {
  code: string
  qr: string
  expiresAt: number
  sk: Uint8Array
  pk: string
  auth: Buffer
  pool: SimplePool
  subs: SubCloser[]
  /** Móviles a los que se ha enviado oferta. */
  peers: Set<string>
  seen: Set<string>
  timer: NodeJS.Timeout
  busy: boolean
}

let active: Active | null = null
let starting: Promise<LinkState> | null = null
/** La pantalla de vincular está abierta: al caducar el código se genera otro. */
let wanted = false
let state: LinkState = { status: 'idle' }
let onState: (state: LinkState) => void = () => undefined
let onSessions: (sessions: LinkedSessions) => Promise<void> = async () => undefined

export function initLink(handlers: {
  onState(state: LinkState): void
  onSessions(sessions: LinkedSessions): Promise<void>
}): void {
  onState = handlers.onState
  onSessions = handlers.onSessions
}

export function linkState(): LinkState {
  return state
}

function setState(next: LinkState): void {
  state = next
  onState(next)
}

/** Mayúsculas, sin guiones ni espacios y con las letras que se confunden ya corregidas. */
export function normalizeCode(input: string): string {
  return input
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1')
}

function newCode(): string {
  let code = ''
  for (let i = 0; i < 8; i++) code += ALPHABET[randomInt(ALPHABET.length)]
  return code
}

function mac(auth: Buffer, label: string, a: string, b: string): string {
  return createHmac('sha256', auth).update(`${label}|${a}|${b}`).digest('hex')
}

function sameHex(a: unknown, b: string): boolean {
  if (typeof a !== 'string' || a.length !== b.length || !/^[0-9a-f]+$/.test(a)) return false
  return timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'))
}

async function publish(a: Active, peer: string, payload: object): Promise<void> {
  const content = nip44.encrypt(JSON.stringify(payload), nip44.getConversationKey(a.sk, peer))
  const event = finalizeEvent(
    { kind: KIND, created_at: Math.floor(Date.now() / 1000), tags: [['p', peer]], content },
    a.sk,
  )
  const sent = Promise.any(a.pool.publish(RELAYS, event))
  const timeout = new Promise<never>((_, reject) =>
    setTimeout(() => reject(new Error('timeout')), PUBLISH_TIMEOUT_MS),
  )
  await Promise.race([sent, timeout])
}

function stop(): void {
  const a = active
  if (!a) return
  active = null
  clearTimeout(a.timer)
  for (const sub of a.subs) sub.close()
  a.pool.close(RELAYS)
  a.sk.fill(0)
  a.auth.fill(0)
}

function onHello(a: Active, event: Event): void {
  if (active !== a || a.peers.has(event.pubkey) || a.peers.size >= MAX_PEERS) return
  a.peers.add(event.pubkey)
  if (state.status === 'waiting') setState({ status: 'receiving', code: a.code, qr: a.qr, expiresAt: a.expiresAt })
  void publish(a, event.pubkey, { v: 1, type: 'offer', mac: mac(a.auth, 'offer', a.pk, event.pubkey) }).catch(
    () => undefined,
  )
}

function text(value: unknown, max: number): string | null {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null
}

/** Comprueba lo que manda el móvil. Las sesiones con formato raro se descartan. */
function parseSessions(data: Record<string, unknown>): LinkedSessions {
  const yt = data['youtube'] as Record<string, unknown> | null | undefined
  const sp = data['spotify'] as Record<string, unknown> | null | undefined
  const cookie = typeof yt?.['cookie'] === 'string' ? yt['cookie'] : ''
  const spDc = typeof sp?.['spDc'] === 'string' ? sp['spDc'] : ''
  const youtubeOk =
    cookie.length > 0 &&
    cookie.length <= 32 * 1024 &&
    !/[\r\n]/.test(cookie) &&
    /(^|;\s*)(SAPISID|__Secure-3PAPISID)=/.test(cookie)
  const spotifyOk = /^[A-Za-z0-9_\-.%]{20,2048}$/.test(spDc)
  const so = data['social'] as Record<string, unknown> | null | undefined
  const sk = typeof so?.['sk'] === 'string' ? so['sk'].toLowerCase() : ''
  const co = data['connect'] as Record<string, unknown> | null | undefined
  const connectKey = typeof co?.['key'] === 'string' ? co['key'].toLowerCase() : ''
  return {
    device: text(data['device'], 80),
    youtube: youtubeOk ? { cookie, name: text(yt?.['name'], 120), handle: text(yt?.['handle'], 120) } : null,
    spotify: spotifyOk ? { spDc } : null,
    social: /^[0-9a-f]{64}$/.test(sk) ? { sk } : null,
    connect: /^[0-9a-f]{64}$/.test(connectKey) ? { key: connectKey } : null,
  }
}

async function onDirect(a: Active, event: Event): Promise<void> {
  if (active !== a || a.busy || !a.peers.has(event.pubkey) || a.seen.has(event.id)) return
  if (event.content.length > MAX_CONTENT) return
  a.seen.add(event.id)
  let data: Record<string, unknown>
  try {
    data = JSON.parse(nip44.decrypt(event.content, nip44.getConversationKey(a.sk, event.pubkey))) as Record<
      string,
      unknown
    >
  } catch {
    return
  }
  if (data['v'] !== 1 || data['type'] !== 'sessions') return
  if (!sameHex(data['mac'], mac(a.auth, 'sessions', event.pubkey, a.pk))) return

  a.busy = true
  const sessions = parseSessions(data)
  try {
    if (!sessions.youtube && !sessions.spotify && !sessions.social) {
      throw new Error('Tu móvil no tiene ninguna cuenta con la sesión iniciada')
    }
    await onSessions(sessions)
    await publish(a, event.pubkey, { v: 1, type: 'ack', ok: true }).catch(() => undefined)
    wanted = false
    stop()
    setState({ status: 'done', device: sessions.device })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    await publish(a, event.pubkey, { v: 1, type: 'ack', ok: false, message }).catch(() => undefined)
    a.busy = false
    a.peers.delete(event.pubkey)
    // El mismo código sigue sirviendo para reintentar desde el móvil.
    if (active === a) setState({ status: 'waiting', code: a.code, qr: a.qr, expiresAt: a.expiresAt, error: message })
    else setState({ status: 'error', message })
  }
}

async function create(): Promise<LinkState> {
  const code = newCode()
  const seed = await promisify(pbkdf2)(code, SALT, ITERATIONS, 64, 'sha512')
  const lookup = seed.subarray(0, 16).toString('hex')
  const auth = Buffer.from(seed.subarray(32, 64))
  seed.fill(0)
  const svg = await QRCode.toString(`dezzy://link?c=${code}`, {
    type: 'svg',
    margin: 1,
    errorCorrectionLevel: 'M',
    color: { dark: '#000000', light: '#ffffff' },
  })
  const sk = generateSecretKey()
  const pool = new SimplePool({ enableReconnect: true })
  const expiresAt = Date.now() + TTL_MS
  const a: Active = {
    code: `${code.slice(0, 4)}-${code.slice(4)}`,
    qr: `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`,
    expiresAt,
    sk,
    pk: getPublicKey(sk),
    auth,
    pool,
    subs: [],
    peers: new Set(),
    seen: new Set(),
    busy: false,
    timer: setTimeout(() => {
      if (active !== a) return
      stop()
      if (wanted) void start()
      else setState({ status: 'idle' })
    }, TTL_MS),
  }
  active = a
  const since = Math.floor(Date.now() / 1000) - 30
  a.subs.push(
    pool.subscribe(RELAYS, { kinds: [KIND], '#t': [lookup], since }, { onevent: (e) => onHello(a, e) }),
    pool.subscribe(RELAYS, { kinds: [KIND], '#p': [a.pk], since }, { onevent: (e) => void onDirect(a, e) }),
  )
  const next: LinkState = { status: 'waiting', code: a.code, qr: a.qr, expiresAt }
  setState(next)
  return next
}

export function start(): Promise<LinkState> {
  wanted = true
  if (active && Date.now() < active.expiresAt) return Promise.resolve(state)
  stop()
  starting ??= create()
    .catch((error: unknown) => {
      const next: LinkState = {
        status: 'error',
        message: `No se pudo preparar la vinculación: ${error instanceof Error ? error.message : String(error)}`,
      }
      setState(next)
      return next
    })
    .finally(() => (starting = null))
  return starting
}

export function cancel(): LinkState {
  wanted = false
  stop()
  setState({ status: 'idle' })
  return state
}
