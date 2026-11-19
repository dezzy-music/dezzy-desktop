import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import type { Track } from '@shared/music'
import type { DownloadItem, DownloadsState } from '@shared/sections'
import { Icon } from '../components/Icon'
import { TopBar } from '../components/Layout'
import { StateBox, formatBytes, timeAgo } from '../components/Section'
import { usePlayer } from '../store/player'
import { useUi } from '../store/ui'

type Filter = 'all' | 'active' | 'done' | 'error'

const FORMAT_COLORS = ['var(--primary)', 'var(--tertiary)', 'var(--secondary)', 'var(--outline)']

const STATE: Record<DownloadItem['state'], { icon: string; label: string; cls: string }> = {
  resolving: { icon: 'manage_search', label: 'Resolviendo', cls: '' },
  queued: { icon: 'schedule', label: 'En cola', cls: '' },
  saving: { icon: 'downloading', label: 'Guardando', cls: 'new' },
  done: { icon: 'offline_pin', label: 'Descargado', cls: 'ok' },
  error: { icon: 'error', label: 'Error', cls: 'err' },
}

export function DownloadsScreen() {
  const playTracks = usePlayer((s) => s.playTracks)
  const openSettings = useUi((s) => s.openSettings)
  const [state, setState] = useState<DownloadsState | null>(null)
  const [filter, setFilter] = useState<Filter>('all')

  useEffect(() => {
    void window.dezzy.downloads.get().then(setState)
    return window.dezzy.downloads.onChange(setState)
  }, [])

  const items = state?.items ?? []
  const done = useMemo(() => items.filter((i) => i.state === 'done').sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0)), [items])
  const active = useMemo(() => items.filter((i) => i.state === 'queued' || i.state === 'resolving' || i.state === 'saving'), [items])
  const failed = useMemo(() => items.filter((i) => i.state === 'error'), [items])
  const doneTracks = done.map((d) => d.track)
  const shown = filter === 'active' ? active : filter === 'done' ? done : filter === 'error' ? failed : [...active, ...failed, ...done]

  const paused = state?.paused === true
  const limit = (state?.prefs.limitGB ?? 0) * 1024 ** 3
  const free = state?.freeBytes ?? null
  // La barra mide contra el límite; sin límite, contra lo usado más lo libre del disco.
  const scale = limit || (free !== null ? (state?.totalBytes ?? 0) + free : 0)
  const folderName = state?.folder.split(/[\\/]/).slice(-2).join('\\') ?? ''

  return (
    <>
      <TopBar />
      <div className="scroll">
        <div className="sec-head dl-top">
          <h1>Descargas</h1>
          <button className="chip" disabled title="Llegará con el resolver lossless de Dezzy" aria-disabled="true">
            <Icon name="high_quality" /> Lossless · pronto
          </button>
          <button className="chip" title={state?.folder} onClick={() => void window.dezzy.downloads.openFolder()}>
            <Icon name="folder_open" /> {folderName}
          </button>
          <button className="btn tonal" disabled={!paused && !active.length} onClick={() => void window.dezzy.downloads.setPaused(!paused).then(setState)}>
            <Icon name={paused ? 'play_arrow' : 'pause'} /> {paused ? 'Reanudar' : 'Pausar todo'}
          </button>
          <button className="iconbtn" aria-label="Ajustes de descargas" title="Ajustes de descargas" onClick={() => openSettings('downloads')}>
            <Icon name="settings" />
          </button>
        </div>

        <div className="store">
          <div className="store-head">
            <b>
              {formatBytes(state?.totalBytes ?? 0)}
              {limit > 0 && ` de ${formatBytes(limit)}`}
            </b>
            {free !== null && <small>{formatBytes(free)} libres en el disco</small>}
          </div>
          <div className="store-bar" aria-hidden="true">
            {(state?.byFormat ?? []).map((f, i) => (
              <i key={f.format} style={{ width: scale ? `${Math.max(0.5, (f.bytes / scale) * 100)}%` : 0, background: FORMAT_COLORS[i % FORMAT_COLORS.length] }} />
            ))}
          </div>
          <div className="store-legend">
            {(state?.byFormat ?? []).map((f, i) => (
              <span key={f.format} style={{ '--c': FORMAT_COLORS[i % FORMAT_COLORS.length] } as CSSProperties}>
                {f.format} · {f.count} · {formatBytes(f.bytes)}
              </span>
            ))}
            {!state?.byFormat.length && <span style={{ '--c': 'var(--surface-highest)' } as CSSProperties}>Nada descargado todavía</span>}
          </div>
        </div>

        <div className="dl-filters" role="radiogroup" aria-label="Filtrar descargas">
          {(
            [
              ['all', 'Todas', items.length],
              ['active', 'Descargando', active.length],
              ['done', 'Listas', done.length],
              ['error', 'Con error', failed.length],
            ] as [Filter, string, number][]
          ).map(([id, label, n]) => (
            <button key={id} role="radio" aria-checked={filter === id} className={`chip${filter === id ? ' on' : ''}`} onClick={() => setFilter(id)}>
              {label}
              {id !== 'all' && ` · ${n}`}
            </button>
          ))}
          <span className="grow" />
          {failed.length > 0 && (
            <button className="btn text" onClick={() => void window.dezzy.downloads.retryFailed().then(setState)}>
              <Icon name="refresh" /> Reintentar las {failed.length}
            </button>
          )}
          {done.length > 0 && (filter === 'all' || filter === 'done') && (
            <button className="btn filled" onClick={() => playTracks(doneTracks, 0)}>
              <Icon name="play_arrow" filled /> Reproducir listas
            </button>
          )}
        </div>
        {paused && active.length > 0 && <p className="hint">Descargas en pausa: {active.length} esperando.</p>}

        {state === null && <div className="loading-line" aria-label="Cargando" />}

        {state &&
          (shown.length ? (
            shown.map((d) => (
              <Row key={d.videoId} item={d} onPlay={d.state === 'done' ? () => playTracks(doneTracks, doneTracks.indexOf(d.track)) : undefined} />
            ))
          ) : filter === 'all' ? (
            <StateBox icon="download" title="Aún no has descargado nada">
              Abre una playlist o un álbum y pulsa «Descargar», o usa «Descargar» en el menú de cualquier canción.
            </StateBox>
          ) : (
            <StateBox icon="task_alt" title="Nada por aquí" />
          ))}
      </div>
    </>
  )
}

