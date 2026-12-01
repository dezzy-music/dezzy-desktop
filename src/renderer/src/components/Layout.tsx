import { SOCIAL_ENABLED } from '@shared/features'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { MusicItem, Track } from '@shared/music'
import { useLikes, useLiked } from '../store/likes'
import { hiRes } from '../lib/art'
import { useAccounts } from '../store/accounts'
import { currentTrack, formatTime, usePlayer } from '../store/player'
import { useUi, type Route } from '../store/ui'
import { Avatar } from './Brand'
import { Icon } from './Icon'
import { AppIcon } from './AppIcon'
import { DevicesButton } from './DevicesPanel'
import { LiquidGlassLayer } from './LiquidGlassLayer'
import { playerToolsMenu, useMenu } from './Menu'
import { Seek } from './NowPlaying'
import { openArtistByName, openItem } from '../lib/open'

/** Franja superior arrastrable; los botones de ventana los pinta el sistema encima. */
export function TitleBar({ title = 'Dezzy' }: { title?: string }) {
  const mac = window.dezzy.platform === 'darwin'
  return (
    <header className={`titlebar${mac ? ' mac' : ''}`}>
      <AppIcon size={18} corner={0.28} className="titlebar-logo" />
      <span>{title}</span>
    </header>
  )
}

/** Accesos de la barra superior (lo que antes iba en la barra lateral). */
const QUICK: { route: Route; label: string; icon: string }[] = [
  { route: 'dj', label: 'DJ Dezzy', icon: 'graphic_eq' },
  { route: 'map', label: 'Mapa musical', icon: 'public' },
  { route: 'rankings', label: 'Rankings', icon: 'leaderboard' },
  ...(SOCIAL_ENABLED ? [{ route: 'social' as Route, label: 'Social', icon: 'group' }] : []),
  { route: 'together', label: 'Escuchar juntos', icon: 'groups' },
  { route: 'downloads', label: 'Descargas', icon: 'download' },
]

/** Pantallas que cuelgan de otra entrada (se marca la de arriba). */
const PARENT: Partial<Record<Route, Route>> = { stats: 'library', timemachine: 'home' }

/** Barra superior global: logo, atrás, inicio, el buscador en píldora y los accesos. Arrastra la ventana. */
export function AppBar() {
  const mac = window.dezzy.platform === 'darwin'
  const route = useUi((s) => s.route)
  const canBack = useUi((s) => s.stack.length > 0 || s.route !== 'home')
  const navigate = useUi((s) => s.navigate)
  const youtube = useAccounts((s) => s.accounts.youtube)
  const active = PARENT[route] ?? route
  const query = useUi((s) => s.searchQuery)
  const setQuery = useUi((s) => s.setSearchQuery)
  const searchInput = useRef<HTMLInputElement>(null)
  const more = useMenu()

  // Ctrl K (o Cmd K) abre Buscar desde cualquier pantalla.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        if (useUi.getState().route === 'search') {
          if (useUi.getState().searchQuery) {
            searchInput.current?.select()
          } else {
            searchInput.current?.focus()
          }
        } else {
          useUi.getState().openPage('search')
          window.setTimeout(() => searchInput.current?.select(), 30)
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <header className={`titlebar appbar${mac ? ' mac' : ''}`}>
      <AppIcon size={30} corner={0.28} className="appbar-logo" />
      <button className="appbar-nav" disabled={!canBack} aria-label="Atrás" title="Atrás" onClick={() => useUi.getState().back()}>
        <Icon name="chevron_left" size={26} />
      </button>
      <span className="appbar-center">
        <button
          className={`appbar-home${active === 'home' ? ' on' : ''}`}
          aria-label="Inicio"
          aria-current={active === 'home' ? 'page' : undefined}
          title="Inicio"
          onClick={() => navigate('home')}
        >
          <Icon name="home" filled={active === 'home'} size={26} />
        </button>
        {route === 'search' ? (
          <label className="appbar-search on">
            <LiquidGlassLayer borderRadius={24} subtle />
            <Icon name="search" size={24} />
            <input
              ref={searchInput}
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Escape' && (query ? setQuery('') : useUi.getState().back())}
              placeholder="¿Qué quieres reproducir?"
              aria-label="Buscar canciones, artistas, álbumes y playlists"
              spellCheck={false}
            />
            {query && (
              <button className="appbar-clear" aria-label="Borrar la búsqueda" title="Borrar" onClick={() => {
                setQuery('')
                searchInput.current?.focus()
              }}>
                <Icon name="close" size={22} />
              </button>
            )}
          </label>
        ) : (
          <button className="appbar-search" onClick={() => useUi.getState().openPage('search')}>
            <LiquidGlassLayer borderRadius={24} subtle />
            <Icon name="search" size={24} />
            <span>¿Qué quieres reproducir?</span>
            <kbd>Ctrl K</kbd>
          </button>
        )}
      </span>
      <span className="appbar-end">
        {QUICK.map((q) => (
          <button
            key={q.route}
            className={`appbar-icon${active === q.route ? ' on' : ''}`}
            aria-label={q.label}
            aria-current={active === q.route ? 'page' : undefined}
            title={q.label}
            onClick={() => navigate(q.route)}
          >
            <Icon name={q.icon} filled={active === q.route} size={22} />
          </button>
        ))}
        <button
          className={`appbar-icon${route === 'settings' ? ' on' : ''}`}
          aria-label="Ajustes"
          aria-current={route === 'settings' ? 'page' : undefined}
          title="Ajustes"
          onClick={() => navigate('settings')}
        >
          <Icon name="settings" filled={route === 'settings'} size={22} />
        </button>
        <button className="appbar-icon" aria-label="Más" title="Mini reproductor, visualizador, temporizador…" onClick={(e) => more.open(e, playerToolsMenu())}>
          <Icon name="apps" size={22} />
        </button>
        {more.node}
        <button className="account-button appbar-avatar" onClick={() => navigate('settings')} aria-label="Cuentas y ajustes" title={youtube?.name ?? 'Cuenta'}>
          <Avatar src={youtube?.avatar ?? null} name={youtube?.name ?? null} size={32} />
        </button>
      </span>
    </header>
  )
}

