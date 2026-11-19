import { useEffect, useMemo, useState } from 'react'
import type { DayListen, StatsPeriod, StatsResult } from '@shared/sections'
import { Icon } from '../components/Icon'
import { TopBar } from '../components/Layout'
import { StateBox, Thumb } from '../components/Section'
import { formatTime, usePlayer } from '../store/player'
import { useUi } from '../store/ui'

const PERIODS: [StatsPeriod, string, string][] = [
  ['week', 'Semana', 'estos 7 días'],
  ['month', 'Mes', 'estos 30 días'],
  ['year', 'Año', 'este año'],
  ['all', 'Siempre', 'desde el principio'],
]
const PREV: Record<StatsPeriod, string> = { week: 'la semana anterior', month: 'el mes anterior', year: 'el año anterior', all: '' }
const DAYS = ['L', 'M', 'X', 'J', 'V', 'S', 'D']
const DAY_NAMES = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo']

/** «41 h 12 min», «35 min». */
function hours(seconds: number): { big: string; small: string } {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  if (h > 0) return { big: `${h.toLocaleString('es')} h`, small: m ? `${m} min` : '' }
  return { big: `${seconds > 0 ? Math.max(1, m) : 0} min`, small: '' }
}

function short(seconds: number): string {
  const h = seconds / 3600
  if (h >= 1) return `${h >= 10 ? Math.round(h) : h.toFixed(1).replace('.', ',')} h`
  return `${Math.max(1, Math.round(seconds / 60))} min`
}

/** Nivel del mapa de calor: 0 nada, 1 un rato, 2 casi una hora, 3 más. */
function level(seconds: number): number {
  if (seconds <= 0) return 0
  if (seconds < 15 * 60) return 1
  if (seconds < 60 * 60) return 2
  return 3
}

function dayLabel(daysAgo: number): string {
  if (daysAgo === 0) return 'Hoy'
  if (daysAgo === 1) return 'Ayer'
  const d = new Date(Date.now() - daysAgo * 86_400_000)
  return d.toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' })
}

