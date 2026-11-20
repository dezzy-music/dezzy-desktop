import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import type { Track } from '@shared/music'
import type { DownloadItem, DownloadsState } from '@shared/sections'
import { Icon } from '../components/Icon'
import { StateBox, Thumb, formatBytes, timeAgo } from '../components/Section'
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
  const toggleShuffle = usePlayer((s) => s.toggleShuffle)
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
  const formats = (state?.byFormat ?? []).map((f) => f.format).join(' y ')
  const meta = [
    `${done.length} ${done.length === 1 ? 'canción' : 'canciones'}`,
    `${formatBytes(state?.totalBytes ?? 0)}${limit > 0 ? ` de ${formatBytes(limit)}` : ''}`,
    formats || null,
    free !== null ? `${formatBytes(free)} libres` : null,
  ].filter(Boolean)

  return (
    <div className="coll-scroll scroll dl-a" style={{ '--tint': '#1f8a5b' } as CSSProperties}>
      <div className="coll-hero">
        <header className="collection-head">
          <span className="collection-cover dl-cover">
            <Icon name="download_for_offline" filled size={110} />
          </span>
          <div className="collection-info">
            <span className="tag">Playlist local</span>
            <h1>Descargas</h1>
            <small>{meta.join(' • ')}</small>
            {scale > 0 && (state?.byFormat.length ?? 0) > 0 && (
              <div className="dl-store" aria-hidden="true" title={state?.folder}>
                {(state?.byFormat ?? []).map((f, i) => (
                  <i key={f.format} style={{ width: `${Math.max(0.5, (f.bytes / scale) * 100)}%`, background: FORMAT_COLORS[i % FORMAT_COLORS.length] }} />
                ))}
              </div>
            )}
          </div>
        </header>
      </div>

      <div className="coll-body">
        <div className="coll-actions dl-actions">
          <button className="coll-play" disabled={!done.length} aria-label="Reproducir las descargas" title="Reproducir" onClick={() => playTracks(doneTracks, 0, 'Descargas')}>
            <Icon name="play_arrow" filled size={32} />
          </button>
          <button
            className="coll-act"
            disabled={!done.length}
            aria-label="Reproducir en aleatorio"
            title="Aleatorio"
            onClick={() => {
              playTracks(doneTracks, Math.floor(Math.random() * doneTracks.length), 'Descargas')
              toggleShuffle()
            }}
          >
            <Icon name="shuffle" size={30} />
          </button>
          <button
            className={`coll-act${paused ? ' on' : ''}`}
            disabled={!paused && !active.length}
            aria-label={paused ? 'Reanudar las descargas' : 'Pausar las descargas'}
            title={paused ? 'Reanudar' : 'Pausar todo'}
            onClick={() => void window.dezzy.downloads.setPaused(!paused).then(setState)}
          >
            <Icon name={paused ? 'play_circle' : 'pause_circle'} size={30} />
          </button>
          <button className="coll-act" aria-label="Abrir la carpeta" title={state?.folder ?? 'Abrir la carpeta'} onClick={() => void window.dezzy.downloads.openFolder()}>
            <Icon name="folder_open" size={28} />
          </button>
          <button className="coll-act" aria-label="Ajustes de descargas" title="Ajustes de descargas" onClick={() => openSettings('downloads')}>
            <Icon name="tune" size={28} />
          </button>
          <button className="chip dl-lossless" disabled title="Llegará con el resolver lossless de Dezzy" aria-disabled="true">
            <Icon name="high_quality" size={18} /> Lossless · pronto
          </button>
          <span className="grow" />
          {failed.length > 0 && (
            <button className="btn text" onClick={() => void window.dezzy.downloads.retryFailed().then(setState)}>
              <Icon name="refresh" /> Reintentar las {failed.length}
            </button>
          )}
          <div className="dl-chips" role="radiogroup" aria-label="Filtrar descargas">
            {(
              [
                ['all', 'Todo', items.length],
                ['active', 'En curso', active.length],
                ['done', 'Listas', done.length],
                ['error', 'Error', failed.length],
              ] as [Filter, string, number][]
            )
              .filter(([id, , n]) => id === 'all' || id === 'done' || n > 0)
              .map(([id, label, n]) => (
                <button key={id} role="radio" aria-checked={filter === id} className={`chip${filter === id ? ' on' : ''}`} onClick={() => setFilter(id)}>
                  {label}
                  {id !== 'all' && ` · ${n}`}
                </button>
              ))}
          </div>
        </div>
        {paused && active.length > 0 && <p className="hint">Descargas en pausa: {active.length} esperando.</p>}

        {state === null && <div className="loading-line" aria-label="Cargando" />}

        {state && shown.length > 0 && (
          <div className="dl-table" role="table" aria-label="Descargas">
            <div className="dl-row dl-head" role="row">
              <span>#</span>
              <span>Título</span>
              <span>Estado</span>
              <span>Formato</span>
              <span className="dl-when">
                <Icon name="schedule" size={18} />
              </span>
              <span />
            </div>
            {shown.map((d, i) => (
              <Row key={d.videoId} n={i + 1} item={d} onPlay={d.state === 'done' ? () => playTracks(doneTracks, doneTracks.indexOf(d.track), 'Descargas') : undefined} />
            ))}
          </div>
        )}
        {state &&
          !shown.length &&
          (filter === 'all' ? (
            <StateBox icon="download" title="Aún no has descargado nada">
              Abre una playlist o un álbum y pulsa «Descargar», o usa «Descargar» en el menú de cualquier canción.
            </StateBox>
          ) : (
            <StateBox icon="task_alt" title="Nada por aquí" />
          ))}
      </div>
    </div>
  )
}

