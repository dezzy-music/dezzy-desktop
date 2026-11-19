/**
 * Red social P2P de Dezzy, la misma que en Android (`p2p/P2PSocial.kt`, `P2PMessaging.kt`):
 * publicaciones con la etiqueta `#dezzy`, me gusta (NIP-25), seguir (lista de contactos),
 * «Escuchando ahora» (NIP-38) y chats privados cifrados (NIP-17). Sin servidor propio.
 *
 * Leer funciona siempre. Publicar, seguir y chatear necesitan la identidad social que pasa el
 * móvil al vincular: se guarda cifrada con el llavero del sistema y nunca sale del proceso
 * principal. Los mensajes privados sólo viven en memoria; al abrir se vuelven a pedir a los relés.
 */
import { app, safeStorage } from 'electron'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { finalizeEvent, getPublicKey, verifyEvent, getEventHash, type Event, type EventTemplate } from 'nostr-tools/pure'
import { SimplePool, type SubCloser } from 'nostr-tools/pool'
import * as nip44 from 'nostr-tools/nip44'
import { hexToBytes } from 'nostr-tools/utils'
import { generateSecretKey } from 'nostr-tools/pure'
import type { Track } from '@shared/music'
import type {
  ProfileStats,
  ChatMessage,
  Conversation,
  FeedMode,
  FeedResult,
  Listening,
  SocialComment,
  SocialPost,
  SocialState,
  SocialUser,
} from '@shared/sections'
import { jsonFile } from './jsonFile'
import { RELAYS } from './link'
import { songFromTag } from './p2pmap'

const BLOSSOM_SERVERS = ['https://blossom.primal.net', 'https://nostr.download']
const K = { BLOSSOM_AUTH: 24242, METADATA: 0, NOTE: 1, CONTACTS: 3, DELETION: 5, REACTION: 7, SEAL: 13, CHAT: 14, WRAP: 1059, DM_RELAYS: 10050, STATUS: 30315 }
const APP_TAG = 'dezzy'
const SONG_TAG = 'dezzy_song'
const HEX64 = /^[0-9a-f]{64}$/
const TWO_DAYS = 2 * 24 * 60 * 60

let pool: SimplePool | null = null
let secret: Uint8Array | null = null
let me: string | null = null
let following = new Set<string>()
let lastContacts: Event | null = null
let inbox: SubCloser | null = null
let listener: ((state: SocialState) => void) | null = null
const profiles = new Map<string, SocialUser & { at: number }>()
const myReactions = new Map<string, string>()
const messages = new Map<string, ChatMessage>()
const readAt = jsonFile<Record<string, number>>('social-read.json', () => ({}))

const keyFile = (): string => join(app.getPath('userData'), 'social.bin')

function getPool(): SimplePool {
  pool ??= new SimplePool()
  return pool
}

const now = (): number => Math.floor(Date.now() / 1000)

// ── Identidad ──────────────────────────────────────────────────────────────────

function loadKey(): void {
  try {
    if (existsSync(keyFile()) && safeStorage.isEncryptionAvailable()) {
      const hex = safeStorage.decryptString(readFileSync(keyFile()))
      if (HEX64.test(hex)) {
        secret = hexToBytes(hex)
        me = getPublicKey(secret)
      }
    }
  } catch {
    secret = null
    me = null
  }
}

/** Guarda (o borra con null) la identidad que manda el móvil. */
export function setSocialKey(hex: string | null): void {
  stopInbox()
  messages.clear()
  following = new Set()
  lastContacts = null
  myReactions.clear()
  if (hex && HEX64.test(hex) && safeStorage.isEncryptionAvailable()) {
    writeFileSync(keyFile(), safeStorage.encryptString(hex))
    secret = hexToBytes(hex)
    me = getPublicKey(secret)
    void startSocial()
  } else {
    rmSync(keyFile(), { force: true })
    secret = null
    me = null
  }
  emit()
}

function sign(template: Omit<EventTemplate, 'created_at'> & { created_at?: number }): Event {
  if (!secret) throw new Error('Vincula la red social desde tu móvil para hacer esto')
  return finalizeEvent({ created_at: now(), ...template }, secret)
}

