import { useEffect, useState } from 'react'
import type { ArtistResult } from '@shared/music'
import { Card } from '../components/Card'
import { CanvasVideo } from '../components/Canvas'
import { Icon } from '../components/Icon'
import { TopBar } from '../components/Layout'
import { StateBox } from '../components/Section'
import { TrackList } from '../components/TrackList'
import { usePlayer } from '../store/player'
import { useUi } from '../store/ui'

type Loaded = ArtistResult | { ok: false; message: string } | null

/** Página de artista: foto, acciones, populares, «Acerca de» y sus filas de catálogo. */
export function ArtistScreen() {
  const open = useUi((s) => s.artist)
  const back = useUi((s) => s.back)
  const playTracks = usePlayer((s) => s.playTracks)
  const playRadio = usePlayer((s) => s.playRadio)
  const [data, setData] = useState<Loaded>(null)
  const [retry, setRetry] = useState(0)
  const [following, setFollowing] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [bioOpen, setBioOpen] = useState(false)
  const [allSongs, setAllSongs] = useState(false)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setData(null)
    setAllSongs(false)
    void (async () => {
      const id = open.id ?? (await window.dezzy.music.findArtist(open.name).catch(() => null))
      if (cancelled) return
      if (!id) {
        setData({ ok: false, message: `No encontré a «${open.name}» en el catálogo` })
        return
      }
      const result = await window.dezzy.music.artist(id).catch(() => null)
      if (cancelled) return
      setData(result ?? { ok: false, message: 'No se pudo cargar el artista' })
      setFollowing(result?.ok ? result.subscribed : null)
    })()
    return () => {
      cancelled = true
    }
  }, [open, retry])

  if (!open) return null
  const ok = data?.ok ? data : null
  const name = ok?.name || open.name
  const photo = ok?.thumbnail ?? open.thumbnail ?? null
  const songs = ok ? (allSongs ? ok.songs : ok.songs.slice(0, 5)) : []

  async function toggleFollow() {
    if (!ok || following === null) return
    setBusy(true)
    const done = await window.dezzy.music.follow(ok.id, !following).catch(() => false)
    if (done) setFollowing(!following)
    setBusy(false)
  }

  return (
    <>
      <TopBar>
        <button className="icon-btn" onClick={back} aria-label="Volver">
          <Icon name="arrow_back" />
        </button>
      </TopBar>
      <div className="scroll artist">
        <header className="artist-hero">
          {photo && <img className="artist-photo" src={photo} alt="" referrerPolicy="no-referrer" />}
          {ok?.songs[0] && <CanvasVideo track={ok.songs[0]} quality={480} className="artist-photo" always setting="artistCanvas" />}
          <div className="artist-shade" />
          <div className="artist-info">
            <span className="tag">Artista</span>
            <h1>{name}</h1>
            {ok?.listeners && <small>{ok.listeners}</small>}
            <div className="artist-actions">
              <button
                className="btn filled"
                disabled={!ok?.songs.length}
                onClick={() => ok && playTracks(ok.songs, 0, ok.name)}
              >
                <Icon name="play_arrow" filled />
                Reproducir
              </button>
              {following !== null && (
                <button className={`btn ${following ? 'tonal' : 'outlined'}`} disabled={busy} onClick={() => void toggleFollow()}>
                  {following ? 'Siguiendo' : 'Seguir'}
                </button>
              )}
              <button className="btn outlined" disabled={!ok?.songs[0]?.videoId} onClick={() => ok?.songs[0] && playRadio(ok.songs[0])}>
                <Icon name="radio" />
                Radio
              </button>
            </div>
          </div>
        </header>

        {data === null && (
          <div className="artist-loading">
            <span className="spinner" aria-label="Cargando" />
          </div>
        )}
        {data && !data.ok && (
          <StateBox
            icon="person_off"
            title="Sin artista"
            action={
              <button className="btn tonal" onClick={() => setRetry((r) => r + 1)}>
                Reintentar
              </button>
            }
          >
            {data.message}
          </StateBox>
        )}

        {ok && (
          <>
            <div className={`artist-top${ok.description ? '' : ' solo'}`}>
              {ok.songs.length > 0 && (
                <section className="shelf" aria-label="Populares">
                  <div className="shelf-head row">
                    <h2>Populares</h2>
                    {ok.songs.length > 5 && (
                      <button className="btn text" onClick={() => setAllSongs(!allSongs)}>
                        {allSongs ? 'Ver menos' : 'Ver todo'}
                      </button>
                    )}
                  </div>
                  <TrackList tracks={songs} numbered onPlay={(i) => playTracks(ok.songs, i, ok.name)} />
                </section>
              )}
              {ok.description && (
                <section className="artist-about" aria-label="Acerca de">
                  <h2>Acerca de</h2>
                  <p>{ok.description}</p>
                  {ok.description.length > 280 && (
                    <button className="btn text" onClick={() => setBioOpen(true)}>
                      Ver la biografía completa
                    </button>
                  )}
                </section>
              )}
            </div>

            {ok.shelves.map((shelf, i) => (
              <section key={`${shelf.title}-${i}`} className="shelf" aria-label={shelf.title}>
                <div className="shelf-head">
                  <h2>{shelf.title}</h2>
                </div>
                <div className="cards">
                  {shelf.items.map((item) => (
                    <Card key={item.id} item={item} icon={item.type === 'artist' ? 'person' : 'album'} />
                  ))}
                </div>
              </section>
            ))}
          </>
        )}
      </div>

      {bioOpen && ok && (
        <div className="dialog-scrim" role="presentation" onClick={() => setBioOpen(false)}>
          <div className="dialog" role="dialog" aria-label={`Biografía de ${ok.name}`} onClick={(e) => e.stopPropagation()}>
            <h2>{ok.name}</h2>
            <p className="dialog-text scroll">{ok.description}</p>
            <footer>
              <button className="btn text" onClick={() => setBioOpen(false)} autoFocus>
                Cerrar
              </button>
            </footer>
          </div>
        </div>
      )}
    </>
  )
}
