import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import type { TimeTrip } from '@shared/sections'
import { Icon } from '../components/Icon'
import { StateBox } from '../components/Section'
import { hiRes } from '../lib/art'
import { usePlayer } from '../store/player'
import { useUi } from '../store/ui'

const NOW = new Date().getFullYear()
const FIRST = 1960

/** Eras por década, las mismas que en Android. */
const ERAS: [number, string, string][] = [
  [1970, 'Vinilo', 'Disco, funk y rock en vinilo'],
  [1980, 'Neón', 'Neon synthwave y electropop'],
  [1990, 'CD', 'Grunge, CD y eurodance'],
  [2000, 'iPod', 'La era del iPod y Winamp'],
  [2010, 'Streaming', 'Streaming y pantallas de cristal'],
  [2020, 'Holograma', 'IA, wearables y sonido holográfico'],
]

function eraOf(year: number): [number, string, string] {
  return [...ERAS].reverse().find(([d]) => year >= d) ?? [1960, 'Radio', 'Radio, twist y los primeros vinilos']
}

/** Hasta cuántas fotos se ven antes de «Ver todas». */
const POLAROIDS = 12

export function TimeMachineScreen() {
  const openPlaylistDialog = useUi((s) => s.openPlaylistDialog)
  const playTracks = usePlayer((s) => s.playTracks)
  const source = usePlayer((s) => s.source)
  const playing = usePlayer((s) => s.status === 'playing')
  const [year, setYear] = useState(NOW - 8)
  const [typed, setTyped] = useState('')
  const [trip, setTrip] = useState<TimeTrip | null>(null)
  const [loading, setLoading] = useState(false)
  const [all, setAll] = useState(false)
  const wheelLock = useRef(0)

  useEffect(() => {
    let alive = true
    setLoading(true)
    setAll(false)
    void window.dezzy.history
      .timeMachine(year)
      .then((t) => alive && setTrip(t))
      .catch(() => alive && setTrip({ year, tracks: [], mine: 0 }))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [year])

  const go = (e: FormEvent) => {
    e.preventDefault()
    const y = Number(typed)
    if (Number.isInteger(y) && y >= FIRST && y <= NOW) {
      setYear(y)
      setTyped('')
    }
  }

  const step = (d: number) => setYear((y) => Math.max(FIRST, Math.min(NOW, y + d)))

  const [, eraName, eraText] = eraOf(year)
  const ready = trip?.year === year
  const tracks = ready ? trip.tracks : []
  const mine = ready ? trip.mine : 0
  const label = `Sonaba en ${year}`
  const spinning = playing && source === label
  const cover = tracks.find((t) => t.thumbnail)?.thumbnail ?? null
  const decade = Math.floor(Math.max(1960, Math.min(2020, year)) / 10) * 10
  const shown = all ? tracks : tracks.slice(0, POLAROIDS)

  return (
    <div className={`scroll tm-c era-${decade}`}>
      <div className="tm-stage">
        <div className="tm-deck">
          <div className={`tm-vinyl${spinning ? ' spin' : ''}`} aria-hidden="true">
            <span className="tm-label">
              {cover && <img src={hiRes(cover, 240)} alt="" referrerPolicy="no-referrer" />}
              <span className="tm-label-text">
                <b>{year}</b>
                <small>{eraName} · {tracks.length ? `${tracks.length} canciones` : '…'}</small>
              </span>
            </span>
          </div>
          <span className={`tm-arm${spinning ? ' on' : ''}`} aria-hidden="true" />
        </div>

        <div
          className="tm-wheel"
          role="radiogroup"
          aria-label="Año"
          onWheel={(e) => {
            const now = Date.now()
            if (now - wheelLock.current < 120) return
            wheelLock.current = now
            step(e.deltaY > 0 ? 1 : -1)
          }}
        >
          <button className="icon-btn" aria-label="Año anterior" disabled={year <= FIRST} onClick={() => step(-1)}>
            <Icon name="expand_less" />
          </button>
          {[-2, -1, 0, 1, 2].map((d) => {
            const y = year + d
            if (y < FIRST || y > NOW) return <span key={d} className="tm-y gap" aria-hidden="true" />
            return (
              <button key={d} role="radio" aria-checked={d === 0} className={`tm-y d${Math.abs(d)}`} onClick={() => setYear(y)}>
                {y}
              </button>
            )
          })}
          <button className="icon-btn" aria-label="Año siguiente" disabled={year >= NOW} onClick={() => step(1)}>
            <Icon name="expand_more" />
          </button>
          <form className="tm-type" onSubmit={go}>
            <input
              inputMode="numeric"
              placeholder="Año"
              aria-label={`Escribe un año entre ${FIRST} y ${NOW}`}
              maxLength={4}
              value={typed}
              onChange={(e) => setTyped(e.target.value.replace(/\D/g, ''))}
            />
          </form>
        </div>

        <div className="tm-side">
          <div className="tm-side-head">
            <h1>Lo que sonaba en {year}</h1>
            {mine > 0 && (
              <span className="tm-badge">
                <Icon name="star" filled size={16} /> {mine} {mine === 1 ? 'tuya' : 'tuyas'}
              </span>
            )}
          </div>
          <p className="tm-era-text">{eraText}</p>

          {loading && !tracks.length && <div className="loading-line" aria-label="Cargando" />}
          {!loading && !tracks.length && (
            <StateBox icon="cloud_off" title="No encontré música de ese año">
              Comprueba tu conexión o prueba con otro año.
            </StateBox>
          )}

          {tracks.length > 0 && (
            <>
              <div className="tm-polaroids">
                {shown.map((t, i) => (
                  <button
                    key={`${t.videoId ?? t.title}-${i}`}
                    className="tm-polaroid"
                    style={{ '--r': `${TILT[i % TILT.length]}deg` } as CSSProperties}
                    onClick={() => playTracks(tracks, i, label)}
                    title={`Reproducir ${t.title}`}
                  >
                    <span className="tm-photo">
                      {t.thumbnail ? <img src={hiRes(t.thumbnail, 240)} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <Icon name="music_note" size={36} />}
                    </span>
                    <b>{t.title}</b>
                    <small>
                      {t.artists}
                      {i < mine && <em> ★ tuya</em>}
                    </small>
                  </button>
                ))}
              </div>
              <div className="tm-actions">
                <button className="coll-play" aria-label={`Poner el disco de ${year}`} title="Reproducir" onClick={() => playTracks(tracks, 0, label)}>
                  <Icon name="play_arrow" filled size={32} />
                </button>
                <b className="tm-actions-label">Poner el disco de {year}</b>
                <span className="grow" />
                {tracks.length > POLAROIDS && (
                  <button className="lib-tool" onClick={() => setAll(!all)}>
                    {all ? 'Ver menos' : `Ver las ${tracks.length}`}
                  </button>
                )}
                <button className="lib-tool" onClick={() => openPlaylistDialog(tracks, `Lo que sonaba en ${year} · ${tracks.length} canciones`, label)}>
                  <Icon name="playlist_add" size={20} /> Guardar lista
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

/** Inclinación de cada foto, para que no queden en fila perfecta. */
const TILT = [-3, 2, -1, 3, -2, 1, 2, -3, 1, -1, 3, -2]