async function publish(event: Event, relays: string[] = RELAYS): Promise<boolean> {
  const results = await Promise.allSettled(getPool().publish(relays, event, { maxWait: 6000 }))
  return results.some((r) => r.status === 'fulfilled')
}

// ── Estado para la interfaz ────────────────────────────────────────────────────

function conversations(): Conversation[] {
  const read = readAt.read()
  const byPeer = new Map<string, ChatMessage[]>()
  for (const m of messages.values()) byPeer.set(m.peer, [...(byPeer.get(m.peer) ?? []), m])
  return [...byPeer.entries()]
    .map(([peer, list]) => {
      list.sort((a, b) => a.createdAt - b.createdAt)
      const seen = read[peer] ?? 0
      return { peer, last: list[list.length - 1], unread: list.filter((m) => !m.fromMe && m.createdAt > seen).length }
    })
    .sort((a, b) => b.last.createdAt - a.last.createdAt)
}

export function socialState(): SocialState {
  return {
    linked: secret !== null,
    me,
    following: [...following],
    profiles: Object.fromEntries([...profiles.entries()].map(([pk, { at: _at, ...user }]) => [pk, user])),
    conversations: conversations(),
  }
}

let emitTimer: NodeJS.Timeout | null = null
function emit(): void {
  if (emitTimer) return
  emitTimer = setTimeout(() => {
    emitTimer = null
    listener?.(socialState())
  }, 150)
}

// ── Perfiles ───────────────────────────────────────────────────────────────────

function parseProfile(e: Event): SocialUser {
  try {
    const o = JSON.parse(e.content) as Record<string, unknown>
    const str = (k: string): string | null => (typeof o[k] === 'string' && (o[k] as string).trim() ? (o[k] as string).trim() : null)
    const picture = str('picture')
    const banner = str('banner')
    const preset = str('dezzy_banner')
    const video = str('dezzy_banner_video')
    return {
      pubkey: e.pubkey,
      name: (str('display_name') ?? str('name'))?.slice(0, 80) ?? null,
      picture: picture?.startsWith('https://') ? picture : null,
      about: str('about')?.slice(0, 500) ?? null,
      banner: banner?.startsWith('https://') ? banner : preset && /^[a-z0-9_-]{1,24}$/.test(preset) ? `preset:${preset}` : null,
      bannerVideo: video?.startsWith('https://') ? video : null,
    }
  } catch {
    return { pubkey: e.pubkey, name: null, picture: null, about: null, banner: null, bannerVideo: null }
  }
}

export async function loadProfiles(pubkeys: string[], force = false): Promise<void> {
  const missing = [...new Set(pubkeys)].filter((pk) => {
    const p = profiles.get(pk)
    return HEX64.test(pk) && (force || !p || Date.now() - p.at > 30 * 60 * 1000)
  })
  for (let i = 0; i < missing.length; i += 200) {
    const chunk = missing.slice(i, i + 200)
    const events = await getPool().querySync(RELAYS, { kinds: [K.METADATA], authors: chunk }, { maxWait: 4000 })
    const latest = new Map<string, Event>()
    for (const e of events) if ((latest.get(e.pubkey)?.created_at ?? 0) < e.created_at) latest.set(e.pubkey, e)
    for (const pk of chunk) {
      const e = latest.get(pk)
      profiles.set(pk, { ...(e ? parseProfile(e) : { pubkey: pk, name: null, picture: null, about: null, banner: null, bannerVideo: null }), at: Date.now() })
    }
  }
  if (missing.length) emit()
}

/** Seguidores (autores distintos que lo tienen en su lista) y a cuántos sigue. */
export async function profileStats(pubkey: string): Promise<ProfileStats> {
  if (!HEX64.test(pubkey)) return { following: 0, followers: 0 }
  void loadProfiles([pubkey], true).catch(() => undefined)
  const pool = getPool()
  const [own, others] = await Promise.all([
    pool.querySync(RELAYS, { kinds: [K.CONTACTS], authors: [pubkey], limit: 1 }, { maxWait: 4000 }),
    pool.querySync(RELAYS, { kinds: [K.CONTACTS], '#p': [pubkey], limit: 500 }, { maxWait: 5000 }),
  ])
  const latest = own.sort((a, b) => b.created_at - a.created_at)[0]
  return {
    following: latest ? new Set(latest.tags.filter((t) => t[0] === 'p' && HEX64.test(t[1] ?? '')).map((t) => t[1])).size : 0,
    followers: new Set(others.filter((e) => e.pubkey !== pubkey).map((e) => e.pubkey)).size,
  }
}

