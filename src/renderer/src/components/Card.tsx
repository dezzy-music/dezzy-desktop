import { useState } from 'react'
import type { MusicItem } from '@shared/music'
import { openItem, playItem } from '../lib/open'
import { Icon } from './Icon'

const TYPE_LABEL: Record<MusicItem['type'], string> = {
  song: 'Canción',
  video: 'Vídeo',
  album: 'Álbum',
  playlist: 'Playlist',
  artist: 'Artista',
  other: '',
}

/** Tarjeta de estantería. Al pasar el ratón sale el botón coral que reproduce sin abrir. */
export function Card({ item, icon = 'music_note' }: { item: MusicItem; icon?: string }) {
  const round = item.type === 'artist'
  const [busy, setBusy] = useState(false)
  const playable = item.type !== 'other'
  return (
    <div className="card">
      <button className="card-open" title={item.title} onClick={() => openItem(item)}>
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
      {playable && (
        <span className="card-play-box">
        <button
          className={`card-play${busy ? ' busy' : ''}`}
          aria-label={`Reproducir ${item.title}`}
          title="Reproducir"
          disabled={busy}
          onClick={() => {
            setBusy(true)
            void playItem(item).finally(() => setBusy(false))
          }}
        >
          {busy ? <span className="spinner" /> : <Icon name="play_arrow" filled size={28} />}
        </button>
        </span>
      )}
    </div>
  )
}
