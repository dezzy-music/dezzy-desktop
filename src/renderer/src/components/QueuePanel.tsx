import { useState, type DragEvent, type ReactNode } from 'react'
import type { Track } from '@shared/music'
import { openArtistByName } from '../lib/open'
import { currentTrack, formatTime, isManual, usePlayer } from '../store/player'
import { useUi } from '../store/ui'
import { Thumb } from './Section'
import { Icon } from './Icon'
import { LiquidGlassLayer } from './LiquidGlassLayer'
import { useMenu } from './Menu'

/** Panel lateral de la cola: lo que suena, «Siguiente en la cola» y el resto. */
export function QueuePanel({ tabs }: { tabs?: ReactNode } = {}) {
  const queue = usePlayer((s) => s.queue)
  const index = usePlayer((s) => s.index)
  const source = usePlayer((s) => s.source)
  const status = usePlayer((s) => s.status)
  const radio = usePlayer((s) => s.radio)
  const close = useUi((s) => s.toggleQueue)
  const [showHistory, setShowHistory] = useState(false)
  const [dragFrom, setDragFrom] = useState<number | null>(null)
  const [dragOver, setDragOver] = useState<number | null>(null)
  const menu = useMenu()
  const current = currentTrack({ queue, index })

  let manualEnd = index + 1
  while (manualEnd < queue.length && isManual(queue[manualEnd])) manualEnd++
  const history = showHistory ? queue.slice(0, Math.max(0, index)) : []
  const upNext = queue.slice(index + 1, manualEnd)
  const rest = queue.slice(manualEnd, manualEnd + 200)

  const p = usePlayer.getState()
  const rowMenu = (i: number, track: Track) => [
    { label: 'Reproducir', icon: 'play_arrow', onClick: () => p.playAt(i) },
    { label: 'Quitar de la cola', icon: 'remove_circle', onClick: () => p.removeAt(i), disabled: i === index },
    { label: 'Reproducir a continuación', icon: 'playlist_play', onClick: () => {
      p.move(i, i < index ? index : index + 1)
    }, disabled: i === index || i === index + 1 },
    { label: 'Ir al artista', icon: 'person', onClick: () => openArtistByName(track.artists), disabled: !track.artists },
  ]

  function row(track: Track, i: number, kind: 'past' | 'next') {
    const over = dragOver === i && dragFrom !== null && dragFrom !== i
    return (
      <li
        key={`${track.videoId ?? track.title}-${i}`}
        className={`qrow${kind === 'past' ? ' past' : ''}${over ? (dragFrom! < i ? ' drop-after' : ' drop-before') : ''}`}
        tabIndex={0}
        aria-label={`${track.title}, ${track.artists}`}
        onDoubleClick={() => p.playAt(i)}
        onContextMenu={(e) => menu.open(e, rowMenu(i, track))}
        onKeyDown={(e) => {
          if (e.key === 'Delete') p.removeAt(i)
          if (e.key === 'Enter') p.playAt(i)
        }}
        onDragOver={(e: DragEvent) => {
          if (dragFrom === null) return
          e.preventDefault()
          setDragOver(i)
        }}
        onDrop={(e) => {
          e.preventDefault()
          if (dragFrom !== null) p.move(dragFrom, i)
          setDragFrom(null)
          setDragOver(null)
        }}
      >
        <span
          className="qhandle"
          draggable
          title="Arrastra para cambiar el orden"
          onDragStart={(e) => {
            e.dataTransfer.effectAllowed = 'move'
            setDragFrom(i)
          }}
          onDragEnd={() => {
            setDragFrom(null)
            setDragOver(null)
          }}
        >
          <Icon name="drag_indicator" size={18} />
        </span>
        <Thumb src={track.thumbnail} className="qthumb" />
        <span className="qtext">
          <b>{track.title}</b>
          <small>{track.artists}</small>
        </span>
        <span className="qtime">{track.duration ? formatTime(track.duration) : ''}</span>
      </li>
    )
  }

  return (
    <aside className="panel queue-panel" aria-label="Cola">
      <LiquidGlassLayer borderRadius={20} />
      {tabs}
      <header className="queue-head">
        <h2>Cola</h2>
        <span className="grow" />
        <button
          className="icon-btn"
          aria-label="Más opciones de la cola"
          onClick={(e) =>
            menu.open(e, [
              {
                label: showHistory ? 'Ocultar historial' : 'Mostrar historial',
                icon: 'history',
                onClick: () => setShowHistory(!showHistory),
                disabled: index <= 0,
              },
            ])
          }
        >
          <Icon name="more_vert" size={20} />
        </button>
        <button className="icon-btn" aria-label="Cerrar la cola" onClick={() => close(false)}>
          <Icon name="close" size={20} />
        </button>
      </header>

      <div className="queue-body scroll">
        {!current ? (
          <p className="hint queue-empty">La cola está vacía. Elige una canción y aquí verás lo que viene después.</p>
        ) : (
          <>
            {history.length > 0 && <ol className="qlist">{history.map((t, k) => row(t, k, 'past'))}</ol>}
            <h3>Reproduciendo</h3>
            <div className="qnow">
              <Thumb src={current.thumbnail} className="qthumb" />
              <span className="qtext">
                <b>{current.title}</b>
                <small>{current.artists}</small>
              </span>
              {status === 'playing' ? <Icon name="graphic_eq" className="qeq" /> : <span className="qtime">{current.duration ? formatTime(current.duration) : ''}</span>}
            </div>
            {upNext.length > 0 && (
              <>
                <h3>Siguiente en la cola</h3>
                <ol className="qlist">{upNext.map((t, k) => row(t, index + 1 + k, 'next'))}</ol>
              </>
            )}
            {rest.length > 0 && (
              <>
                <h3>{source ? (source.startsWith('Radio') ? source : `Desde ${source}`) : radio ? 'Radio' : 'Siguientes'}</h3>
                <ol className="qlist">{rest.map((t, k) => row(t, manualEnd + k, 'next'))}</ol>
              </>
            )}
          </>
        )}
      </div>

      <footer className="queue-foot">
        <button
          className="btn outlined"
          disabled={!queue.length}
          onClick={() => useUi.getState().openPlaylistDialog(queue, `Con las ${queue.length === 1 ? 'canción' : `${queue.length} canciones`} de la cola`)}
        >
          <Icon name="playlist_add" /> Guardar como playlist
        </button>
        <button className="btn text" disabled={queue.length <= 1} onClick={() => p.clearQueue()}>
          Vaciar
        </button>
      </footer>
      {menu.node}
    </aside>
  )
}