/** Sube una foto o un video a un servidor Blossom gratuito, autorizado con mi firma. */
export async function uploadMedia(bytes: Uint8Array, mime: string): Promise<string | null> {
  const hash = createHash('sha256').update(bytes).digest('hex')
  const auth = sign({
    kind: K.BLOSSOM_AUTH,
    tags: [['t', 'upload'], ['x', hash], ['expiration', String(now() + 600)]],
    content: 'Portada de Dezzy',
  })
  const header = `Nostr ${Buffer.from(JSON.stringify(auth)).toString('base64')}`
  for (const server of BLOSSOM_SERVERS) {
    try {
      const res = await fetch(`${server}/upload`, {
        method: 'PUT',
        body: bytes,
        headers: { Authorization: header, 'Content-Type': mime, 'X-SHA-256': hash },
        signal: AbortSignal.timeout(60_000),
      })
      if (!res.ok) continue
      const url = ((await res.json()) as { url?: unknown }).url
      if (typeof url === 'string' && url.startsWith('https://')) return url
    } catch {
      // Probar el siguiente servidor.
    }
  }
  return null
}

/**
 * Cambia la portada sin tocar el resto del perfil (que se edita en el móvil).
 * [banner]: URL `https://`, `preset:<id>` o null; [video]: URL del bucle o null.
 */
export async function setBanner(banner: string | null, video: string | null): Promise<SocialState> {
  if (!me) throw new Error('Vincula la red social desde tu móvil para hacer esto')
  const events = await getPool().querySync(RELAYS, { kinds: [K.METADATA], authors: [me] }, { maxWait: 5000 })
  const latest = events.sort((a, b) => b.created_at - a.created_at)[0]
  // Sin el perfil publicado no se reescribe: se borrarían el nombre y la foto.
  if (!latest) throw new Error('No encuentro tu perfil en la red. Ábrelo una vez en el móvil y vuelve a intentarlo.')
  let o: Record<string, unknown>
  try {
    o = JSON.parse(latest.content) as Record<string, unknown>
  } catch {
    throw new Error('Tu perfil publicado no se puede leer')
  }
  delete o.banner
  delete o.dezzy_banner
  delete o.dezzy_banner_video
  if (banner?.startsWith('https://')) o.banner = banner
  else if (banner?.startsWith('preset:')) o.dezzy_banner = banner.slice(7)
  if (video?.startsWith('https://')) o.dezzy_banner_video = video
  const tags = latest.tags.some((t) => t[0] === 't' && t[1] === APP_TAG) ? latest.tags : [...latest.tags, ['t', APP_TAG]]
  const event = sign({ kind: K.METADATA, tags, content: JSON.stringify(o) })
  if (!(await publish(event))) throw new Error('No se pudo publicar en ningún relé')
  profiles.set(me, { ...parseProfile(event), at: Date.now() })
  emit()
  return socialState()
}

// ── Seguir ─────────────────────────────────────────────────────────────────────

async function refreshFollowing(): Promise<void> {
  if (!me) return
  const events = await getPool().querySync(RELAYS, { kinds: [K.CONTACTS], authors: [me], limit: 1 }, { maxWait: 4000 })
  const latest = events.sort((a, b) => b.created_at - a.created_at)[0]
  if (latest) {
    lastContacts = latest
    following = new Set(latest.tags.filter((t) => t[0] === 'p' && HEX64.test(t[1] ?? '')).map((t) => t[1]))
    emit()
  }
}

export async function setFollowing(pubkey: string, follow: boolean): Promise<SocialState> {
  if (!HEX64.test(pubkey) || pubkey === me) return socialState()
  // No pisar la lista publicada desde el móvil.
  if (!lastContacts) await refreshFollowing().catch(() => undefined)
  const next = new Set(following)
  if (follow) next.add(pubkey)
  else next.delete(pubkey)
  const otherTags = lastContacts?.tags.filter((t) => t[0] !== 'p') ?? []
  const event = sign({ kind: K.CONTACTS, tags: [...otherTags, ...[...next].map((pk) => ['p', pk])], content: lastContacts?.content ?? '' })
  if (await publish(event)) {
    lastContacts = event
    following = next
    emit()
  }
  return socialState()
}

