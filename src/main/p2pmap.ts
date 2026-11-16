/**
 * Personas en el Mapa musical, leídas de la red P2P igual que Android (`p2p/P2PMap.kt`):
 * estado NIP-38 (tipo 30315, `d=music`) con la etiqueta `t=dezzy_map` y la celda geohash de
 * ~5 km donde está cada persona. Aquí sólo se leen; el escritorio no publica su zona.
 */
import { SimplePool } from 'nostr-tools/pool'
import type { Event } from 'nostr-tools/pure'
import type { Track } from '@shared/music'
import { VIDEO_ID_RE } from '@shared/music'
import type { MapListener } from '@shared/sections'
import { RELAYS } from './link'

const USER_STATUS = 30315
const METADATA = 0
const MAP_TAG = 'dezzy_map'
const SONG_TAG = 'dezzy_song'
const BASE32 = '0123456789bcdefghjkmnpqrstuvwxyz'

let pool: SimplePool | null = null
const profiles = new Map<string, { name: string | null; picture: string | null; at: number }>()

function getPool(): SimplePool {
  pool ??= new SimplePool()
  return pool
}

/** Centro de una celda geohash, o null si no es válida. */
export function geohashCenter(hash: string): { lat: number; lng: number } | null {
  let lat: [number, number] = [-90, 90]
  let lng: [number, number] = [-180, 180]
  let even = true
  for (const ch of hash.toLowerCase()) {
    const idx = BASE32.indexOf(ch)
    if (idx < 0) return null
    for (let bit = 4; bit >= 0; bit--) {
      const on = (idx >> bit) & 1
      const range = even ? lng : lat
      const mid = (range[0] + range[1]) / 2
      if (on) range[0] = mid
      else range[1] = mid
      even = !even
    }
  }
  return { lat: (lat[0] + lat[1]) / 2, lng: (lng[0] + lng[1]) / 2 }
}

function tag(event: Event, name: string): string[] | undefined {
  return event.tags.find((t) => t[0] === name)
}

/** Canción de la etiqueta `dezzy_song` (videoId, título, artista, portada, duración). */
export function songFromTag(t: string[] | undefined): Track | null {
  if (!t || !VIDEO_ID_RE.test(t[1] ?? '') || !t[2]) return null
  const duration = Number(t[5])
  return {
    videoId: t[1],
    title: t[2].slice(0, 300),
    artists: (t[3] ?? '').slice(0, 300),
    album: null,
    thumbnail: t[4]?.startsWith('https://') ? t[4] : null,
    duration: Number.isFinite(duration) && duration > 0 ? duration : null,
  }
}

async function loadProfiles(pubkeys: string[]): Promise<void> {
  const missing = pubkeys.filter((pk) => {
    const p = profiles.get(pk)
    return !p || Date.now() - p.at > 30 * 60 * 1000
  })
  if (!missing.length) return
  const events = await getPool().querySync(RELAYS, { kinds: [METADATA], authors: missing.slice(0, 200) }, { maxWait: 4000 })
  const latest = new Map<string, Event>()
  for (const e of events) if ((latest.get(e.pubkey)?.created_at ?? 0) < e.created_at) latest.set(e.pubkey, e)
  for (const pk of missing) {
    let name: string | null = null
    let picture: string | null = null
    const e = latest.get(pk)
    if (e) {
      try {
        const meta = JSON.parse(e.content) as { name?: string; display_name?: string; picture?: string }
        name = (meta.display_name || meta.name || '').slice(0, 80) || null
        picture = meta.picture?.startsWith('https://') ? meta.picture : null
      } catch {
        // Perfil mal formado: se queda sin nombre.
      }
    }
    profiles.set(pk, { name, picture, at: Date.now() })
  }
}

export async function mapListeners(): Promise<MapListener[]> {
  const now = Math.floor(Date.now() / 1000)
  const events = await getPool().querySync(
    RELAYS,
    { kinds: [USER_STATUS], '#t': [MAP_TAG], since: now - 2 * 60 * 60, limit: 1000 },
    { maxWait: 5000 },
  )
  const latest = new Map<string, Event>()
  for (const e of events) {
    if (tag(e, 'd')?.[1] !== 'music') continue
    if ((latest.get(e.pubkey)?.created_at ?? 0) < e.created_at) latest.set(e.pubkey, e)
  }
  const list: MapListener[] = []
  for (const e of latest.values()) {
    // Sólo cuenta el último estado: si ya no tiene celda o caducó, no sale.
    const expires = Number(tag(e, 'expiration')?.[1])
    if (!e.content.trim() || (Number.isFinite(expires) && expires < now)) continue
    const cell = e.tags
      .filter((t) => t[0] === 'g' && typeof t[1] === 'string')
      .map((t) => t[1])
      .sort((a, b) => b.length - a.length)[0]
    if (!cell || cell.length < 3) continue
    const center = geohashCenter(cell)
    if (!center) continue
    list.push({
      pubkey: e.pubkey,
      name: null,
      picture: null,
      track: songFromTag(tag(e, SONG_TAG)),
      status: e.content.slice(0, 300),
      lat: center.lat,
      lng: center.lng,
      updatedAt: e.created_at,
    })
  }
  list.sort((a, b) => b.updatedAt - a.updatedAt)
  await loadProfiles(list.map((l) => l.pubkey)).catch(() => undefined)
  return list.map((l) => ({ ...l, name: profiles.get(l.pubkey)?.name ?? null, picture: profiles.get(l.pubkey)?.picture ?? null }))
}

export function closeMapPool(): void {
  pool?.close(RELAYS)
  pool = null
}