const LIKED_IDS = new Set(['LM', 'sp:liked'])
/** El tipo ya va delante; se quita si el subtítulo de YouTube también lo trae. */
const LEAD_TYPE = /^((álbum|album|playlist|lista de reproducción|artista|sencillo|ep)\s*•\s*)+/i
type LibFilter = 'all' | 'playlist' | 'artist' | 'album'
const LIB_CHIPS: { id: Exclude<LibFilter, 'all'>; label: string }[] = [
  { id: 'playlist', label: 'Playlists' },
  { id: 'artist', label: 'Artistas' },
  { id: 'album', label: 'Álbumes' },
]

/** Panel izquierdo «Tu biblioteca»: tus playlists, artistas y álbumes. Se pliega a una columna de portadas. */
export function LibraryPanel() {
  const collapsed = useUi((s) => s.libCollapsed)
  const openCollection = useUi((s) => s.collection)
  const openArtist = useUi((s) => s.artist)
  const route = useUi((s) => s.route)
  const accounts = useAccounts((s) => s.accounts)
  const [items, setItems] = useState<MusicItem[] | null>(null)
  const [filter, setFilter] = useState<LibFilter>('all')
  const [query, setQuery] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    void window.dezzy.music.library().then((r) => {
      if (!alive) return
      const all = r.ok ? r.shelves.flatMap((sh) => sh.items) : []
      const seen = new Set<string>()
      const list = [...all.filter((i) => LIKED_IDS.has(i.id)), ...all.filter((i) => !LIKED_IDS.has(i.id))].filter((i) => {
        if (i.type === 'song' || i.type === 'video' || seen.has(i.id)) return false
        seen.add(i.id)
        return true
      })
      setItems(list)
    })
    return () => {
      alive = false
    }
  }, [accounts.youtube?.connectedAt, accounts.spotify?.connectedAt])

  const q = query?.trim().toLowerCase() ?? ''
  const shown = (items ?? []).filter((i) => (filter === 'all' || i.type === filter) && (!q || `${i.title} ${i.subtitle}`.toLowerCase().includes(q)))
  const isActive = (i: MusicItem) =>
    (route === 'collection' && openCollection?.id === i.id) || (route === 'artist' && !!openArtist?.id && openArtist.id === i.id)
  const typeLabel = (i: MusicItem) => (i.type === 'artist' ? 'Artista' : i.type === 'album' ? 'Álbum' : 'Playlist')

  return (
    <aside className={`panel lib${collapsed ? ' collapsed' : ''}`} aria-label="Tu biblioteca">
      <LiquidGlassLayer borderRadius={20} />
      <header className="lib-head">
        <button className="lib-title" onClick={() => useUi.getState().toggleLibrary()} title={collapsed ? 'Abrir Tu biblioteca' : 'Plegar Tu biblioteca'}>
          <Icon name={collapsed ? 'left_panel_open' : 'library_music'} filled size={24} />
          {!collapsed && <span>Tu biblioteca</span>}
        </button>
        {!collapsed && (
          <>
            <span className="grow" />
            <button className="lib-round" aria-label="Crear playlist" title="Crear playlist" onClick={() => useUi.getState().openPlaylistDialog([], null, '')}>
              <Icon name="add" size={20} />
            </button>
            <button className="lib-round" aria-label="Abrir la biblioteca completa" title="Biblioteca completa" onClick={() => useUi.getState().navigate('library')}>
              <Icon name="arrow_forward" size={20} />
            </button>
          </>
        )}
      </header>

      {!collapsed && (
        <>
          <div className="lib-chips" role="toolbar" aria-label="Filtrar la biblioteca">
            {filter !== 'all' && (
              <button className="lib-chip x" aria-label="Quitar el filtro" onClick={() => setFilter('all')}>
                <Icon name="close" size={16} />
              </button>
            )}
            {LIB_CHIPS.filter((c) => filter === 'all' || filter === c.id).map((c) => (
              <button key={c.id} className={`lib-chip${filter === c.id ? ' on' : ''}`} aria-pressed={filter === c.id} onClick={() => setFilter(filter === c.id ? 'all' : c.id)}>
                {c.label}
              </button>
            ))}
          </div>
          <div className="lib-tools">
            {query === null ? (
              <button className="lib-round sm" aria-label="Buscar en tu biblioteca" title="Buscar en tu biblioteca" onClick={() => setQuery('')}>
                <Icon name="search" size={18} />
              </button>
            ) : (
              <label className="lib-find">
                <Icon name="search" size={18} />
                <input
                  autoFocus
                  value={query}
                  placeholder="Buscar en Tu biblioteca"
                  onChange={(e) => setQuery(e.target.value)}
                  onBlur={() => !query && setQuery(null)}
                  onKeyDown={(e) => e.key === 'Escape' && setQuery(null)}
                />
              </label>
            )}
            <span className="grow" />
            <span className="lib-sort">
              Recientes <Icon name="list" size={18} />
            </span>
          </div>
        </>
      )}

      <div className="lib-list">
        {items === null &&
          [0, 1, 2, 3, 4, 5].map((k) => (
            <span key={k} className="lib-row skel" aria-hidden="true">
              <span className="skeleton lib-art" />
            </span>
          ))}
        {items !== null && shown.length === 0 && !collapsed && (
          <div className="lib-empty">
            {items.length === 0 ? (
              <>
                <b>Crea tu primera playlist</b>
                <span>Vincula Dezzy en tu móvil para ver aquí tus listas, o crea una nueva.</span>
                <button className="btn lib-cta" onClick={() => useUi.getState().openSettings('link')}>
                  Vincular el móvil
                </button>
              </>
            ) : (
              <span>No hay nada que coincida.</span>
            )}
          </div>
        )}
        {shown.map((i) => (
          <button key={i.id} className={`lib-row${isActive(i) ? ' on' : ''}`} title={collapsed ? i.title : undefined} onClick={() => openItem(i)}>
            <span className={`lib-art${i.type === 'artist' ? ' round' : ''}${LIKED_IDS.has(i.id) ? ' liked' : ''}`}>
              {LIKED_IDS.has(i.id) ? (
                <Icon name="favorite" filled size={22} />
              ) : i.thumbnail ? (
                <img src={hiRes(i.thumbnail, 120)} alt="" loading="lazy" referrerPolicy="no-referrer" />
              ) : (
                <Icon name={i.type === 'artist' ? 'person' : 'queue_music'} size={22} />
              )}
            </span>
            {!collapsed && (
              <span className="lib-text">
                <b>{i.title}</b>
                <small>{[typeLabel(i), i.subtitle.replace(LEAD_TYPE, '')].filter(Boolean).join(' • ')}</small>
              </span>
            )}
          </button>
        ))}
      </div>
    </aside>
  )
}