// ── Publicaciones ──────────────────────────────────────────────────────────────

function songTag(track: Track | null | undefined): string[] | null {
  if (!track?.videoId) return null
  return [SONG_TAG, track.videoId, track.title.slice(0, 300), (track.artists ?? '').slice(0, 300), track.thumbnail ?? '', String(track.duration ?? 0)]
}

function toPost(e: Event): SocialPost {
  const image = e.tags.find((t) => t[0] === 'image')?.[1]
  return {
    id: e.id,
    author: e.pubkey,
    createdAt: e.created_at,
    text: e.content.slice(0, 5000),
    track: songFromTag(e.tags.find((t) => t[0] === SONG_TAG)),
    image: image?.startsWith('https://') ? image : null,
    likes: 0,
    comments: 0,
    likedByMe: false,
  }
}

const isReply = (e: Event): boolean => e.tags.some((t) => t[0] === 'e')

async function withStats(posts: SocialPost[]): Promise<SocialPost[]> {
  if (!posts.length) return posts
  const ids = posts.map((p) => p.id)
  const idSet = new Set(ids)
  const events = await getPool().querySync(RELAYS, { kinds: [K.REACTION, K.NOTE], '#e': ids, limit: 1000 }, { maxWait: 5000 })
  const comments = new Map<string, number>()
  // Cuenta sólo la última reacción de cada persona en cada publicación.
  const latest = new Map<string, { at: number; liked: boolean; id: string }>()
  for (const e of events) {
    const target = e.tags.filter((t) => t[0] === 'e' && idSet.has(t[1])).map((t) => t[1]).pop()
    if (!target) continue
    if (e.kind === K.NOTE) {
      comments.set(target, (comments.get(target) ?? 0) + 1)
      continue
    }
    const key = `${target}|${e.pubkey}`
    const cur = latest.get(key)
    if (!cur || e.created_at > cur.at || (e.created_at === cur.at && e.id > cur.id)) {
      latest.set(key, { at: e.created_at, liked: e.content !== '-', id: e.id })
    }
  }
  const likes = new Map<string, number>()
  const mine = new Set<string>()
  for (const [key, value] of latest) {
    if (!value.liked) continue
    const [postId, author] = key.split('|')
    likes.set(postId, (likes.get(postId) ?? 0) + 1)
    if (author === me) {
      mine.add(postId)
      myReactions.set(postId, value.id)
    }
  }
  return posts.map((p) => ({ ...p, likes: likes.get(p.id) ?? 0, comments: comments.get(p.id) ?? 0, likedByMe: mine.has(p.id) }))
}

export async function feed(mode: FeedMode, until?: number, author?: string): Promise<FeedResult> {
  try {
    let authors: string[] | undefined
    if (author) {
      if (!HEX64.test(author)) return { ok: true, posts: [] }
      authors = [author]
    } else if (mode === 'following') {
      if (me && !lastContacts) await refreshFollowing().catch(() => undefined)
      authors = [...following, ...(me ? [me] : [])]
      if (!authors.length) return { ok: true, posts: [] }
    }
    const filter = {
      kinds: [K.NOTE],
      '#t': [APP_TAG],
      limit: 30,
      ...(authors ? { authors: authors.slice(0, 500) } : {}),
      ...(until ? { until } : {}),
    }
    const events = await getPool().querySync(RELAYS, filter, { maxWait: 5000 })
    const seen = new Set<string>()
    const posts = events
      .filter((e) => !isReply(e) && !seen.has(e.id) && seen.add(e.id))
      .sort((a, b) => b.created_at - a.created_at)
      .slice(0, 30)
      .map(toPost)
    await loadProfiles(posts.map((p) => p.author)).catch(() => undefined)
    return { ok: true, posts: await withStats(posts) }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : 'No se pudo cargar la comunidad' }
  }
}