function Row({ item, onPlay }: { item: DownloadItem; onPlay?: () => void }) {
  const st = STATE[item.state]
  const busy = item.state === 'resolving' || item.state === 'saving'
  const pct = Math.round(item.progress * 100)
  return (
    <div className="dl">
      <button className="thumb" onClick={onPlay} disabled={!onPlay} aria-label={onPlay ? `Reproducir ${item.track.title}` : undefined} style={{ width: 44, height: 44 }}>
        {item.track.thumbnail ? <img src={item.track.thumbnail} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <Icon name="music_note" />}
      </button>
      <div className="t">
        <b>{item.track.title}</b>
        <small>
          {item.track.artists}
          {item.state === 'done' && item.bytes > 0 && ` · ${formatBytes(item.bytes)}`}
          {item.state === 'done' && item.finishedAt && ` · ${timeAgo(item.finishedAt)}`}
          {item.state === 'error' && item.error && ` · ${item.error}`}
        </small>
      </div>
      {item.format && <span className="q-hi">{item.format}</span>}
      {item.state === 'saving' && (
        <span className="prog" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Progreso">
          <i style={{ width: `${pct}%` }} />
        </span>
      )}
      <span className={`badge ${st.cls}`}>
        <Icon name={st.icon} /> {item.state === 'saving' ? `${st.label} ${pct} %` : st.label}
      </span>
      {item.state === 'error' && (
        <button className="btn text" onClick={() => void window.dezzy.downloads.add([item.track])}>
          <Icon name="refresh" /> Reintentar
        </button>
      )}
      <button
        className="iconbtn"
        disabled={busy}
        onClick={() => void window.dezzy.downloads.remove(item.videoId)}
        aria-label={item.state === 'done' ? `Borrar ${item.track.title} de este ordenador` : `Quitar ${item.track.title} de la cola`}
        title={item.state === 'done' ? 'Borrar del ordenador' : 'Quitar de la cola'}
      >
        <Icon name="delete" />
      </button>
    </div>
  )
}

/** Descarga una lista; las canciones sin id reproducible se buscan antes, una a una. */
export async function downloadTracks(tracks: Track[]): Promise<void> {
  const ready = tracks.filter((t) => t.videoId)
  if (ready.length) await window.dezzy.downloads.add(ready)
  for (const t of tracks.filter((x) => !x.videoId)) {
    const videoId = await window.dezzy.music.match(t).catch(() => null)
    if (videoId) await window.dezzy.downloads.add([{ ...t, videoId }])
  }
}