/** Fila de acciones propias de cada pantalla (Volver, filtros…). El buscador y la cuenta están arriba. */
export function TopBar({ children }: { children?: ReactNode }) {
  if (!children) return null
  return <div className="topbar">{children}</div>
}

/** Barra de rango con el tramo recorrido pintado (las barras nativas no lo hacen). */
export function Range({
  value,
  max,
  onChange,
  label,
  className,
  disabled,
  valueText,
}: {
  value: number
  max: number
  onChange(value: number): void
  label: string
  className?: string
  disabled?: boolean
  valueText?: string
}) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0
  return (
    <input
      type="range"
      className={`range${className ? ` ${className}` : ''}`}
      min={0}
      max={max || 1}
      step="any"
      value={Math.min(value, max || 1)}
      disabled={disabled}
      aria-label={label}
      aria-valuetext={valueText}
      style={{ '--pct': `${pct}%` } as CSSProperties}
      onChange={(e) => onChange(Number(e.target.value))}
    />
  )
}

/** Abre la lista «Me gusta» de la biblioteca; sin cuenta vinculada, la biblioteca. */
async function openLikedList(): Promise<void> {
  const r = await window.dezzy.music.library().catch(() => null)
  const liked = r?.ok ? r.shelves.flatMap((sh) => sh.items).find((i) => LIKED_IDS.has(i.id)) : undefined
  if (liked) openItem(liked)
  else useUi.getState().navigate('library')
}