export async function createPost(text: string, track: Track | null): Promise<boolean> {
  const clean = text.trim().slice(0, 2000)
  const song = songTag(track)
  if (!clean && !song) return false
  const tags: string[][] = [['t', APP_TAG]]
  if (song) tags.push(song, ['r', `https://music.youtube.com/watch?v=${track!.videoId}`])
  return publish(sign({ kind: K.NOTE, tags, content: clean }))
}

/** Me gusta / quitar me gusta. Devuelve si queda con me gusta. */
export async function toggleLike(postId: string, author: string, liked: boolean): Promise<boolean> {
  if (!HEX64.test(postId) || !HEX64.test(author)) return liked
  const old = myReactions.get(postId)
  if (old) {
    myReactions.delete(postId)
    void publish(sign({ kind: K.DELETION, tags: [['e', old], ['k', '7']], content: '' }))
  }
  if (liked) return false
  const reaction = sign({ kind: K.REACTION, tags: [['e', postId], ['p', author], ['k', '1']], content: '+' })
  if (await publish(reaction)) {
    myReactions.set(postId, reaction.id)
    return true
  }
  return false
}

export async function comments(postId: string): Promise<SocialComment[]> {
  if (!HEX64.test(postId)) return []
  const events = await getPool().querySync(RELAYS, { kinds: [K.NOTE], '#e': [postId], limit: 300 }, { maxWait: 5000 })
  const list = events
    .map((e) => ({ id: e.id, author: e.pubkey, createdAt: e.created_at, text: e.content.slice(0, 2000) }))
    .sort((a, b) => a.createdAt - b.createdAt)
  await loadProfiles(list.map((c) => c.author)).catch(() => undefined)
  return list
}

export async function addComment(postId: string, author: string, text: string): Promise<SocialComment | null> {
  const clean = text.trim().slice(0, 2000)
  if (!clean || !HEX64.test(postId) || !HEX64.test(author)) return null
  const event = sign({ kind: K.NOTE, tags: [['e', postId, '', 'root'], ['p', author], ['t', APP_TAG]], content: clean })
  return (await publish(event)) ? { id: event.id, author: event.pubkey, createdAt: event.created_at, text: clean } : null
}

// ── Escuchando ahora ───────────────────────────────────────────────────────────

export async function listening(): Promise<Listening[]> {
  if (me && !lastContacts) await refreshFollowing().catch(() => undefined)
  const authors = [...following]
  if (!authors.length) return []
  const t = now()
  const events = await getPool().querySync(
    RELAYS,
    { kinds: [K.STATUS], authors: authors.slice(0, 500), '#d': ['music'], since: t - 2 * 60 * 60 },
    { maxWait: 5000 },
  )
  const latest = new Map<string, Event>()
  for (const e of events) if ((latest.get(e.pubkey)?.created_at ?? 0) < e.created_at) latest.set(e.pubkey, e)
  const list: Listening[] = []
  for (const e of latest.values()) {
    const expires = Number(e.tags.find((x) => x[0] === 'expiration')?.[1])
    if (!e.content.trim() || (Number.isFinite(expires) && expires < t)) continue
    list.push({ pubkey: e.pubkey, track: songFromTag(e.tags.find((x) => x[0] === SONG_TAG)), status: e.content.slice(0, 300), updatedAt: e.created_at })
  }
  list.sort((a, b) => b.updatedAt - a.updatedAt)
  await loadProfiles(list.map((l) => l.pubkey)).catch(() => undefined)
  return list
}

// ── Chats privados (NIP-17 sobre NIP-59) ───────────────────────────────────────

/** Abre un sobre: comprueba la firma del sello y que el autor del mensaje sea quien lo sella. */
function unwrap(wrap: Event): (EventTemplate & { pubkey: string; id: string }) | null {
  if (!secret) return null
  try {
    const seal = JSON.parse(nip44.decrypt(wrap.content, nip44.getConversationKey(secret, wrap.pubkey))) as Event
    if (seal.kind !== K.SEAL || !verifyEvent(seal)) return null
    const rumor = JSON.parse(nip44.decrypt(seal.content, nip44.getConversationKey(secret, seal.pubkey))) as Event
    if (rumor.pubkey !== seal.pubkey) return null
    return rumor
  } catch {
    return null
  }
}

