import { createPortal } from 'react-dom'
import { useEffect, useState, type CSSProperties } from 'react'
import type { ArtistResult, MusicItem, MusicSection } from '@shared/music'
import { Card } from '../components/Card'
import { CanvasVideo } from '../components/Canvas'
import { Icon } from '../components/Icon'
import { StateBox } from '../components/Section'
import { TrackList } from '../components/TrackList'
import { hiRes } from '../lib/art'
import { openItem } from '../lib/open'
import { dominantColor } from '../lib/palette'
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
  const [discoTab, setDiscoTab] = useState<string | null>(null)
  const [tint, setTint] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setData(null)
    setAllSongs(false)
    setDiscoTab(null)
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

  const tintSrc = (data?.ok ? data.thumbnail : null) ?? open?.thumbnail ?? null
  useEffect(() => {
    if (!tintSrc) {
      setTint(null)
      return
    }
    let alive = true
    void dominantColor(tintSrc).then((c) => alive && setTint(c))
    return () => {
      alive = false
    }
  }, [tintSrc])

  if (!open) return null
  const ok = data?.ok ? data : null
  const name = ok?.name || open.name
  const photo = ok?.thumbnail ?? open.thumbnail ?? null
  const songs = ok ? (allSongs ? ok.songs : ok.songs.slice(0, 5)) : []

  const disco = ok ? ok.shelves.filter((s) => DISCO.test(s.title) && s.items.length) : []
  const others = ok ? ok.shelves.filter((s) => !disco.includes(s)) : []
  const discoShelf = disco.find((s) => s.title === discoTab) ?? disco[0] ?? null
  const pick = latestRelease(disco)

  async function toggleFollow() {
    if (!ok || following === null) return
    setBusy(true)
    const done = await window.dezzy.music.follow(ok.id, !following).catch(() => false)
    if (done) setFollowing(!following)
    setBusy(false)
  }

  return (
    <div className="scroll artist artist-a" style={{ '--tint': tint ?? '#5a2a3b' } as CSSProperties}>
      <header className="artist-hero">
        {photo && <img className="artist-photo" src={photo} alt="" referrerPolicy="no-referrer" />}
        {ok?.songs[0] && <CanvasVideo track={ok.songs[0]} quality={480} className="artist-photo" always setting="artistCanvas" />}
        <div className="artist-shade" />
        <button className="icon-btn artist-back" onClick={back} aria-label="Volver" title="Volver">
          <Icon name="arrow_back" />
        </button>
        <div className="artist-info">
          <span className="artist-verified">
            <Icon name="verified" filled size={24} />
            Artista
          </span>
          <h1 className={name.length > 18 ? 'long' : undefined}>{name}</h1>
          {ok?.listeners && <small>{ok.listeners}</small>}
        </div>
      </header>

      <div className="artist-bar">
        <button className="coll-play" disabled={!ok?.songs.length} aria-label={`Reproducir ${name}`} title="Reproducir" onClick={() => ok && playTracks(ok.songs, 0, ok.name)}>
          <Icon name="play_arrow" filled size={34} />
        </button>
        <button
          className="coll-act"
          disabled={!ok?.songs.length}
          aria-label="Reproducir en aleatorio"
          title="Aleatorio"
          onClick={() => ok && playTracks(shuffle(ok.songs), 0, ok.name)}
        >
          <Icon name="shuffle" size={30} />
        </button>
        {following !== null && (
          <button className={`artist-follow${following ? ' on' : ''}`} disabled={busy} onClick={() => void toggleFollow()}>
            {following ? 'Siguiendo' : 'Seguir'}
          </button>
        )}
        <button className="coll-act" disabled={!ok?.songs[0]?.videoId} aria-label="Radio del artista" title="Radio del artista" onClick={() => ok?.songs[0] && playRadio(ok.songs[0])}>
          <Icon name="radio" size={26} />
        </button>
      </div>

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
          <div className={`artist-top${pick || ok.description ? '' : ' solo'}`}>
            {ok.songs.length > 0 && (
              <section className="shelf" aria-label="Populares">
                <div className="shelf-head">
                  <h2>Populares</h2>
                </div>
                <TrackList tracks={songs} numbered showAlbum={false} onPlay={(i) => playTracks(ok.songs, i, ok.name)} />
                {ok.songs.length > 5 && (
                  <button className="artist-more" onClick={() => setAllSongs(!allSongs)}>
                    {allSongs ? 'Ver menos' : 'Ver más'}
                  </button>
                )}
              </section>
            )}
            {(pick || ok.description) && (
              <aside className="artist-side">
                {pick && (
                  <section aria-label="Selección de Dezzy">
                    <div className="shelf-head">
                      <h2>Selección de Dezzy</h2>
                    </div>
                    <button className="artist-pick" onClick={() => openItem(pick)}>
                      <span className="artist-pick-who">
                        {photo && <img src={hiRes(photo, 60)} alt="" referrerPolicy="no-referrer" />}
                        {pickNote(pick)}
                      </span>
                      <span className="artist-pick-main">
                        <span className="artist-pick-cover">
                          {pick.thumbnail ? <img src={hiRes(pick.thumbnail, 240)} alt="" referrerPolicy="no-referrer" /> : <Icon name="album" size={40} />}
                        </span>
                        <span>
                          <b>{pick.title}</b>
                          <small>{pick.subtitle}</small>
                        </span>
                      </span>
                    </button>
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
              </aside>
            )}
          </div>

          {discoShelf && (
            <section className="shelf" aria-label="Discografía">
              <div className="shelf-head">
                <h2>Discografía</h2>
              </div>
              {disco.length > 1 && (
                <div className="artist-chips" role="tablist" aria-label="Tipo de lanzamiento">
                  {disco.map((s) => (
                    <button
                      key={s.title}
                      role="tab"
                      aria-selected={s === discoShelf}
                      className={`chip${s === discoShelf ? ' on' : ''}`}
                      onClick={() => setDiscoTab(s.title)}
                    >
                      {s.title}
                    </button>
                  ))}
                </div>
              )}
              <div className="cards">
                {discoShelf.items.map((item) => (
                  <Card key={item.id} item={item} icon="album" />
                ))}
              </div>
            </section>
          )}

          {others.map((shelf, i) => (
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

      {bioOpen && ok && createPortal(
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
      , document.body)}
    </div>
  )
}

/** Estanterías que forman la discografía (álbumes, sencillos, EP). */
const DISCO = /álbum|album|sencillo|single|\bEP\b/i

function yearOf(item: MusicItem): number {
  const m = item.subtitle.match(/\b(19|20)\d{2}\b/)
  return m ? Number(m[0]) : 0
}

/** El lanzamiento más reciente de la discografía (o el primero si no hay años). */
function latestRelease(shelves: MusicSection[]): MusicItem | null {
  const all = shelves.flatMap((s) => s.items)
  if (!all.length) return null
  return all.reduce((best, item) => (yearOf(item) > yearOf(best) ? item : best), all[0]!)
}

function pickNote(item: MusicItem): string {
  const y = yearOf(item)
  if (y >= new Date().getFullYear()) return 'Último lanzamiento · este año'
  return y ? `Último lanzamiento · ${y}` : 'Último lanzamiento'
}

function shuffle<T>(list: T[]): T[] {
  const out = [...list]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[out[i], out[j]] = [out[j]!, out[i]!]
  }
  return out
}
