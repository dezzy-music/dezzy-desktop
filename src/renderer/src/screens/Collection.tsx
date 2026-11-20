import { useCallback, useEffect, useState, type CSSProperties } from 'react'
import { dominantColor } from '../lib/palette'
import type { CollectionResult, Track } from '@shared/music'
import { Icon } from '../components/Icon'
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

  // Cabecera con el color de la portada, que se funde con el panel.
  const art = (data?.ok ? data.thumbnail : null) ?? open?.thumbnail ?? null
  const [tint, setTint] = useState<string | null>(null)
  useEffect(() => {
    setTint(null)
    if (!art) return
    let alive = true
    void dominantColor(art).then((c) => alive && setTint(c))
    return () => {
      alive = false
    }
  }, [art])

  if (!open) return null
  const ok = data?.ok ? data : null
  const title = ok?.title || open.title
  const thumbnail = ok?.thumbnail ?? open.thumbnail
  const total = ok?.tracks.reduce((sum, t) => sum + (t.duration ?? 0), 0) ?? 0

  return (
    <>
      <div className="coll-scroll scroll" style={{ '--tint': tint ?? '#535353' } as CSSProperties}>
        <div className="coll-hero">
          <button className="icon-btn coll-back" onClick={back} aria-label="Volver" title="Volver">
            <Icon name="arrow_back" />
          </button>
          <header className="collection-head">
            <span className="collection-cover">
              {thumbnail ? (
                <img src={thumbnail} alt="" referrerPolicy="no-referrer" />
              ) : (
                <Icon name={open.id === 'LM' || open.id === 'sp:liked' ? 'favorite' : 'queue_music'} size={64} />
              )}
            </span>
            <div className="collection-info">
              <span className="tag">{open.kind === 'album' ? 'Álbum' : 'Playlist'}</span>
              <h1 className={title.length > 22 ? 'long' : undefined}>{title}</h1>
              {ok && (
                <small>
                  {[ok.subtitle, `${ok.tracks.length} canciones`, total ? formatTime(total) : null].filter(Boolean).join(' • ')}
                </small>
              )}
            </div>
          </header>
        </div>
        <div className="coll-body">
          <div className="coll-actions">
            <button
              className="coll-play"
              disabled={!ok?.tracks.length}
              aria-label="Reproducir"
              title="Reproducir"
              onClick={() => ok && playTracks(ok.tracks, 0, ok.title)}
            >
              <Icon name="play_arrow" filled size={32} />
            </button>
            <button
              className="coll-act"
              disabled={!ok?.tracks.length}
              aria-label="Aleatorio"
              title="Aleatorio"
              onClick={() => {
                if (!ok) return
                playTracks(ok.tracks, Math.floor(Math.random() * ok.tracks.length), ok.title)
                toggleShuffle()
              }}
            >
              <Icon name="shuffle" size={30} />
            </button>
            <DownloadButton tracks={ok?.tracks ?? []} />
          </div>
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
            header
            onPlay={(i) => playTracks(ok.tracks, i, ok.title)}
          />
        )}
        </div>
      </div>
    </>
  )
}

/** Guarda la lista entera para escucharla sin conexión. */
function DownloadButton({ tracks }: { tracks: Track[] }) {
  const [sent, setSent] = useState(false)
  return (
    <button
      className={`coll-act${sent ? ' on' : ''}`}
      disabled={!tracks.length || sent}
      aria-label={sent ? 'En descargas' : 'Descargar'}
      title={sent ? 'En descargas' : 'Descargar'}
      onClick={() => {
        setSent(true)
        void downloadTracks(tracks)
      }}
    >
      <Icon name={sent ? 'download_done' : 'download_for_offline'} size={32} />
    </button>
  )
}

