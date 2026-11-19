import { useEffect, useState, type FormEvent } from 'react'
import type { TimeTrip } from '@shared/sections'
import { Icon } from '../components/Icon'
import { TopBar } from '../components/Layout'
import { StateBox } from '../components/Section'
import { TrackList } from '../components/TrackList'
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

/** Años de la línea: el elegido en el centro, de dos en dos. */
function line(year: number): number[] {
  return [-8, -6, -4, -2, 0, 2, 4, 6, 8].map((d) => year + d).filter((y) => y >= FIRST && y <= NOW)
}

export function TimeMachineScreen() {
  const back = useUi((s) => s.back)
  const openPlaylistDialog = useUi((s) => s.openPlaylistDialog)
  const playTracks = usePlayer((s) => s.playTracks)
  const [year, setYear] = useState(NOW - 8)
  const [typed, setTyped] = useState('')
  const [trip, setTrip] = useState<TimeTrip | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    let alive = true
    setLoading(true)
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

  const [, eraName, eraText] = eraOf(year)
  const tracks = trip?.year === year ? trip.tracks : []
  const years = line(year)

  return (
    <>
      <TopBar>
        <button className="icon-btn" onClick={back} aria-label="Volver">
          <Icon name="arrow_back" />
        </button>
      </TopBar>
      <div className="scroll">
        <div className="hello hello-row">
          <div>
            <h1>Máquina del tiempo</h1>
            <p className="hint">Elige un año en la línea o escríbelo</p>
          </div>
          <span className="grow" />
          <form className="field tm-field" onSubmit={go}>
            <Icon name="calendar_month" />
            <input
              inputMode="numeric"
              placeholder="Año"
              aria-label={`Año entre ${FIRST} y ${NOW}`}
              maxLength={4}
              value={typed}
              onChange={(e) => setTyped(e.target.value.replace(/\D/g, ''))}
            />
          </form>
        </div>

        <div className="tm-line" role="radiogroup" aria-label="Año">
          <button className="icon-btn" aria-label="Años anteriores" disabled={year <= FIRST} onClick={() => setYear(Math.max(FIRST, year - 1))}>
            <Icon name="chevron_left" />
          </button>
          {years.map((y) => (
            <button key={y} role="radio" aria-checked={y === year} className={y === year ? 'on' : undefined} onClick={() => setYear(y)}>
              {y}
            </button>
          ))}
          <button className="icon-btn" aria-label="Años siguientes" disabled={year >= NOW} onClick={() => setYear(Math.min(NOW, year + 1))}>
            <Icon name="chevron_right" />
          </button>
        </div>

        <div className="tm-grid">
          <div className={`tm-hero era-${Math.floor(Math.max(1960, Math.min(2020, year)) / 10) * 10}`}>
            <span className="tm-era">{eraName}</span>
            <h2>{year}</h2>
            <p>{eraText}</p>
            {trip?.year === year && trip.mine > 0 && <p className="tm-mine">Lo tuyo de ese año va primero ({trip.mine})</p>}
            <div className="tm-actions">
              <button className="btn filled" disabled={!tracks.length} onClick={() => playTracks(tracks, 0)}>
                <Icon name="play_arrow" filled /> Viajar a {year}
              </button>
              <button className="btn tonal" disabled={!tracks.length} onClick={() => openPlaylistDialog(tracks, `Lo que sonaba en ${year} · ${tracks.length} canciones`, `Sonaba en ${year}`)}>
                <Icon name="playlist_add" /> Guardar lista
              </button>
            </div>
          </div>
          <div className="tm-list surface">
            {loading && !tracks.length && <div className="loading-line" aria-label="Cargando" />}
            {!loading && !tracks.length && (
              <StateBox icon="cloud_off" title="No encontré música de ese año">
                Comprueba tu conexión o prueba con otro año.
              </StateBox>
            )}
            {tracks.length > 0 && <TrackList tracks={tracks} onPlay={(i) => playTracks(tracks, i)} showAlbum={false} />}
          </div>
        </div>
      </div>
    </>
  )
}
