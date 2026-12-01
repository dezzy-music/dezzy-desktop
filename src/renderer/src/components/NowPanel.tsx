import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { hiRes } from '../lib/art'
import { findArtistCard, type ArtistCard } from '../lib/canvas'
import { openArtistByName } from '../lib/open'
import { currentTrack, usePlayer } from '../store/player'
import { useSettings } from '../store/settings'
import { useUi } from '../store/ui'
import { CanvasVideo } from './Canvas'
import { Icon } from './Icon'
import { LiquidGlassLayer } from './LiquidGlassLayer'
import { useMenu } from './Menu'
import { Thumb } from './Section'

/** Panel derecho «Reproduciendo»: Canvas o portada, la canción, su artista y lo siguiente en la cola. */
export function NowPanel({ tabs }: { tabs?: ReactNode } = {}) {
  const queue = usePlayer((s) => s.queue)
  const index = usePlayer((s) => s.index)
  const canvas = useSettings((s) => s.canvas)
  const setSetting = useSettings((s) => s.set)
  const ui = useUi()
  // Con el reproductor expandido el Canvas no se pinta (ni se descarga) aquí detrás.
  const expanded = useUi((s) => s.nowPlaying)
  const menu = useMenu()
  const track = currentTrack({ queue, index })
  const [hasVideo, setHasVideo] = useState(false)
  const [artist, setArtist] = useState<ArtistCard | null>(null)
  const onReady = useCallback((r: boolean) => setHasVideo(r), [])
  const next = queue.slice(index + 1, index + 4)

  useEffect(() => {
    setArtist(null)
    if (!track?.artists) return
    let alive = true
    void findArtistCard(track.artists).then((a) => alive && setArtist(a))
    return () => {
      alive = false
    }
  }, [track?.artists])

  return (
    <aside className="panel now-panel" aria-label="Reproduciendo">
      <LiquidGlassLayer borderRadius={20} />
      {tabs}
      <header className="queue-head">
        <h2 className="now-panel-title">{track?.album || 'Reproduciendo'}</h2>
        <span className="grow" />
        <button
          className="icon-btn"
          aria-label="Más opciones"
          onClick={(e) =>
            menu.open(e, [
              { label: 'Ir al artista', icon: 'person', onClick: () => track && openArtistByName(track.artists), disabled: !track?.artists },
              { label: 'Ver la cola', icon: 'queue_music', onClick: () => ui.toggleQueue(true) },
              { label: canvas ? 'Canvas: activado' : 'Canvas: desactivado', icon: canvas ? 'toggle_on' : 'toggle_off', onClick: () => setSetting('canvas', !canvas) },
              { label: 'Cerrar', icon: 'close', onClick: () => ui.toggleNowPanel(false) },
            ])
          }
        >
          <Icon name="more_horiz" size={20} />
        </button>
        <button className="icon-btn" aria-label="Cerrar el panel" onClick={() => ui.toggleNowPanel(false)}>
          <Icon name="close" size={20} />
        </button>
      </header>

      <div className="queue-body scroll now-panel-body">
        {!track ? (
          <p className="queue-empty hint">Cuando suene algo, aquí verás su Canvas, el artista y lo siguiente.</p>
        ) : (
          <>
            <div className={`now-media${hasVideo && !expanded ? ' video' : ''}`}>
              {track.thumbnail ? <img src={hiRes(track.thumbnail, 720)} alt="" referrerPolicy="no-referrer" /> : <Icon name="music_note" size={64} />}
              {!expanded && <CanvasVideo track={track} quality={360} onReady={onReady} />}
              {hasVideo && !expanded && <span className="now-canvas-tag">Canvas</span>}
            </div>
            <div className="now-ti">
              <b>{track.title}</b>
              <button className="np-link" onClick={() => openArtistByName(track.artists)}>
                {track.artists}
              </button>
            </div>

            {artist && (
              <section className="now-artist">
                <div className="now-artist-img">
                  {artist.thumbnail ? <img src={artist.thumbnail} alt="" referrerPolicy="no-referrer" /> : <Icon name="person" size={48} />}
                  <small>Sobre el artista</small>
                </div>
                <div className="now-artist-text">
                  <b>{artist.name}</b>
                  {artist.listeners && <small>{artist.listeners}</small>}
                  {artist.description && <p>{artist.description}</p>}
                  <button className="btn outlined" onClick={() => ui.openArtist({ id: artist.id, name: artist.name, thumbnail: artist.thumbnail })}>
                    Ver artista
                  </button>
                </div>
              </section>
            )}

            {next.length > 0 && (
              <section className="now-next">
                <header>
                  <b>Siguiente en la cola</b>
                  <button className="np-link" onClick={() => ui.toggleQueue(true)}>
                    Abrir cola
                  </button>
                </header>
                <ol className="qlist">
                  {next.map((t, k) => (
                    <li key={`${t.videoId ?? t.title}-${k}`} className="qrow" onDoubleClick={() => usePlayer.getState().playAt(index + 1 + k)}>
                      <Thumb src={t.thumbnail} className="qthumb" />
                      <span className="qtext">
                        <b>{t.title}</b>
                        <small>{t.artists}</small>
                      </span>
                    </li>
                  ))}
                </ol>
              </section>
            )}
          </>
        )}
      </div>
      {menu.node}
    </aside>
  )
}