/** Corazón junto a la canción que suena, con un aviso breve encima («Ver» o «Deshacer»). */
function PlayerLike({ track }: { track: Track }) {
  const liked = useLiked(track)
  const [notice, setNotice] = useState<{ id: number; liked: boolean; track: Track } | null>(null)
  const [pop, setPop] = useState(0)

  useEffect(() => {
    if (!notice) return
    const t = window.setTimeout(() => setNotice((n) => (n?.id === notice.id ? null : n)), 3000)
    return () => window.clearTimeout(t)
  }, [notice])

  // Al cambiar de canción el aviso ya no habla de lo que suena.
  useEffect(() => setNotice(null), [track.videoId, track.title])

  const toggle = (): void => {
    useLikes.getState().toggle(track)
    setPop((n) => n + 1)
    setNotice({ id: Date.now(), liked: !liked, track })
  }

  return (
    <>
      <button
        // Dos clases que se alternan: así el rebote se repite sin recrear el botón (no pierde el foco).
        className={`player-like${liked ? ' on' : ''}${pop ? (pop % 2 ? ' pop-a' : ' pop-b') : ''}`}
        aria-label={liked ? 'Quitar me gusta' : 'Me gusta'}
        aria-pressed={liked}
        title={liked ? 'Quitar me gusta' : 'Me gusta'}
        onClick={toggle}
      >
        <Icon name="favorite" filled={liked} size={22} />
      </button>
      {notice && (
        <div className="player-like-notice" role="status">
          <Icon name="favorite" filled={notice.liked} size={18} />
          <span>{notice.liked ? 'Guardada en Me gusta' : 'Quitada de Me gusta'}</span>
          {notice.liked ? (
            <button
              onClick={() => {
                setNotice(null)
                void openLikedList()
              }}
            >
              Ver
            </button>
          ) : (
            <button
              onClick={() => {
                useLikes.getState().toggle(notice.track)
                setNotice(null)
              }}
            >
              Deshacer
            </button>
          )}
        </div>
      )}
    </>
  )
}

