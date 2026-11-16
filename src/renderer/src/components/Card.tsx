import type { MusicItem } from '@shared/music'
import { openItem } from '../lib/open'
import { Icon } from './Icon'

const TYPE_LABEL: Record<MusicItem['type'], string> = {
  song: 'Canción',
  video: 'Vídeo',
  album: 'Álbum',
  playlist: 'Playlist',
  artist: 'Artista',
  other: '',
}

export function Card({ item, icon = 'music_note' }: { item: MusicItem; icon?: string }) {
  const round = item.type === 'artist'
  return (
    <button className="card" title={item.title} onClick={() => openItem(item)}>
      <span className={`card-cover${round ? ' round' : ''}`}>
        {item.thumbnail ? (
          <img src={item.thumbnail} alt="" loading="lazy" referrerPolicy="no-referrer" />
        ) : (
          <Icon name={icon} size={40} />
        )}
      </span>
      <b>{item.title}</b>
      <small>{item.subtitle || TYPE_LABEL[item.type]}</small>
    </button>
  )
}
