import type { MusicItem, Track } from '@shared/music'
import { usePlayer } from '../store/player'
import { useUi } from '../store/ui'

export function itemToTrack(item: MusicItem): Track {
  return {
    videoId: item.id,
    title: item.title,
    artists: item.subtitle,
    album: null,
    thumbnail: item.thumbnail,
    duration: null,
  }
}

/** Acción principal de una tarjeta: canción → suena con su radio; lista → se abre. */
export function openItem(item: MusicItem): void {
  if (item.type === 'song' || item.type === 'video') {
    usePlayer.getState().playRadio(itemToTrack(item))
    return
  }
  if (item.type === 'album' || item.type === 'playlist') {
    useUi.getState().openCollection({ kind: item.type, id: item.id, title: item.title, thumbnail: item.thumbnail })
    return
  }
  if (item.type === 'artist') {
    useUi.getState().openArtist({ id: item.id, name: item.title, thumbnail: item.thumbnail })
  }
}

/** Abre un artista sabiendo sólo el nombre («Karol G, Feid» → Karol G). */
export function openArtistByName(artists: string): void {
  const name = artists.split(/,|&| y | feat\.? | ft\.? /i)[0]?.trim()
  if (name) useUi.getState().openArtist({ id: null, name })
}

/** Botón ▶ de una tarjeta: reproduce sin abrir (álbum, playlist o lo más popular del artista). */
export async function playItem(item: MusicItem): Promise<void> {
  const player = usePlayer.getState()
  const fail = () => useUi.getState().showToast(`No se pudo reproducir «${item.title}»`)
  if (item.type === 'song' || item.type === 'video') {
    player.playRadio(itemToTrack(item))
    return
  }
  try {
    if (item.type === 'album' || item.type === 'playlist') {
      const r = await window.dezzy.music.collection(item.type, item.id)
      if (r.ok && r.tracks.length) player.playTracks(r.tracks, 0, r.title)
      else fail()
      return
    }
    if (item.type === 'artist') {
      const r = await window.dezzy.music.artist(item.id)
      if (r?.ok && r.songs.length) player.playTracks(r.songs, 0, r.name)
      else fail()
      return
    }
  } catch {
    fail()
    return
  }
  openItem(item)
}