export function StatsScreen() {
  const back = useUi((s) => s.back)
  const openArtist = useUi((s) => s.openArtist)
  const openPage = useUi((s) => s.openPage)
  const playTracks = usePlayer((s) => s.playTracks)
  const [period, setPeriod] = useState<StatsPeriod>('month')
  const [stats, setStats] = useState<StatsResult | null>(null)
  const [day, setDay] = useState<number | null>(null)
  const [dayList, setDayList] = useState<DayListen[] | null>(null)

  useEffect(() => {
    let alive = true
    void window.dezzy.history.stats(period).then((s) => alive && setStats(s))
    return () => {
      alive = false
    }
  }, [period])

  useEffect(() => {
    if (day === null) return
    setDayList(null)
    let alive = true
    void window.dezzy.history.day(day).then((l) => alive && setDayList(l))
    return () => {
      alive = false
    }
  }, [day])

  const label = PERIODS.find((p) => p[0] === period)?.[2] ?? ''
  const time = hours(stats?.seconds ?? 0)
  const change = stats && stats.prevSeconds ? Math.round(((stats.seconds - stats.prevSeconds) / stats.prevSeconds) * 100) : null
  const maxDay = Math.max(1, ...(stats?.weekdays ?? [0]))
  const topDay = stats ? stats.weekdays.indexOf(Math.max(...stats.weekdays)) : -1

  // Columnas por semana (lunes arriba); se rellena el principio para que cada día caiga en su fila.
  const cells = useMemo(() => {
    if (!stats) return []
    const first = new Date(Date.now() - (stats.heat.length - 1) * 86_400_000)
    const pad = (first.getDay() + 6) % 7
    return [...new Array<number | null>(pad).fill(null), ...stats.heat]
  }, [stats])

  const empty = stats !== null && stats.since === null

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
            <h1>Estadísticas</h1>
            <p className="hint">En este ordenador, {label}</p>
          </div>
          <span className="grow" />
          <div className="st-periods" role="radiogroup" aria-label="Periodo">
            {PERIODS.map(([id, name]) => (
              <button key={id} role="radio" aria-checked={period === id} className={`chip${period === id ? ' on' : ''}`} onClick={() => setPeriod(id)}>
                {name}
              </button>
            ))}
          </div>
        </div>

        {stats === null && <div className="loading-line" aria-label="Cargando" />}

        {empty && (
          <StateBox icon="insights" title="Aún no hay escuchas">
            Escucha música un rato y aquí verás tu tiempo, tus artistas y tu racha.
          </StateBox>
        )}

        {stats && !empty && (
          <>
            <div className="st-grid">
              <section className="st-card" aria-label="Tiempo escuchado">
                <div className="st-lab">Tiempo escuchado</div>
                <div className="st-num">
                  {time.big} {time.small && <small>{time.small}</small>}
                </div>
                <small className={change === null ? 'muted' : change >= 0 ? 'up' : 'down'}>
                  {change === null
                    ? `${stats.plays.toLocaleString('es')} escuchas`
                    : `${change >= 0 ? '+' : ''}${change} % que ${PREV[period]}`}
                </small>
                <div className="st-bars" role="img" aria-label={`Más escuchas los ${DAY_NAMES[topDay] ?? ''}`}>
                  {stats.weekdays.map((s, i) => (
                    <span key={i} className={i === topDay && s > 0 ? 'on' : undefined} style={{ height: `${Math.max(4, (s / maxDay) * 100)}%` }} title={`${DAY_NAMES[i]}: ${short(s)}`}>
                      <em>{DAYS[i]}</em>
                    </span>
                  ))}
                </div>
              </section>

              <section className="st-card" aria-label="Top artistas">
                <div className="st-lab">Top artistas</div>
                <div className="st-top">
                  {stats.topArtists.map((a, i) => (
                    <button key={a.name} onClick={() => openArtist({ id: null, name: a.name })} title={`Abrir ${a.name}`}>
                      <span className="n">{i + 1}</span>
                      <Thumb src={a.thumbnail} icon="person" round className="st-thumb" />
                      <b>{a.name}</b>
                      <small>{short(a.seconds)}</small>
                    </button>
                  ))}
                  {!stats.topArtists.length && <small className="muted">Nada en este periodo</small>}
                </div>
              </section>

              <section className="st-card" aria-label="Top canciones">
                <div className="st-lab">Top canciones</div>
                <div className="st-top">
                  {stats.topTracks.map((t, i) => (
                    <button key={t.track.videoId ?? i} onClick={() => playTracks(stats.topTracks.map((x) => x.track), i)} title={`Reproducir ${t.track.title}`}>
                      <span className="n">{i + 1}</span>
                      <Thumb src={t.track.thumbnail} className="st-thumb sq" />
                      <b>{t.track.title}</b>
                      <small>{t.plays}</small>
                    </button>
                  ))}
                  {!stats.topTracks.length && <small className="muted">Nada en este periodo</small>}
                </div>
              </section>
            </div>

            <section className="st-card st-year" aria-label="Tu año escuchando">
              <div className="st-yearhead">
                <div className="st-lab grow">Tu año escuchando</div>
                {stats.streak > 0 && (
                  <span className="st-streak">
                    <Icon name="local_fire_department" filled size={18} />
                    Racha de {stats.streak} {stats.streak === 1 ? 'día' : 'días'}
                  </span>
                )}
                <button className="btn text" onClick={() => openPage('timemachine')}>
                  <Icon name="history_toggle_off" /> Máquina del tiempo
                </button>
              </div>
              <div className="st-heat" role="grid" aria-label="Mapa de calor: un cuadro por día">
                {cells.map((s, i) => {
                  if (s === null) return <i key={i} className="pad" aria-hidden="true" />
                  const daysAgo = cells.length - 1 - i
                  return (
                    <button
                      key={i}
                      className={`l${level(s)}${day === daysAgo ? ' sel' : ''}`}
                      title={`${dayLabel(daysAgo)}: ${s ? short(s) : 'nada'}`}
                      aria-label={`${dayLabel(daysAgo)}, ${s ? short(s) : 'sin escuchas'}`}
                      onClick={() => setDay(daysAgo === day ? null : daysAgo)}
                    />
                  )
                })}
              </div>
              <div className="st-legend" aria-hidden="true">
                Menos <i className="l0" /> <i className="l1" /> <i className="l2" /> <i className="l3" /> Más
              </div>

              {day !== null && (
                <div className="st-day">
                  <div className="st-yearhead">
                    <b className="grow">{dayLabel(day)}</b>
                    {dayList && dayList.length > 0 && (
                      <button className="btn tonal" onClick={() => playTracks(dayList.map((d) => d.track), 0)}>
                        <Icon name="play_arrow" filled /> Reproducir
                      </button>
                    )}
                    <button className="icon-btn" aria-label="Cerrar el día" onClick={() => setDay(null)}>
                      <Icon name="close" />
                    </button>
                  </div>
                  {dayList === null && <div className="loading-line" aria-label="Cargando" />}
                  {dayList?.length === 0 && <small className="muted">Ese día no sonó nada.</small>}
                  {dayList?.map((d, i) => (
                    <button key={`${d.at}-${i}`} className="st-dayrow" onClick={() => playTracks(dayList.map((x) => x.track), i)}>
                      <Thumb src={d.track.thumbnail} className="st-thumb sq" />
                      <span className="t">
                        <b>{d.track.title}</b>
                        <small>{d.track.artists}</small>
                      </span>
                      <small className="muted">
                        {new Date(d.at).toLocaleTimeString('es', { hour: 'numeric', minute: '2-digit' })} · {formatTime(d.seconds)}
                      </small>
                    </button>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </>
  )
}
