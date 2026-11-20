import type { Track } from '@shared/music'
import { formatTime, usePlayer } from '../store/player'
import { Icon } from './Icon'
import { trackMenu, useMenu } from './Menu'

interface Props {
  tracks: Track[]
  /** Se reproduce la lista entera desde la fila pulsada. */
  onPlay(index: number): void
  showAlbum?: boolean
  numbered?: boolean
  /** Cabecera de tabla (#, Título, Álbum, duración), como en las playlists de Spotify. */
  header?: boolean
}

export function TrackList({ tracks, onPlay, showAlbum = true, numbered = false, header = false }: Props) {
  const current = usePlayer((s) => s.queue[s.index] ?? null)
  const status = usePlayer((s) => s.status)
  const menu = useMenu()
  return (
    <>
    {header && (
      <div className={`track-head${showAlbum ? '' : ' no-album'}`} aria-hidden="true">
        <span>#</span>
        <span>Título</span>
        {showAlbum && <span>Álbum</span>}
        <span className="track-time">
          <Icon name="schedule" size={18} />
        </span>
      </div>
    )}
    <ol className={`tracklist${showAlbum ? '' : ' no-album'}`}>
      {tracks.map((track, i) => {
        const active =
          current !== null &&
          ((track.videoId && current.videoId === track.videoId) ||
            (track.spotifyId && current.spotifyId === track.spotifyId))
        return (
          <li key={`${track.videoId ?? track.spotifyId ?? track.title}-${i}`}>
            <button
              className={`track-row${active ? ' active' : ''}`}
              onClick={() => onPlay(i)}
              onContextMenu={(e) => menu.open(e, trackMenu(track))}
              aria-label={`Reproducir ${track.title}, ${track.artists}`}
              aria-current={active ? 'true' : undefined}
            >
              <span className="track-lead">
                {active && status === 'playing' ? (
                  <Icon name="graphic_eq" />
                ) : numbered ? (
                  <span className="track-num">{i + 1}</span>
                ) : track.thumbnail ? (
                  <img src={track.thumbnail} alt="" loading="lazy" referrerPolicy="no-referrer" />
                ) : (
                  <Icon name="music_note" />
                )}
                <Icon name="play_arrow" filled className="track-hover" />
              </span>
              <span className="track-main">
                <b>{track.title}</b>
                <small>{track.artists}</small>
              </span>
              {showAlbum && <span className="track-album">{track.album ?? ''}</span>}
              <span className="track-time">{track.duration ? formatTime(track.duration) : ''}</span>
            </button>
          </li>
        )
      })}
    </ol>
    {menu.node}
    </>
  )
}
