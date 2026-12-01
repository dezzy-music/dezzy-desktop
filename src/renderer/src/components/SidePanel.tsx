import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { hiRes } from '../lib/art'
import { openArtistByName } from '../lib/open'
import { dominantColor } from '../lib/palette'
import { currentTrack, usePlayer } from '../store/player'
import { useUi } from '../store/ui'
import { Icon } from './Icon'
import { LiquidGlassLayer } from './LiquidGlassLayer'
import { Lyrics } from './NowPlaying'
import { NowPanel } from './NowPanel'
import { QueuePanel } from './QueuePanel'
import { DjSidePanel } from '../screens/Dj'

type Tab = 'now' | 'lyrics' | 'queue' | 'dj'
type Pinned = Exclude<Tab, 'queue'>
const TAB_KEY = 'dezzy.sideTab'
const TABS: { id: Tab; label: string }[] = [
  { id: 'now', label: 'Reproduciendo' },
  { id: 'lyrics', label: 'Letra' },
  { id: 'queue', label: 'Cola' },
  { id: 'dj', label: 'DJ' },
]

function readTab(): Pinned {
  try {
    const t = localStorage.getItem(TAB_KEY)
    return t === 'lyrics' || t === 'dj' ? t : 'now'
  } catch {
    return 'now'
  }
}

const noLines = () => {}

/** Panel derecho con pestañas: Reproduciendo (Canvas y artista), Letra y Cola. */
export function SidePanel() {
  const queueOpen = useUi((s) => s.queueOpen)
  const [tab, setTab] = useState<Pinned>(readTab)
  const current: Tab = queueOpen ? 'queue' : tab
  const wanted = useUi((s) => s.sideTabWanted)
  useEffect(() => {
    if (!wanted) return
    setTab(wanted)
    useUi.setState({ sideTabWanted: null })
  }, [wanted])

  const pick = (id: Tab) => {
    const ui = useUi.getState()
    if (id === 'queue') {
      ui.toggleQueue(true)
      return
    }
    setTab(id)
    try {
      localStorage.setItem(TAB_KEY, id)
    } catch {
      // Sin almacenamiento: vuelve a «Reproduciendo» la próxima vez.
    }
    if (queueOpen) ui.toggleNowPanel(true)
  }

  const tabs = (
    <nav className="side-tabs" role="tablist" aria-label="Panel derecho">
      {TABS.map((t) => (
        <button key={t.id} role="tab" aria-selected={current === t.id} className={current === t.id ? 'on' : undefined} onClick={() => pick(t.id)}>
          {t.label}
        </button>
      ))}
      <span className="grow" />
      <button
        className="side-close"
        aria-label="Cerrar el panel"
        title="Cerrar"
        onClick={() => {
          const ui = useUi.getState()
          ui.toggleQueue(false)
          ui.toggleNowPanel(false)
        }}
      >
        <Icon name="close" size={20} />
      </button>
    </nav>
  )

  if (current === 'queue') return <QueuePanel tabs={tabs} />
  if (current === 'lyrics') return <LyricsPanel tabs={tabs} />
  if (current === 'dj') return <DjSidePanel tabs={tabs} />
  return <NowPanel tabs={tabs} />
}

/** Letra en el panel derecho, sobre el color de la portada. */
function LyricsPanel({ tabs }: { tabs: ReactNode }) {
  const track = usePlayer((s) => currentTrack(s))
  const expanded = useUi((s) => s.nowPlaying)
  const [tint, setTint] = useState<string | null>(null)

  useEffect(() => {
    if (!track?.thumbnail) {
      setTint(null)
      return
    }
    let alive = true
    void dominantColor(track.thumbnail).then((c) => alive && setTint(c))
    return () => {
      alive = false
    }
  }, [track?.thumbnail])

  return (
    <aside className="panel now-panel side-lyrics" aria-label="Letra" style={{ '--tint': tint ?? '#3a2a2b' } as CSSProperties}>
      <LiquidGlassLayer borderRadius={20} />
      {tabs}
      {!track ? (
        <p className="queue-empty hint">Cuando suene algo, aquí verás su letra.</p>
      ) : (
        <>
          <div className="side-lyrics-head">
            {track.thumbnail && <img src={hiRes(track.thumbnail, 120)} alt="" referrerPolicy="no-referrer" />}
            <span>
              <b>{track.title}</b>
              <button className="np-link" onClick={() => openArtistByName(track.artists)}>
                {track.artists}
              </button>
            </span>
            <button className="side-close" aria-label="Abrir la letra a pantalla completa" title="Pantalla completa" onClick={() => useUi.getState().setNowPlaying(true)}>
              <Icon name="open_in_full" size={18} />
            </button>
          </div>
          {/* Con Reproduciendo abierto la letra ya está allí; aquí no se pide dos veces. */}
          {expanded ? (
            <p className="queue-empty hint">La letra está abierta a pantalla completa.</p>
          ) : (
            <Lyrics
              track={track}
              onLines={noLines}
              onShare={(selectedLines, translatedLines) =>
                useUi.getState().openShare('lyrics', null, selectedLines, translatedLines)
              }
            />
          )}
        </>
      )}
    </aside>
  )
}
