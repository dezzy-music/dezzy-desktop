import { useEffect, useMemo, useState } from 'react'
import type { Track } from '@shared/music'
import type { DownloadItem, DownloadsState } from '@shared/sections'
import { Icon } from '../components/Icon'
import { TopBar } from '../components/Layout'
import { StateBox, Tabs, formatBytes, timeAgo } from '../components/Section'
import { usePlayer } from '../store/player'

type Tab = 'done' | 'queue'

const STATE: Record<DownloadItem['state'], { icon: string; label: string; cls: string }> = {
  resolving: { icon: 'manage_search', label: 'Resolviendo', cls: '' },
  queued: { icon: 'schedule', label: 'En cola', cls: '' },
  saving: { icon: 'downloading', label: 'Guardando', cls: 'new' },
  done: { icon: 'offline_pin', label: 'Descargado', cls: 'ok' },
  error: { icon: 'error', label: 'Error', cls: 'err' },
}

export function DownloadsScreen() {
  const playTracks = usePlayer((s) => s.playTracks)
  const [state, setState] = useState<DownloadsState | null>(null)
  const [tab, setTab] = useState<Tab>('done')

  useEffect(() => {
    void window.dezzy.downloads.get().then(setState)
    return window.dezzy.downloads.onChange(setState)
  }, [])

  const items = state?.items ?? []
  const done = useMemo(() => items.filter((i) => i.state === 'done').sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0)), [items])
  // La cola: lo pendiente, lo que falló y lo terminado desde la última limpieza.
  const queue = useMemo(
    () => items.filter((i) => i.state !== 'done' || (i.finishedAt ?? 0) > (state?.queueClearedAt ?? 0)),
    [items, state?.queueClearedAt],
  )
  const pending = items.filter((i) => i.state === 'queued' || i.state === 'resolving' || i.state === 'saving').length
  const formats = [...new Set(done.map((d) => d.format).filter(Boolean))] as string[]
  const doneTracks = done.map((d) => d.track)

  return (
    <>
      <TopBar />
      <div className="scroll">
        <div className="sec-head">
          <h1>Descargas</h1>
          <button className="btn tonal" onClick={() => void window.dezzy.downloads.clearFinished().then(setState)} disabled={!queue.some((i) => i.state === 'done' || i.state === 'error')}>
            <Icon name="done_all" /> Limpiar terminadas
          </button>
          <button className="btn outlined" onClick={() => void window.dezzy.downloads.openFolder()}>
            <Icon name="folder_open" /> Abrir carpeta
          </button>
        </div>

        <div className="dlhead">
          <div className="stat">
            <small>Guardado en este ordenador</small>
            <b>{formatBytes(state?.totalBytes ?? 0)}</b>
            <div className="note" title={state?.folder}>{state?.folder ?? ''}</div>
          </div>
          <div className="stat">
            <small>Calidad de descarga</small>
            <b>La mejor disponible</b>
            <div className="note">
              {formats.length ? formats.map((f) => <span key={f} className="q-hi" style={{ marginRight: 6 }}>{f}</span>) : 'Opus o AAC según la canción'}
            </div>
            <div className="note">Si no hay lossless, se guarda la mejor que haya.</div>
          </div>
          <div className="stat">
            <small>Canciones sin conexión</small>
            <b>{done.length}</b>
            {pending > 0 && (
              <>
                <div className="meter" aria-hidden="true">
                  <i style={{ width: `${Math.round((done.length / Math.max(1, done.length + pending)) * 100)}%` }} />
                </div>
                <div className="note">{pending} en camino</div>
              </>
            )}
          </div>
        </div>

        <Tabs<Tab>
          tabs={[
            { id: 'done', label: 'Descargado' },
            { id: 'queue', label: `Cola de descargas · ${queue.length}` },
          ]}
          value={tab}
          onChange={setTab}
          label="Descargas"
        />

        {state === null && <div className="loading-line" aria-label="Cargando" />}

        {state && tab === 'done' &&
          (done.length ? (
            <>
              <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
                <button className="btn filled" onClick={() => playTracks(doneTracks, 0)}>
                  <Icon name="play_arrow" filled /> Reproducir todo
                </button>
              </div>
              {done.map((d, i) => (
                <Row key={d.videoId} item={d} onPlay={() => playTracks(doneTracks, i)} />
              ))}
            </>
          ) : (
            <StateBox icon="download" title="Aún no has descargado nada">
              Abre una playlist o un álbum y pulsa «Descargar» para escucharlo sin conexión.
            </StateBox>
          ))}

        {state && tab === 'queue' &&
          (queue.length ? (
            queue.map((d) => <Row key={d.videoId} item={d} onPlay={d.state === 'done' ? () => playTracks([d.track], 0) : undefined} />)
          ) : (
            <StateBox icon="task_alt" title="La cola está vacía" />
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
          Reintentar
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
