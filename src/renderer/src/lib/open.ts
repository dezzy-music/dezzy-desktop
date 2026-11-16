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
