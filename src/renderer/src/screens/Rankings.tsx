import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import type { Track } from '@shared/music'
import { GLOBAL, countryName, type ChartEntry, type PlayCount, type SongStatsResult } from '@shared/sections'
import { CountryChip, defaultCountry, useChart } from '../components/Charts'
import { Icon } from '../components/Icon'
import { Flag, StateBox, Thumb, timeAgo } from '../components/Section'
import { formatTime, usePlayer } from '../store/player'
import { useUi } from '../store/ui'
import { Change } from './Map'

type Tab = 'global' | 'country' | 'trending' | 'mine'

const TABS: { id: Tab; label: string }[] = [
  { id: 'global', label: 'Top mundial' },
  { id: 'country', label: 'Top por país' },
  { id: 'trending', label: 'Tendencias' },
  { id: 'mine', label: 'Tus canciones' },
]

const nf = new Intl.NumberFormat('es', { notation: 'compact', maximumFractionDigits: 1 })

function sameSong(a: Track, b: Track): boolean {
  if (a.videoId && a.videoId === b.videoId) return true
  return a.title.toLowerCase() === b.title.toLowerCase() && a.artists.toLowerCase().split(',')[0] === b.artists.toLowerCase().split(',')[0]
}

export function RankingsScreen() {
  const playTracks = usePlayer((s) => s.playTracks)
  const toggleShuffle = usePlayer((s) => s.toggleShuffle)
  const showOnMap = useUi((s) => s.showOnMap)
  const openPlaylistDialog = useUi((s) => s.openPlaylistDialog)
  const [tab, setTab] = useState<Tab>('global')
  const [country, setCountry] = useState(defaultCountry)
  const [filter, setFilter] = useState('')
  const [selected, setSelected] = useState<Track | null>(null)
  const [mine, setMine] = useState<PlayCount[]>([])
  const code = tab === 'global' ? GLOBAL : country
  const { chart, reload } = useChart(code)

  useEffect(() => {
    void window.dezzy.history.top(50).then(setMine)
  }, [])

  const entries = useMemo<ChartEntry[]>(() => {
    if (!chart?.ok) return []
    let list = chart.entries
    if (tab === 'trending') {
      // Lo que más sube y lo nuevo, igual que «Tendencias» en el móvil.
      list = list
        .filter((e) => e.previous === null || e.previous > e.rank)
        .sort((a, b) => (b.previous ?? 101) - b.rank - ((a.previous ?? 101) - a.rank))
    }
    const q = filter.trim().toLowerCase()
    return q ? list.filter((e) => `${e.track.title} ${e.track.artists}`.toLowerCase().includes(q)) : list
  }, [chart, tab, filter])

  const tracks = tab === 'mine' ? mine.map((p) => p.track) : entries.map((e) => e.track)
  const place = code === GLOBAL ? 'mundial' : countryName(code)
  const title = tab === 'mine' ? 'Tus canciones' : tab === 'trending' ? `Tendencias ${code === GLOBAL ? '' : countryName(code)}`.trim() : `Top ${place}`
  const label = `Rankings · ${title}`
  const meta =
    tab === 'mine'
      ? [`${mine.length} canciones`, 'lo que más escuchas en este ordenador']
      : chart?.ok
        ? [`${tab === 'trending' ? entries.length : chart.entries.length} canciones`, `actualizado ${timeAgo(chart.updatedAt)}`, 'se actualiza cada día']
        : ['Cargando…']

  return (
    <div className="coll-scroll scroll rk-a" style={{ '--tint': '#c7404c' } as CSSProperties}>
      <div className="coll-hero">
        <header className="collection-head">
          <span className="collection-cover rk-a-cover">
            <b>{tab === 'mine' ? 'Tú' : tab === 'trending' ? 'Sube' : 'Top 50'}</b>
            <small>
              {code !== GLOBAL && tab !== 'mine' && <Flag code={code} />} {tab === 'mine' ? 'Tus escuchas' : code === GLOBAL ? 'Mundial' : countryName(code)}
            </small>
          </span>
          <div className="collection-info">
            <span className="tag">{tab === 'mine' ? 'Tu ranking' : 'Ranking público'}</span>
            <h1>{title}</h1>
            <small>{meta.join(' • ')}</small>
          </div>
        </header>
      </div>

      <div className="coll-body">
        <div className="coll-actions rk-actions">
          <button className="coll-play" disabled={!tracks.length} aria-label="Reproducir" title="Reproducir" onClick={() => playTracks(tracks, 0, label)}>
            <Icon name="play_arrow" filled size={32} />
          </button>
          <button
            className="coll-act"
            disabled={!tracks.length}
            aria-label="Reproducir en aleatorio"
            title="Aleatorio"
            onClick={() => {
              playTracks(tracks, Math.floor(Math.random() * tracks.length), label)
              toggleShuffle()
            }}
          >
            <Icon name="shuffle" size={30} />
          </button>
          <button className="coll-act" disabled={!tracks.length} aria-label="Guardar como playlist" title="Guardar como playlist" onClick={() => openPlaylistDialog(tracks, `${title} · ${tracks.length} canciones`, title)}>
            <Icon name="playlist_add" size={30} />
          </button>
          {code !== GLOBAL && tab !== 'mine' && (
            <button className="coll-act" aria-label="Ver en el mapa" title="Ver en el mapa" onClick={() => showOnMap(code)}>
              <Icon name="public" size={28} />
            </button>
          )}
          {(tab === 'country' || tab === 'trending') && <CountryChip value={country} onChange={setCountry} includeGlobal={tab === 'trending'} />}
          <span className="grow" />
          <div className="rk-tabs" role="radiogroup" aria-label="Qué ranking ver">
            {TABS.map((t) => (
              <button
                key={t.id}
                role="radio"
                aria-checked={tab === t.id}
                className={`chip${tab === t.id ? ' on' : ''}`}
                onClick={() => {
                  setTab(t.id)
                  setSelected(null)
                }}
              >
                {t.label}
              </button>
            ))}
          </div>
          {tab !== 'mine' && (
            <label className="rk-search" title="Buscar en el ranking">
              <Icon name="search" size={20} />
              <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Buscar" aria-label="Buscar en el ranking" />
            </label>
          )}
        </div>

        {tab === 'mine' ? (
          <MySongs mine={mine} chart={chart?.ok ? chart.entries : []} code={code} onPlay={(i) => playTracks(tracks, i, label)} />
        ) : chart === null ? (
          <div className="loading-line" aria-label="Cargando" />
        ) : !chart.ok ? (
          <StateBox icon="cloud_off" title="No he podido cargar el ranking" action={<button className="btn tonal" onClick={reload}>Reintentar</button>}>
            {chart.message}
          </StateBox>
        ) : entries.length === 0 ? (
          <StateBox icon="search_off" title="Nada coincide" />
        ) : (
          <div className="rk-table" role="table" aria-label={title}>
            <div className="rk-row rk-head" role="row">
              <span>#</span>
              <span />
              <span>Título</span>
              <span>Puesto anterior</span>
              <span>
                <Icon name="schedule" size={18} />
              </span>
            </div>
            {entries.map((e, i) => {
              const open = selected !== null && sameSong(selected, e.track)
              return (
                <div key={`${e.rank}-${e.track.videoId ?? e.track.title}`} className={open ? 'rk-open' : undefined}>
                  <div
                    className={`rk-row${open ? ' sel' : ''}`}
                    role="row"
                    tabIndex={0}
                    aria-expanded={open}
                    onClick={() => setSelected(open ? null : e.track)}
                    onDoubleClick={() => playTracks(tracks, i, label)}
                    onKeyDown={(k) => k.key === 'Enter' && playTracks(tracks, i, label)}
                    aria-label={`Puesto ${e.rank}: ${e.track.title}, ${e.track.artists}. Clic para ver sus datos, doble clic o Intro para reproducir`}
                  >
                    <span className="rk-n">
                      <em>{e.rank}</em>
                      <button
                        className="rk-n-play"
                        aria-label={`Reproducir ${e.track.title}`}
                        onClick={(ev) => {
                          ev.stopPropagation()
                          playTracks(tracks, i, label)
                        }}
                      >
                        <Icon name="play_arrow" filled size={20} />
                      </button>
                    </span>
                    <Change rank={e.rank} previous={e.previous} />
                    <span className="dl-title">
                      <Thumb src={e.track.thumbnail} />
                      <span>
                        <b>{e.track.title}</b>
                        <small>{e.track.artists}</small>
                      </span>
                    </span>
                    <span className="rk-num">{e.previous ?? '—'}</span>
                    <span className="rk-num">{e.track.duration ? formatTime(e.track.duration) : ''}</span>
                  </div>
                  {open && <SongStrip track={e.track} onMap={showOnMap} />}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

/** Franja bajo la fila elegida: estadísticas reales de la canción en los tops (como `SongChartStats` del móvil). */
function SongStrip({ track, onMap }: { track: Track; onMap(code: string): void }) {
  const [stats, setStats] = useState<SongStatsResult | null>(null)
  useEffect(() => {
    let cancelled = false
    setStats(null)
    void window.dezzy.charts.songStats(track.title, track.artists).then((r) => {
      if (!cancelled) setStats(r)
    })
    return () => {
      cancelled = true
    }
  }, [track.title, track.artists])

  const ok = stats?.kind === 'ok' ? stats.stats : null
  const total = ok ? ok.countries.reduce((n, c) => n + c.totalStreams, 0) : 0
  const now = ok?.today?.positions.slice().sort((a, b) => a[1] - b[1]).slice(0, 6) ?? []
  const best = ok ? Math.min(...ok.countries.map((c) => c.peak).filter((p) => p > 0)) : 0

  return (
    <div className="rk-strip" aria-label="Estadísticas de la canción">
      {stats === null && <div className="loading-line" aria-label="Cargando estadísticas" />}
      {stats && stats.kind !== 'ok' && (
        <p className="muted">
          {stats.kind === 'never-charted'
            ? 'Esta canción todavía no ha entrado en ningún top.'
            : stats.kind === 'not-found'
              ? 'No encuentro las estadísticas de esta canción.'
              : stats.kind === 'no-session'
                ? 'Vincula tu móvil para ver las estadísticas.'
                : 'No he podido cargar las estadísticas.'}
        </p>
      )}
      {ok && (
        <>
          <div className="rk-stat">
            <small>Reproducciones</small>
            <b>{nf.format(total)}</b>
          </div>
          {Number.isFinite(best) && best > 0 && (
            <div className="rk-stat">
              <small>Mejor puesto</small>
              <b>#{best}</b>
            </div>
          )}
          <div className="rk-stat">
            <small>En el top de</small>
            <b>
              {ok.countries.length} {ok.countries.length === 1 ? 'país' : 'países'}
            </b>
          </div>
          {ok.label && (
            <div className="rk-stat">
              <small>Sello</small>
              <b className="rk-label">{ok.label}</b>
            </div>
          )}
          {now.length > 0 && (
            <div className="rk-strip-where">
              {now.map(([c, pos]) => (
                <button key={c} className="chip" onClick={() => c !== GLOBAL && onMap(c)} title={c === GLOBAL ? undefined : `Ver ${countryName(c)} en el mapa`}>
                  <Flag code={c} /> {countryName(c)} <b>#{pos}</b>
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}

/** Lo que más escuchas y si está en el top del país elegido. */
function MySongs({ mine, chart, code, onPlay }: { mine: PlayCount[]; chart: ChartEntry[]; code: string; onPlay(i: number): void }) {
  if (!mine.length)
    return (
      <StateBox icon="headphones" title="Aún no tienes canciones">
        Escucha música en este ordenador y verás aquí tu propio ranking.
      </StateBox>
    )
  return (
    <div className="rk-table rk-mine" role="table" aria-label="Tus canciones">
      <div className="rk-row rk-head" role="row">
        <span>#</span>
        <span>Título</span>
        <span>Escuchas</span>
        <span>En el top {code === GLOBAL ? 'mundial' : countryName(code)}</span>
      </div>
      {mine.map((p, i) => {
        const inChart = chart.find((e) => sameSong(e.track, p.track))
        return (
          <div key={p.track.videoId ?? i} className="rk-row" role="row" tabIndex={0} onClick={() => onPlay(i)} onKeyDown={(k) => k.key === 'Enter' && onPlay(i)}>
            <span className="rk-n">
              <em>{i + 1}</em>
            </span>
            <span className="dl-title">
              <Thumb src={p.track.thumbnail} />
              <span>
                <b>{p.track.title}</b>
                <small>{p.track.artists}</small>
              </span>
            </span>
            <span className="rk-num">{p.plays}</span>
            <span className="rk-num">{inChart ? `#${inChart.rank}` : '—'}</span>
          </div>
        )
      })}
    </div>
  )
}
