/**
 * Arma la sesión del DJ con tus gustos reales, como en el móvil (DjSetBuilder.kt), en versión
 * de escritorio:
 * - Favoritas: lo que más escuchas estas semanas.
 * - Recuerdos: lo que ponías mucho hace meses y ya no.
 * - Descubrimientos: la radio de varias favoritas, puntuada (sube lo que sale en la radio de
 *   varias a la vez; fuera lo que ya conoces y el relleno: karaoke, 8D, slowed, «1 hora»…).
 * - Nuevas de tus artistas: descubrimientos de artistas que ya escuchas.
 * Cada favorita va seguida de su racimo de descubrimientos y los artistas no se repiten seguidos.
 */
import type { PlayCount } from '@shared/sections'
import type { Track } from '@shared/music'

export type DjKind = 'request' | 'favorites' | 'throwback' | 'artist' | 'discovery'

export interface DjPick {
  track: Track
  kind: DjKind
  /** Título de la favorita de la que sale (descubrimientos). */
  seed: string | null
  /** Por qué viene, con datos de verdad, para que el DJ lo cuente. */
  reason: string | null
}

export interface DjBlock {
  kind: DjKind
  start: number
  size: number
  seed: string | null
  reason: string | null
}

const DAY = 86_400_000
const SESSION = 40
const MIN_GAP = 3
const MAX_PER_ARTIST = 2

const fold = (t: string) =>
  t
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')

/** Artistas de «A, B & C feat. D» por separado. */
export function artistKeys(artists: string): string[] {
  return fold(artists)
    .split(/,|&| y | x | feat\.?| ft\.?| con /)
    .map((a) => a.trim())
    .filter(Boolean)
}

