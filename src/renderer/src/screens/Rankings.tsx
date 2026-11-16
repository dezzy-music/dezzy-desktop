import { useEffect, useMemo, useState } from 'react'
import type { Track } from '@shared/music'
import { GLOBAL, countryName, type ChartEntry, type PlayCount, type SongStatsResult } from '@shared/sections'
import { CountryChip, Movement, defaultCountry, useChart } from '../components/Charts'
import { Icon } from '../components/Icon'
import { TopBar } from '../components/Layout'
import { Flag, StateBox, Tabs, Thumb, timeAgo } from '../components/Section'
import { formatTime, usePlayer } from '../store/player'
import { useUi } from '../store/ui'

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
  const showOnMap = useUi((s) => s.showOnMap)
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

  const tracks = entries.map((e) => e.track)
  const top = chart?.ok ? chart.entries[0]?.track : null
  const current = selected ?? entries[0]?.track ?? null

  return (
    <>
      <TopBar />
      <div className="scroll">
        <div className="sec-head">
          <h1>Rankings</h1>
          {tab !== 'global' && tab !== 'mine' && <CountryChip value={country} onChange={setCountry} includeGlobal={false} />}
          <label className="field" style={{ width: 280 }}>
            <Icon name="search" size={20} />
            <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Buscar en el ranking" aria-label="Buscar en el ranking" />
          </label>
        </div>

        <Tabs tabs={TABS} value={tab} onChange={(t) => { setTab(t); setSelected(null) }} label="Rankings" />

        {tab === 'mine' ? (
          <MySongs mine={mine} chart={chart?.ok ? chart.entries : []} code={code} onPlay={(i) => playTracks(mine.map((p) => p.track), i)} />
        ) : chart === null ? (
          <div className="loading-line" aria-label="Cargando" />
        ) : !chart.ok ? (
          <StateBox icon="cloud_off" title="No he podido cargar el ranking" action={<button className="btn tonal" onClick={reload}>Reintentar</button>}>
            {chart.message}
          </StateBox>
        ) : (
          <div className="rk-layout">
            <div style={{ minWidth: 0 }}>
              <div className="rk-cover">
                <Thumb src={top?.thumbnail} icon="leaderboard" />
                <div>
                  <span className="tag">
                    {tab === 'trending' ? 'Tendencias' : code === GLOBAL ? 'Top mundial' : 'Top por país'} · actualizado {timeAgo(chart.updatedAt)}
                  </span>
                  <h5>
                    {tab === 'trending' ? 'Lo que más sube' : 'Top'} {code === GLOBAL ? 'mundial' : countryName(code)}
                  </h5>
                  <span className="muted">{chart.entries.length} canciones · se actualiza cada día</span>
                  <div className="row">
                    <button className="btn filled" onClick={() => playTracks(tracks, 0)} disabled={!tracks.length}>
                      <Icon name="play_arrow" filled /> Reproducir
                    </button>
                    {code !== GLOBAL && (
                      <button className="btn tonal" onClick={() => showOnMap(code)}>
                        <Icon name="public" /> Ver en el mapa
                      </button>
                    )}
                    <button className="iconbtn" onClick={reload} aria-label="Actualizar">
                      <Icon name="refresh" />
                    </button>
                  </div>
                </div>
              </div>

              {entries.length === 0 ? (
                <StateBox icon="search_off" title="Nada coincide" />
              ) : (
                <table className="rktable">
                  <thead>
                    <tr>
                      <th style={{ textAlign: 'right' }}>#</th>
                      <th />
                      <th>Canción</th>
                      <th>Puesto anterior</th>
                      <th>Duración</th>
                    </tr>
                  </thead>
                  <tbody>
                    {entries.map((e, i) => (
                      <tr
                        key={`${e.rank}-${e.track.videoId}`}
                        className={current && sameSong(current, e.track) ? 'hl' : undefined}
                        onClick={() => setSelected(e.track)}
                        onDoubleClick={() => playTracks(tracks, i)}
                        tabIndex={0}
                        onKeyDown={(k) => k.key === 'Enter' && playTracks(tracks, i)}
                        aria-label={`Puesto ${e.rank}: ${e.track.title}, ${e.track.artists}. Intro para reproducir`}
                      >
                        <td className="pos">{e.rank}</td>
                        <td className="mv"><Movement entry={e} /></td>
                        <td>
                          <div className="ti">
                            <Thumb src={e.track.thumbnail} />
                            <span style={{ minWidth: 0 }}>
                              <b>{e.track.title}</b>
                              <small>{e.track.artists}</small>
                            </span>
                          </div>
                        </td>
                        <td className="num">{e.previous ?? '—'}</td>
                        <td className="num">{e.track.duration ? formatTime(e.track.duration) : ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            {current && <SongPanel track={current} onPlay={() => playTracks([current], 0)} onMap={showOnMap} />}
          </div>
        )}
      </div>
    </>
  )
}

/** Panel lateral: estadísticas reales de la canción en los tops (como `SongChartStats` del móvil). */
function SongPanel({ track, onPlay, onMap }: { track: Track; onPlay(): void; onMap(code: string): void }) {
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
  const firstCountry = now[0]?.[0] ?? ok?.countries[0]?.code ?? null

  return (
    <aside className="surface rk-side" aria-label="Estadísticas de la canción">
      <Thumb src={track.thumbnail} className="rk-art" />
      <div>
        <b style={{ fontSize: 18, fontWeight: 500 }}>{track.title}</b>
        <div className="muted">{track.artists}</div>
      </div>
      {stats === null && <div className="loading-line" aria-label="Cargando estadísticas" />}
      {stats && stats.kind !== 'ok' && (
        <p className="muted" style={{ fontSize: 13 }}>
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
          <div className="rk-stats">
            <div>
              <small>Reproducciones</small>
              <span className="big">{nf.format(total)}</span>
            </div>
            <div>
              <small>Países en el top</small>
              <span className="big">{ok.countries.length}</span>
            </div>
            {Number.isFinite(best) && best > 0 && (
              <div>
                <small>Mejor puesto</small>
                <span className="big">#{best}</span>
              </div>
            )}
            {ok.label && (
              <div>
                <small>Sello</small>
                <span style={{ fontSize: 13 }}>{ok.label}</span>
              </div>
            )}
          </div>
          {now.length > 0 && (
            <>
              <h6>Dónde está en el top ahora</h6>
              <div className="rk-where">
                {now.map(([code, pos]) => (
                  <div key={code}>
                    <Flag code={code} /> {countryName(code)} <b>#{pos}</b>
                  </div>
                ))}
              </div>
            </>
          )}
        </>
      )}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button className="btn filled" onClick={onPlay}>
          <Icon name="play_arrow" filled /> Escuchar
        </button>
        {firstCountry && firstCountry !== GLOBAL && (
          <button className="btn tonal" onClick={() => onMap(firstCountry)}>
            <Icon name="public" /> Ver en el mapa
          </button>
        )}
      </div>
    </aside>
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
    <table className="rktable">
      <thead>
        <tr>
          <th style={{ textAlign: 'right' }}>#</th>
          <th>Canción</th>
          <th>Escuchas</th>
          <th>En el top {code === GLOBAL ? 'mundial' : countryName(code)}</th>
        </tr>
      </thead>
      <tbody>
        {mine.map((p, i) => {
          const inChart = chart.find((e) => sameSong(e.track, p.track))
          return (
            <tr key={p.track.videoId ?? i} onClick={() => onPlay(i)} tabIndex={0} onKeyDown={(k) => k.key === 'Enter' && onPlay(i)}>
              <td className="pos">{i + 1}</td>
              <td>
                <div className="ti">
                  <Thumb src={p.track.thumbnail} />
                  <span style={{ minWidth: 0 }}>
                    <b>{p.track.title}</b>
                    <small>{p.track.artists}</small>
                  </span>
                </div>
              </td>
              <td className="num">{p.plays}</td>
              <td className="num">{inChart ? `#${inChart.rank}` : '—'}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}
