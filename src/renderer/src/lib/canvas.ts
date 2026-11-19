import type { Track } from '@shared/music'

/** Videoclip encontrado por canción (null = no tiene). Lo comparten el Canvas y el modo Video. */
export const videoIdCache = new Map<string, string | null>()

export const videoKey = (t: Track): string => t.videoId ?? `${t.title}|${t.artists}`

export async function findVideoId(track: Track): Promise<string | null> {
  const key = videoKey(track)
  const cached = videoIdCache.get(key)
  if (cached !== undefined) return cached
  const id = await window.dezzy.music.findVideo(track).catch(() => null)
  videoIdCache.set(key, id)
  return id
}

/** Artista de la tarjeta del panel derecho, por nombre. */
export interface ArtistCard {
  id: string
  name: string
  thumbnail: string | null
  listeners: string
  description: string
}
const artistCache = new Map<string, ArtistCard | null>()

export async function findArtistCard(artists: string): Promise<ArtistCard | null> {
  const name = artists.split(/,|&| y | feat\.? | ft\.? /i)[0]?.trim()
  if (!name) return null
  if (artistCache.has(name)) return artistCache.get(name) ?? null
  let card: ArtistCard | null = null
  try {
    const id = await window.dezzy.music.findArtist(name)
    const a = id ? await window.dezzy.music.artist(id) : null
    if (a?.ok) card = { id: a.id, name: a.name, thumbnail: a.thumbnail, listeners: a.listeners, description: a.description }
  } catch {
    card = null
  }
  artistCache.set(name, card)
  return card
}
