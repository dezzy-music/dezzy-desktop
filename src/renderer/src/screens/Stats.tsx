import { useEffect, useMemo, useState } from 'react'
import type { DayListen, StatsPeriod, StatsResult } from '@shared/sections'
import { Icon } from '../components/Icon'
import { hiRes } from '../lib/art'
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
  const diff = stats && stats.prevSeconds !== null ? stats.seconds - stats.prevSeconds : null
  const maxDay = Math.max(1, ...(stats?.weekdays ?? [0]))
  const topDay = stats ? stats.weekdays.indexOf(Math.max(...stats.weekdays)) : -1
  const perDay = stats ? stats.seconds / periodDays(period, stats.since) : 0
  const best = stats ? Math.max(stats.streak, longestStreak(stats.heat)) : 0
  const star = stats?.topArtists[0] ?? null
  const share = star && stats?.seconds ? Math.round((star.seconds / stats.seconds) * 100) : 0

  // Columnas por semana (lunes arriba); se rellena el principio para que cada día caiga en su fila.
  const cells = useMemo(() => {
    if (!stats) return []
    const first = new Date(Date.now() - (stats.heat.length - 1) * 86_400_000)
    const pad = (first.getDay() + 6) % 7
    return [...new Array<number | null>(pad).fill(null), ...stats.heat]
  }, [stats])

  const empty = stats !== null && stats.since === null

  return (
    <div className="scroll st-b">
      <header className="st-head">
        <h1>Estadísticas</h1>
        <div className="st-periods" role="radiogroup" aria-label="Periodo">
          {PERIODS.map(([id, name]) => (
            <button key={id} role="radio" aria-checked={period === id} className={`chip${period === id ? ' on' : ''}`} onClick={() => setPeriod(id)}>
              {name}
            </button>
          ))}
        </div>
        <span className="grow" />
        <button className="lib-tool" onClick={() => openPage('timemachine')}>
          <Icon name="history_toggle_off" size={20} /> Máquina del tiempo
        </button>
      </header>
      <p className="st-sub">En este ordenador, {label}</p>

      {stats === null && <div className="loading-line" aria-label="Cargando" />}

      {empty && (
        <StateBox icon="insights" title="Aún no hay escuchas">
          Escucha música un rato y aquí verás tu tiempo, tus artistas y tu racha.
        </StateBox>
      )}

      {stats && !empty && (
        <div className="st-bento">
          <section className="st-tile st-kpi" aria-label="Tiempo escuchado">
            <h2>Tiempo</h2>
            <b>
              {time.big}
              {time.small && <small> {time.small}</small>}
            </b>
            <span>{perDay > 0 ? `${short(perDay)} al día` : 'Nada todavía'}</span>
          </section>
          <section className="st-tile st-kpi" aria-label="Escuchas">
            <h2>Escuchas</h2>
            <b>{stats.plays.toLocaleString('es')}</b>
            <span>{stats.topTracks.length ? `Tu nº 1: ${stats.topTracks[0]!.track.title}` : label}</span>
          </section>
          <section className="st-tile st-kpi" aria-label="Racha">
            <h2>Racha</h2>
            <b>
              {stats.streak} {stats.streak === 1 ? 'día' : 'días'}
              {stats.streak > 0 && <Icon name="local_fire_department" filled size={28} className="st-fire" />}
            </b>
            <span>{best > stats.streak ? `Récord: ${best} días` : stats.streak > 1 ? '¡Es tu récord!' : 'Escucha mañana para seguir'}</span>
          </section>
          <section className="st-tile st-kpi" aria-label={period === 'all' ? 'Desde' : 'Frente al periodo anterior'}>
            {period === 'all' || change === null ? (
              <>
                <h2>{period === 'all' ? 'Desde' : 'Frente al anterior'}</h2>
                <b className="st-since">{period === 'all' && stats.since ? new Date(stats.since).toLocaleDateString('es', { month: 'short', year: 'numeric' }) : '—'}</b>
                <span>{period === 'all' ? 'Tu primera escucha aquí' : `Nada en ${PREV[period]}`}</span>
              </>
            ) : (
              <>
                <h2>Frente a {PREV[period]}</h2>
                <b className={change >= 0 ? 'up' : 'down'}>
                  {change >= 0 ? '+' : ''}
                  {change} %
                </b>
                <span>{diff !== null && `${diff >= 0 ? '+' : '−'}${short(Math.abs(diff))}`}</span>
              </>
            )}
          </section>

          <section className="st-tile st-star" aria-label="Tu artista nº 1">
            {star?.thumbnail && <img src={hiRes(star.thumbnail, 544)} alt="" referrerPolicy="no-referrer" />}
            <div className="st-star-shade" />
            {star ? (
              <button className="st-star-main" onClick={() => openArtist({ id: null, name: star.name })} title={`Abrir ${star.name}`}>
                <h2>Tu artista nº 1</h2>
                <b>{star.name}</b>
                <span>
                  {short(star.seconds)} · {star.plays} {star.plays === 1 ? 'escucha' : 'escuchas'}
                  {share > 0 && ` · ${share} % de tu tiempo`}
                </span>
              </button>
            ) : (
              <div className="st-star-main">
                <h2>Tu artista nº 1</h2>
                <span>Nada en este periodo</span>
              </div>
            )}
            {stats.topArtists.length > 1 && (
              <div className="st-star-rest">
                {stats.topArtists.slice(1, 5).map((a, i) => (
                  <button key={a.name} onClick={() => openArtist({ id: null, name: a.name })} title={`${i + 2}. ${a.name} · ${short(a.seconds)}`}>
                    <Thumb src={a.thumbnail} icon="person" round />
                    <small>{a.name}</small>
                  </button>
                ))}
              </div>
            )}
          </section>

          <section className="st-tile st-heatbox" aria-label="Cada día del último año">
            <div className="st-tile-head">
              <h2>Cada día del último año</h2>
              <span className="grow" />
              <div className="st-legend" aria-hidden="true">
                Menos <i className="l0" /> <i className="l1" /> <i className="l2" /> <i className="l3" /> Más
              </div>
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
          </section>

          {day !== null && (
            <section className="st-tile st-day" aria-label={dayLabel(day)}>
              <div className="st-tile-head">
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
              <div className="st-daylist">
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
            </section>
          )}

          <section className="st-tile st-week" aria-label="Por día de la semana">
            <h2>Por día de la semana</h2>
            <div className="st-wk" role="img" aria-label={`Más escuchas los ${DAY_NAMES[topDay] ?? ''}`}>
              {stats.weekdays.map((s, i) => (
                <span key={i} title={`${DAY_NAMES[i]}: ${short(s)}`}>
                  <i className={i === topDay && s > 0 ? 'on' : undefined} style={{ height: `${Math.max(4, (s / maxDay) * 100)}%` }} />
                  <em>{DAYS[i]}</em>
                </span>
              ))}
            </div>
          </section>

          <section className="st-tile st-songs" aria-label="Top canciones">
            <h2>Top canciones</h2>
            {stats.topTracks.slice(0, 5).map((t, i) => (
              <button key={t.track.videoId ?? i} className="st-song" onClick={() => playTracks(stats.topTracks.map((x) => x.track), i)} title={`Reproducir ${t.track.title}`}>
                <span className="n">{i + 1}</span>
                <Thumb src={t.track.thumbnail} />
                <span className="t">
                  <b>{t.track.title}</b>
                  <small>{t.track.artists}</small>
                </span>
                <small className="muted">
                  {t.plays} {t.plays === 1 ? 'vez' : 'veces'}
                </small>
              </button>
            ))}
            {!stats.topTracks.length && <small className="muted">Nada en este periodo</small>}
          </section>
        </div>
      )}
    </div>
  )
}

/** Días del periodo, para la media diaria (en «Siempre», desde la primera escucha). */
function periodDays(period: StatsPeriod, since: number | null): number {
  if (period === 'week') return 7
  if (period === 'month') return 30
  if (period === 'year') {
    const now = new Date()
    return Math.max(1, Math.ceil((now.getTime() - new Date(now.getFullYear(), 0, 1).getTime()) / 86_400_000))
  }
  return since ? Math.max(1, Math.ceil((Date.now() - since) / 86_400_000)) : 1
}

/** La racha más larga del último año. */
function longestStreak(heat: number[]): number {
  let best = 0
  let run = 0
  for (const s of heat) {
    run = s > 0 ? run + 1 : 0
    if (run > best) best = run
  }
  return best
}