/** Reproductor fijo. */
export function PlayerBar() {
  const p = usePlayer()
  const ui = useUi()
  const track = currentTrack(p)
  const has = track !== null
  const prevArt = has ? p.queue[p.index - 1]?.thumbnail : undefined
  const nextArt = has ? p.queue[p.index + 1]?.thumbnail : undefined
  const playing = p.status === 'playing'
  const loading = p.status === 'loading'
  const duration = p.duration || track?.duration || 0
  const volumeIcon = p.muted || p.volume === 0 ? 'volume_off' : p.volume < 0.5 ? 'volume_down' : 'volume_up'

  return (
    <footer className="player" aria-label="Reproductor">
      <LiquidGlassLayer borderRadius={24} />
      <div className="now-playing">
        <button
          className={`cover-btn${has ? ' peeks' : ''}`}
          disabled={!has}
          aria-label="Panel Reproduciendo"
          aria-pressed={ui.nowPanelOpen && !ui.queueOpen}
          title="Reproduciendo"
          onClick={() => ui.toggleNowPanel()}
        >
          {has && prevArt && (
            <span className="cover-peek prev" aria-hidden="true">
              <img src={hiRes(prevArt, 226)} alt="" referrerPolicy="no-referrer" />
            </span>
          )}
          {has && nextArt && (
            <span className="cover-peek next" aria-hidden="true">
              <img src={hiRes(nextArt, 226)} alt="" referrerPolicy="no-referrer" />
            </span>
          )}
          {track?.thumbnail ? (
            <img className="cover" src={hiRes(track.thumbnail, 226)} alt="" referrerPolicy="no-referrer" />
          ) : (
            <span className="cover cover-empty">
              <Icon name="music_note" />
            </span>
          )}
          {has && <Icon name="view_sidebar" size={18} className="cover-open" />}
        </button>
        <div className="now-playing-text">
          <b title={track?.title}>{track?.title ?? 'Nada sonando'}</b>
          {p.status === 'error' && p.error ? (
            <small className="error-text">{p.error}</small>
          ) : track ? (
            <button className="artist-link" title={track.artists} onClick={() => openArtistByName(track.artists)}>
              {track.artists}
            </button>
          ) : (
            <small>Elige una canción para empezar</small>
          )}
        </div>
        {track && <PlayerLike track={track} />}
      </div>
      <div className="controls">
        <div className="controls-buttons">
          <button
            disabled={!has}
            className={p.original ? 'on' : undefined}
            aria-label="Aleatorio"
            aria-pressed={Boolean(p.original)}
            title="Aleatorio"
            onClick={p.toggleShuffle}
          >
            <Icon name="shuffle" size={20} />
          </button>
          <button disabled={!has} aria-label="Anterior" title="Anterior" onClick={p.prev}>
            <Icon name="skip_previous" filled />
          </button>
          <button
            disabled={!has}
            className="play"
            aria-label={playing || loading ? 'Pausar' : 'Reproducir'}
            onClick={p.toggle}
          >
            {loading ? (
              <span className="spinner" aria-hidden="true" />
            ) : (
              <Icon name={playing ? 'pause' : 'play_arrow'} filled size={28} />
            )}
          </button>
          <button
            disabled={!has || (p.index >= p.queue.length - 1 && p.repeat !== 'all')}
            aria-label="Siguiente"
            title="Siguiente"
            onClick={p.next}
          >
            <Icon name="skip_next" filled />
          </button>
          <button
            disabled={!has}
            className={p.repeat !== 'off' ? 'on' : undefined}
            aria-label={p.repeat === 'one' ? 'Repetir una' : p.repeat === 'all' ? 'Repetir todo' : 'Repetir'}
            title={p.repeat === 'one' ? 'Repetir una' : p.repeat === 'all' ? 'Repetir todo' : 'Repetir'}
            onClick={p.cycleRepeat}
          >
            <Icon name={p.repeat === 'one' ? 'repeat_one' : 'repeat'} size={20} />
          </button>
        </div>
        <div className="progress">
          <span>{formatTime(p.position)}</span>
          <Seek position={p.position} duration={duration} onSeek={p.seek} disabled={!has || !duration} />
          <span>{formatTime(duration)}</span>
        </div>
      </div>
      <div className="player-extra">
        <button
          disabled={!has}
          className={ui.nowPlaying ? 'on' : undefined}
          aria-label="Letra"
          aria-pressed={ui.nowPlaying}
          title="Letra"
          onClick={() => ui.setNowPlaying(!ui.nowPlaying)}
        >
          <Icon name="mic" size={20} />
        </button>
        <button
          className={ui.codecMatrix ? 'on' : undefined}
          aria-label="Códec y Ecualizador DSP"
          aria-pressed={ui.codecMatrix}
          title="Matrix de Códec y DSP"
          onClick={() => ui.setCodecMatrix(!ui.codecMatrix)}
        >
          <Icon name="equalizer" size={20} />
        </button>
        <button
          className={ui.queueOpen ? 'on' : undefined}
          aria-label="Cola"
          aria-pressed={ui.queueOpen}
          title="Cola"
          onClick={() => ui.toggleQueue()}
        >
          <Icon name="queue_music" size={20} />
        </button>
        <DevicesButton />
        <button aria-label={p.muted ? 'Activar sonido' : 'Silenciar'} title="Volumen" onClick={p.toggleMute}>
          <Icon name={volumeIcon} size={20} />
        </button>
        <Range
          className="volume"
          value={p.muted ? 0 : p.volume}
          max={1}
          label="Volumen"
          valueText={`${Math.round((p.muted ? 0 : p.volume) * 100)} %`}
          onChange={p.setVolume}
        />
      </div>
    </footer>
  )
}

