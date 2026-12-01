import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { formatLog, formatLogTime, LOG_SOURCE_LABEL, type LogEntry } from '@shared/logs'
import { Icon } from '../components/Icon'
import { useUi } from '../store/ui'

type Filter = 'all' | 'playback' | 'errors'

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'Todo' },
  { id: 'playback', label: 'Reproducción' },
  { id: 'errors', label: 'Errores y avisos' },
]

/** Cuántos se guardan en la interfaz y cuántos se pintan como mucho. */
const KEEP = 3000
const SHOW = 800

const fold = (t: string) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')

/** Ajustes › Registros: reproducción y errores en vivo, con copiar. */
export function LogsPanel() {
  const [entries, setEntries] = useState<LogEntry[]>([])
  const [filter, setFilter] = useState<Filter>('all')
  const [find, setFind] = useState('')
  const [paused, setPaused] = useState(false)
  const [follow, setFollow] = useState(true)
  const [heldCount, setHeldCount] = useState(0)
  const pausedRef = useRef(false)
  const held = useRef<LogEntry[]>([])
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let alive = true
    const off = window.dezzy.logs.onEntries((batch) => {
      if (pausedRef.current) {
        held.current.push(...batch)
        setHeldCount(held.current.length)
        return
      }
      setEntries((prev) => {
        const next = prev.concat(batch)
        return next.length > KEEP ? next.slice(-KEEP) : next
      })
    })
    void window.dezzy.logs.get().then((all) => {
      if (!alive) return
      // Lo que llegó en vivo mientras se pedía el histórico ya está dentro de «all».
      setEntries((live) => {
        const last = all.length ? all[all.length - 1].id : 0
        return all.concat(live.filter((e) => e.id > last)).slice(-KEEP)
      })
    })
    return () => {
      alive = false
      off()
      window.dezzy.logs.unsubscribe()
    }
  }, [])

  function togglePause(): void {
    const next = !paused
    pausedRef.current = next
    setPaused(next)
    if (!next && held.current.length) {
      const batch = held.current
      held.current = []
      setHeldCount(0)
      setEntries((prev) => prev.concat(batch).slice(-KEEP))
    }
  }

  const visible = useMemo(() => {
    const q = fold(find.trim())
    return entries.filter((e) => {
      if (filter === 'playback' && !e.playback) return false
      if (filter === 'errors' && e.level !== 'error' && e.level !== 'warn') return false
      return !q || fold(e.text).includes(q)
    })
  }, [entries, filter, find])

  const errors = useMemo(() => entries.reduce((n, e) => n + (e.level === 'error' ? 1 : 0), 0), [entries])
  const shown = visible.length > SHOW ? visible.slice(-SHOW) : visible

  // Pegado al final mientras no subas a mirar algo.
  useLayoutEffect(() => {
    const el = listRef.current
    if (el && follow) el.scrollTop = el.scrollHeight
  }, [shown, follow])

  function onScroll(): void {
    const el = listRef.current
    if (!el) return
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 24
    if (atBottom !== follow) setFollow(atBottom)
  }

  async function copy(): Promise<void> {
    const header = `Dezzy · registros (${FILTERS.find((f) => f.id === filter)?.label}${find.trim() ? ` · «${find.trim()}»` : ''}) · ${new Date().toLocaleString()}`
    const text = [header, ...visible.map(formatLog)].join('\n')
    const ok = await window.dezzy.logs.copy(text).catch(() => false)
    useUi.getState().showToast(ok ? `${visible.length} líneas copiadas` : 'No se pudieron copiar los registros')
  }

  function clear(): void {
    window.dezzy.logs.clear()
    held.current = []
    setHeldCount(0)
    setEntries([])
  }

  return (
    <div className="logs-panel">
      <header className="logs-head">
        <div>
          <h2>Registros</h2>
          <p className="hint">
            Reproducción y errores de Dezzy en tiempo real. Se quedan en este ordenador; los tokens de las direcciones se
            ocultan al copiarlos.
          </p>
        </div>
        <span className={`logs-live${paused ? ' off' : ''}`}>
          <i />
          {paused ? `En pausa${heldCount ? ` · ${heldCount} nuevos` : ''}` : 'En directo'}
        </span>
      </header>

      <div className="logs-bar">
        {FILTERS.map((f) => (
          <button key={f.id} className={`chip${filter === f.id ? ' on' : ''}`} onClick={() => setFilter(f.id)}>
            {f.label}
            {f.id === 'errors' && errors > 0 && <span className="logs-count">{errors}</span>}
          </button>
        ))}
        <label className="logs-find">
          <Icon name="search" size={18} />
          <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Filtrar texto" aria-label="Filtrar registros" />
        </label>
        <span className="grow" />
        <button className="btn text" onClick={togglePause} title={paused ? 'Seguir recibiendo' : 'Congelar la lista'}>
          <Icon name={paused ? 'play_arrow' : 'pause'} size={20} />
          {paused ? 'Seguir' : 'Pausar'}
        </button>
        <button className="btn text" onClick={clear} title="Vaciar los registros">
          <Icon name="delete_sweep" size={20} />
          Limpiar
        </button>
        <button className="btn filled" onClick={() => void copy()} disabled={visible.length === 0} title="Copiar lo que se ve al portapapeles">
          <Icon name="content_copy" size={20} />
          Copiar registros
        </button>
      </div>

      <div className="logs-list" ref={listRef} onScroll={onScroll} role="log" aria-live="off">
        {shown.length === 0 && <p className="logs-empty">{entries.length ? 'Nada coincide con el filtro.' : 'Aún no hay registros. Pon una canción.'}</p>}
        {visible.length > SHOW && <p className="logs-more">Se muestran las últimas {SHOW} de {visible.length}; «Copiar» las incluye todas.</p>}
        {shown.map((e) => (
          <div key={e.id} className={`logs-row ${e.level}`}>
            <time>{formatLogTime(e.t)}</time>
            <span className="logs-lvl">{e.level}</span>
            <span className="logs-src">{LOG_SOURCE_LABEL[e.source]}</span>
            <span className="logs-text">{e.text}</span>
          </div>
        ))}
      </div>

      {!follow && (
        <button className="logs-jump" onClick={() => setFollow(true)}>
          <Icon name="arrow_downward" size={18} />
          Ir al final
        </button>
      )}
    </div>
  )
}