function Row({ n, item, onPlay }: { n: number; item: DownloadItem; onPlay?: () => void }) {
  const st = STATE[item.state]
  const busy = item.state === 'resolving' || item.state === 'saving'
  const pct = Math.round(item.progress * 100)
  return (
    <div className={`dl-row${onPlay ? ' playable' : ''}`} role="row" onDoubleClick={onPlay}>
      <span className="dl-n">
        <em>{n}</em>
        {onPlay && (
          <button className="dl-n-play" onClick={onPlay} aria-label={`Reproducir ${item.track.title}`} title="Reproducir">
            <Icon name="play_arrow" filled size={20} />
          </button>
        )}
      </span>
      <span className="dl-title">
        <Thumb src={item.track.thumbnail} />
        <span>
          <b>{item.track.title}</b>
          <small>{item.track.artists}</small>
        </span>
      </span>
      <span className={`dl-state ${st.cls}`}>
        {item.state === 'saving' || item.state === 'resolving' ? (
          <>
            <span className="dl-prog" role="progressbar" aria-valuenow={item.state === 'saving' ? pct : undefined} aria-valuemin={0} aria-valuemax={100} aria-label="Progreso">
              <i className={item.state === 'resolving' ? 'wait' : undefined} style={item.state === 'saving' ? { width: `${pct}%` } : undefined} />
            </span>
            <small>{item.state === 'saving' ? `${st.label} · ${pct} %` : `${st.label}…`}</small>
          </>
        ) : (
          <>
            <Icon name={st.icon} filled={item.state === 'done'} size={18} />
            <span>{item.state === 'error' && item.error ? item.error : st.label}</span>
          </>
        )}
      </span>
      <span className="dl-format">
        {item.format ?? '—'}
        {item.state === 'done' && item.bytes > 0 && <small>{formatBytes(item.bytes)}</small>}
      </span>
      <span className="dl-when">{item.state === 'done' && item.finishedAt ? timeAgo(item.finishedAt) : ''}</span>
      <span className="dl-acts">
        {item.state === 'error' && (
          <button className="icon-btn" onClick={() => void window.dezzy.downloads.add([item.track])} aria-label={`Reintentar ${item.track.title}`} title="Reintentar">
            <Icon name="refresh" />
          </button>
        )}
        <button
          className="icon-btn"
          disabled={busy}
          onClick={() => void window.dezzy.downloads.remove(item.videoId)}
          aria-label={item.state === 'done' ? `Borrar ${item.track.title} de este ordenador` : `Quitar ${item.track.title} de la cola`}
          title={item.state === 'done' ? 'Borrar del ordenador' : 'Quitar de la cola'}
        >
          <Icon name="delete" />
        </button>
      </span>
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
