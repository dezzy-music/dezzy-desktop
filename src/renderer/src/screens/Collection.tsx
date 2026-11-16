import { useCallback, useEffect, useState } from 'react'
import type { CollectionResult, Track } from '@shared/music'
import { Icon } from '../components/Icon'
import { TopBar } from '../components/Layout'
import { TrackList } from '../components/TrackList'
import { formatTime, usePlayer } from '../store/player'
import { useUi } from '../store/ui'
import { downloadTracks } from './Downloads'

export function CollectionScreen() {
  const open = useUi((s) => s.collection)
  const back = useUi((s) => s.back)
  const playTracks = usePlayer((s) => s.playTracks)
  const toggleShuffle = usePlayer((s) => s.toggleShuffle)
  const [data, setData] = useState<CollectionResult | null>(null)

  const load = useCallback(() => {
    if (!open) return
    setData(null)
    let cancelled = false
    void window.dezzy.music.collection(open.kind, open.id).then((r) => {
      if (!cancelled) setData(r)
    })
    return () => {
      cancelled = true
    }
  }, [open])

  useEffect(load, [load])

  if (!open) return null
  const ok = data?.ok ? data : null
  const title = ok?.title || open.title
  const thumbnail = ok?.thumbnail ?? open.thumbnail
  const total = ok?.tracks.reduce((sum, t) => sum + (t.duration ?? 0), 0) ?? 0

  return (
    <>
      <TopBar>
        <button className="icon-btn" onClick={back} aria-label="Volver">
          <Icon name="arrow_back" />
        </button>
      </TopBar>
      <div className="scroll">
        <header className="collection-head">
          <span className="collection-cover">
            {thumbnail ? (
              <img src={thumbnail} alt="" referrerPolicy="no-referrer" />
            ) : (
              <Icon name={open.id === 'LM' || open.id === 'sp:liked' ? 'favorite' : 'queue_music'} size={56} />
            )}
          </span>
          <div className="collection-info">
            <span className="tag">{open.kind === 'album' ? 'Álbum' : 'Playlist'}</span>
            <h1>{title}</h1>
            {ok && (
              <small>
                {[ok.subtitle, `${ok.tracks.length} canciones`, total ? formatTime(total) : null]
                  .filter(Boolean)
                  .join(', ')}
              </small>
            )}
            <div className="collection-actions">
              <button className="btn filled" disabled={!ok?.tracks.length} onClick={() => ok && playTracks(ok.tracks, 0, ok.title)}>
                <Icon name="play_arrow" filled /> Reproducir
              </button>
              <button
                className="btn tonal"
                disabled={!ok?.tracks.length}
                onClick={() => {
                  if (!ok) return
                  playTracks(ok.tracks, Math.floor(Math.random() * ok.tracks.length), ok.title)
                  toggleShuffle()
                }}
              >
                <Icon name="shuffle" /> Aleatorio
              </button>
              <DownloadButton tracks={ok?.tracks ?? []} />
            </div>
          </div>
        </header>

        {data === null && <div className="loading-line" aria-label="Cargando" />}
        {data && !data.ok && (
          <div className="empty">
            <Icon name="cloud_off" size={40} />
            <b>No he podido abrir esta lista</b>
            <span>{data.message}</span>
            <button className="btn tonal" onClick={load}>
              Reintentar
            </button>
          </div>
        )}
        {ok && ok.tracks.length === 0 && (
          <div className="empty">
            <Icon name="playlist_remove" size={40} />
            <b>Esta lista está vacía</b>
          </div>
        )}
        {ok && ok.tracks.length > 0 && (
          <TrackList
            tracks={ok.tracks}
            numbered={ok.kind === 'album'}
            showAlbum={ok.kind !== 'album'}
            onPlay={(i) => playTracks(ok.tracks, i, ok.title)}
          />
        )}
      </div>
    </>
  )
}

/** Guarda la lista entera para escucharla sin conexión. */
function DownloadButton({ tracks }: { tracks: Track[] }) {
  const [sent, setSent] = useState(false)
  return (
    <button
      className="btn outlined"
      disabled={!tracks.length || sent}
      onClick={() => {
        setSent(true)
        void downloadTracks(tracks)
      }}
    >
      <Icon name={sent ? 'download_done' : 'download'} /> {sent ? 'En descargas' : 'Descargar'}
    </button>
  )
}