function onWrap(wrap: Event): void {
  const rumor = unwrap(wrap)
  if (!rumor || rumor.kind !== K.CHAT || !me) return
  // Los avisos de control (seguir cuentas privadas, publicaciones privadas) no son chats.
  if (rumor.tags.some((t) => t[0] === APP_TAG)) return
  const fromMe = rumor.pubkey === me
  const peer = fromMe ? rumor.tags.find((t) => t[0] === 'p' && t[1] !== me)?.[1] : rumor.pubkey
  if (!peer || !HEX64.test(peer) || messages.has(rumor.id)) return
  messages.set(rumor.id, {
    id: rumor.id,
    peer,
    fromMe,
    text: String(rumor.content).slice(0, 5000),
    createdAt: rumor.created_at,
    track: songFromTag(rumor.tags.find((t) => t[0] === SONG_TAG)),
  })
  if (!fromMe) void loadProfiles([peer]).catch(() => undefined)
  emit()
}

function startInbox(): void {
  if (!me || inbox) return
  // Los sobres llevan fechas desordenadas hasta 2 días: se piden 32 días hacia atrás.
  inbox = getPool().subscribeMany(RELAYS, { kinds: [K.WRAP], '#p': [me], since: now() - 30 * 24 * 60 * 60 - TWO_DAYS }, { onevent: onWrap })
}

function stopInbox(): void {
  inbox?.close()
  inbox = null
}

async function dmRelaysOf(pubkey: string): Promise<string[]> {
  const events = await getPool().querySync(RELAYS, { kinds: [K.DM_RELAYS], authors: [pubkey], limit: 1 }, { maxWait: 4000 })
  const relays = events[0]?.tags.filter((t) => t[0] === 'relay' && t[1]?.startsWith('wss://')).map((t) => t[1]) ?? []
  return relays.length ? relays.slice(0, 6) : RELAYS
}

const randomPast = (): number => now() - Math.floor(Math.random() * TWO_DAYS)

function wrapFor(rumor: Event | (EventTemplate & { pubkey: string; id: string }), recipient: string): Event {
  const seal = finalizeEvent(
    { kind: K.SEAL, tags: [], created_at: randomPast(), content: nip44.encrypt(JSON.stringify(rumor), nip44.getConversationKey(secret!, recipient)) },
    secret!,
  )
  const ephemeral = generateSecretKey()
  return finalizeEvent(
    {
      kind: K.WRAP,
      tags: [['p', recipient]],
      created_at: randomPast(),
      content: nip44.encrypt(JSON.stringify(seal), nip44.getConversationKey(ephemeral, recipient)),
    },
    ephemeral,
  )
}

export async function sendMessage(peer: string, text: string, track: Track | null): Promise<boolean> {
  if (!secret || !me || !HEX64.test(peer)) return false
  const clean = text.trim().slice(0, 5000)
  const song = songTag(track)
  if (!clean && !song) return false
  const tags = [['p', peer], ...(song ? [song] : [])]
  const base = { kind: K.CHAT, tags, content: clean, created_at: now(), pubkey: me }
  const rumor = { ...base, id: getEventHash(base) }
  messages.set(rumor.id, { id: rumor.id, peer, fromMe: true, text: clean, createdAt: rumor.created_at, track: song ? track : null })
  markRead(peer)
  const ok = await publish(wrapFor(rumor, peer), await dmRelaysOf(peer))
  // Copia para mí, para verlo también en el móvil.
  void publish(wrapFor(rumor, me))
  emit()
  return ok
}

export function chatMessages(peer: string): ChatMessage[] {
  return [...messages.values()].filter((m) => m.peer === peer).sort((a, b) => a.createdAt - b.createdAt)
}

export function markRead(peer: string): void {
  if (!HEX64.test(peer)) return
  readAt.write({ ...readAt.read(), [peer]: now() + 1 })
  emit()
}

// ── Arranque ───────────────────────────────────────────────────────────────────

async function startSocial(): Promise<void> {
  if (!me) return
  startInbox()
  await refreshFollowing().catch(() => undefined)
  await loadProfiles([me, ...following].slice(0, 400)).catch(() => undefined)
}

export function initSocial(onChange: (state: SocialState) => void): void {
  listener = onChange
  loadKey()
  void startSocial()
}

export function closeSocial(): void {
  stopInbox()
  pool?.close(RELAYS)
  pool = null
}