/** La misma canción en otro vídeo (audio, videoclip, letra) da la misma clave. */
export function songKey(track: Track): string {
  const title = fold(track.title)
    .replace(/\(.*?\)|\[.*?\]/g, '')
    .replace(/official|video|audio|lyrics?|letra|visualizer|remaster(ed)?/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
  return `${title}|${artistKeys(track.artists)[0] ?? ''}`
}

const FILLER = /karaoke|8d|slowed|sped ?up|nightcore|reverb|1 hora|1 hour|10 hours|instrumental|cover|tutorial/i

function noisy<T>(items: T[], score: (t: T) => number): T[] {
  return items
    .map((t) => [t, score(t) * (0.75 + Math.random() * 0.5)] as const)
    .sort((a, b) => b[1] - a[1])
    .map(([t]) => t)
}

/** Ningún artista vuelve antes de MIN_GAP canciones ni pasa de MAX_PER_ARTIST (salvo lo pedido). */
export function diversify(picks: DjPick[], limit = SESSION, maxPerArtist = MAX_PER_ARTIST): DjPick[] {
  const pool = picks.filter((p, i) => p.track.videoId && picks.findIndex((q) => q.track.videoId === p.track.videoId) === i)
  const out: DjPick[] = []
  const count = new Map<string, number>()
  const titles = new Set<string>()
  while (out.length < limit && pool.length) {
    const recent = new Set(out.slice(-MIN_GAP).flatMap((p) => artistKeys(p.track.artists)))
    const i = pool.findIndex((p) => {
      const keys = artistKeys(p.track.artists)
      return keys.every((k) => !recent.has(k) && (count.get(k) ?? 0) < maxPerArtist)
    })
    if (i < 0) break
    const [pick] = pool.splice(i, 1)
    if (titles.has(songKey(pick.track))) continue
    titles.add(songKey(pick.track))
    for (const k of artistKeys(pick.track.artists)) count.set(k, (count.get(k) ?? 0) + 1)
    out.push(pick)
  }
  return out
}

/** Junta canciones seguidas del mismo motivo; las sueltas se unen al bloque anterior. */
export function blocksOf(picks: DjPick[]): DjBlock[] {
  const blocks: DjBlock[] = []
  picks.forEach((pick, i) => {
    const last = blocks[blocks.length - 1]
    const same = last && last.kind === pick.kind && (pick.kind !== 'discovery' || last.seed === pick.seed)
    const orphan = last && picks[i + 1]?.kind !== pick.kind
    if (last && (same || orphan)) last.size++
    else blocks.push({ kind: pick.kind, start: i, size: 1, seed: pick.seed, reason: pick.reason })
  })
  return blocks
}

interface Candidate {
  track: Track
  hits: number
  best: number
  seed: string
}

/** Radio de varias semillas, puntuada. `known`: ids y claves de canciones que ya conoces. */
async function discoveries(seeds: Track[], knownIds: Set<string>, knownKeys: Set<string>, topArtists: Map<string, number>): Promise<DjPick[]> {
  const radios = await Promise.all(
    seeds.map(async (seed) => ({ seed, list: seed.videoId ? await window.dezzy.music.upNext(seed.videoId).catch(() => [] as Track[]) : [] })),
  )
  const byId = new Map<string, Candidate>()
  for (const { seed, list } of radios) {
    list.forEach((t, pos) => {
      if (!t.videoId || t.videoId === seed.videoId || knownIds.has(t.videoId) || knownKeys.has(songKey(t))) return
      if (FILLER.test(t.title)) return
      const c = byId.get(t.videoId) ?? { track: t, hits: 0, best: pos, seed: seed.title }
      c.hits++
      if (pos < c.best) {
        c.best = pos
        c.seed = seed.title
      }
      byId.set(t.videoId, c)
    })
  }
  const scored = [...byId.values()].map((c) => {
    const affinity = Math.max(0, ...artistKeys(c.track.artists).map((k) => topArtists.get(k) ?? 0))
    let score = 1.6 * (c.hits - 1) + 1 / (1 + c.best / 6) + 0.25 * Math.min(affinity, 8)
    const secs = c.track.duration ?? 200
    if (secs < 75 || secs > 480) score -= 1.5
    return { c, score, affinity }
  })
  return noisy(scored, (s) => s.score + 3).map(({ c, affinity }) => {
    const name = c.track.artists.split(',')[0]
    if (affinity >= 2) {
      return {
        track: c.track,
        kind: 'artist' as const,
        seed: c.seed,
        reason: `Es de ${name}, a quien escucha mucho (${affinity} veces), y todavía no conoce esta.`,
      }
    }
    const reason =
      c.hits >= 3
        ? `Aparece en la radio de ${c.hits} de sus favoritas a la vez: encaja con su gusto.`
        : c.hits === 2
          ? `Sale en la radio de dos de sus favoritas, entre ellas «${c.seed}».`
          : `Suena parecida a «${c.seed}», que le encanta.`
    return { track: c.track, kind: 'discovery' as const, seed: c.seed, reason }
  })
}

/** Sesión personal con tus gustos. Sin historial, devuelve una lista vacía. */
export async function buildPersonalSet(): Promise<DjPick[]> {
  const [top, recent] = await Promise.all([window.dezzy.history.top(150), window.dezzy.history.recent(150)])
  const all = new Map<string, PlayCount>()
  for (const p of [...top, ...recent]) if (p.track.videoId) all.set(p.track.videoId, p)
  const now = Date.now()
  const list = [...all.values()]
  const favorites = noisy(
    list.filter((p) => now - p.lastPlayed < 30 * DAY),
    (p) => p.plays + 0.5,
  )
  const throwbacks = noisy(
    list.filter((p) => p.plays >= 3 && now - p.lastPlayed > 60 * DAY),
    (p) => p.plays,
  )
  if (!favorites.length && !throwbacks.length) return []

  const topArtists = new Map<string, number>()
  for (const p of list) for (const k of artistKeys(p.track.artists)) topArtists.set(k, (topArtists.get(k) ?? 0) + p.plays)
  const knownIds = new Set(list.map((p) => p.track.videoId!))
  const knownKeys = new Set(list.map((p) => songKey(p.track)))

  const seeds = (favorites.length ? favorites : throwbacks).slice(0, 5).map((p) => p.track)
  const found = await discoveries(seeds, knownIds, knownKeys, topArtists)
  const bySeed = new Map<string, DjPick[]>()
  for (const d of found) bySeed.set(d.seed ?? '', [...(bySeed.get(d.seed ?? '') ?? []), d])

  const fav = (p: PlayCount): DjPick => ({
    track: p.track,
    kind: 'favorites',
    seed: null,
    reason: p.plays >= 5 ? `La ha puesto ${p.plays} veces últimamente.` : 'La escucha mucho estas semanas.',
  })
  const back = (p: PlayCount): DjPick => {
    const months = Math.max(2, Math.round((now - p.lastPlayed) / (30 * DAY)))
    return { track: p.track, kind: 'throwback', seed: null, reason: `La ponía mucho (${p.plays} veces) y hace ${months} meses que no suena.` }
  }

  const out: DjPick[] = []
  let b = 0
  for (let round = 0; out.length < SESSION * 1.5 && round < 10; round++) {
    // Abre con algo que le encanta ahora y sigue con lo que sale de su radio.
    const seed = seeds[round]
    const seedPick = seed ? favorites.find((p) => p.track.videoId === seed.videoId) : undefined
    const extra = favorites[seeds.length + round]
    if (seedPick) out.push(fav(seedPick))
    if (extra) out.push(fav(extra))
    if (seed) out.push(...(bySeed.get(seed.title) ?? []).slice(0, 3))
    if (round % 2 === 1 || !favorites.length) {
      out.push(...throwbacks.slice(b, b + 2).map(back))
      b += 2
    }
    if (!seed && !extra && b >= throwbacks.length) break
  }
  // Lo que quede de descubrimientos, por si la variedad ha descartado mucho.
  out.push(...found.slice(0, 12))
  return diversify(out)
}

/** Sesión a partir de una petición («algo tranquilo para trabajar»). `query`: lo que se busca. */
export async function buildRequestSet(request: string, query: string): Promise<DjPick[]> {
  const res = await window.dezzy.music.search(query).catch(() => null)
  const songs = res?.ok ? res.songs.filter((t) => t.videoId && !FILLER.test(t.title)).slice(0, 8) : []
  if (!songs.length) return []
  const radios = await Promise.all(songs.slice(0, 2).map((t) => window.dezzy.music.upNext(t.videoId!).catch(() => [] as Track[])))
  const reason = `Lo ha pedido: «${request}».`
  const picks: DjPick[] = [...songs, ...radios.flat().filter((t) => !FILLER.test(t.title))].map((track) => ({
    track,
    kind: 'request',
    seed: null,
    reason,
  }))
  return diversify(picks, 30, 3)
}
