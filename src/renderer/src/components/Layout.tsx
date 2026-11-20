import { SOCIAL_ENABLED } from '@shared/features'
import type { CSSProperties, ReactNode } from 'react'
import { hiRes } from '../lib/art'
import { useAccounts } from '../store/accounts'
import { currentTrack, formatTime, usePlayer } from '../store/player'
import { useUi, type Route } from '../store/ui'
import { useTogether } from '../store/together'
import { Avatar } from './Brand'
import { Icon } from './Icon'
import { AppIcon } from './AppIcon'
import { DevicesButton } from './DevicesPanel'
import { openArtistByName } from '../lib/open'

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

const NAV: { route: Route; label: string; icon: string }[] = [
  { route: 'home', label: 'Inicio', icon: 'home' },
  { route: 'search', label: 'Buscar', icon: 'search' },
  { route: 'library', label: 'Biblioteca', icon: 'library_music' },
  { route: 'map', label: 'Mapa musical', icon: 'public' },
  { route: 'rankings', label: 'Rankings', icon: 'leaderboard' },
  ...(SOCIAL_ENABLED ? [{ route: 'social' as Route, label: 'Social', icon: 'group' }] : []),
  { route: 'together', label: 'Escuchar juntos', icon: 'groups' },
  { route: 'downloads', label: 'Descargas', icon: 'download' },
]

/** Pantallas que cuelgan de otra entrada de la barra (se marca la de arriba). */
const PARENT: Partial<Record<Route, Route>> = { stats: 'library', timemachine: 'home' }

export function Sidebar() {
  const route = useUi((s) => s.route)
  const navigate = useUi((s) => s.navigate)
  return (
    <aside className="panel sidebar">
      <nav className="nav" aria-label="Secciones">
        {NAV.map((item) => {
          const active = item.route === (PARENT[route] ?? route)
          return (
            <button
              key={item.route}
              className={`nav-item${active ? ' active' : ''}`}
              aria-current={active ? 'page' : undefined}
              title={item.label}
              onClick={() => navigate(item.route)}
            >
              <Icon name={item.icon} filled={active} />
              {item.label}
            </button>
          )
        })}
      </nav>
      <div className="sidebar-spacer" />
      <nav className="nav">
        <button
          className={`nav-item${route === 'settings' ? ' active' : ''}`}
          aria-current={route === 'settings' ? 'page' : undefined}
          onClick={() => navigate('settings')}
        >
          <Icon name="settings" filled={route === 'settings'} />
          Ajustes
        </button>
      </nav>
    </aside>
  )
}

export function TopBar({ children }: { children?: ReactNode }) {
  const youtube = useAccounts((s) => s.accounts.youtube)
  const navigate = useUi((s) => s.navigate)
  return (
    <div className="topbar">
      <button className="search-field" onClick={() => navigate('search')}>
        <Icon name="search" />
        <span>Canciones, artistas, letras…</span>
        <kbd>Ctrl K</kbd>
      </button>
      {children}
      <span className="grow" />
      <button className="account-button" onClick={() => navigate('settings')} aria-label="Cuentas y ajustes">
        <Avatar src={youtube?.avatar ?? null} name={youtube?.name ?? null} />
      </button>
    </div>
  )
}

/** Barra de rango con el tramo recorrido pintado (las barras nativas no lo hacen). */
function Range({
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
      <div className="now-playing">
        <button className="cover-btn" disabled={!has} aria-label="Abrir Reproduciendo" title="Abrir Reproduciendo" onClick={() => ui.setNowPlaying(true)}>
          {has && (
            <span className={`cover-peek prev${prevArt ? '' : ' empty'}`} aria-hidden="true">
              {prevArt && <img src={hiRes(prevArt, 226)} alt="" referrerPolicy="no-referrer" />}
            </span>
          )}
          {has && (
            <span className={`cover-peek next${nextArt ? '' : ' empty'}`} aria-hidden="true">
              {nextArt && <img src={hiRes(nextArt, 226)} alt="" referrerPolicy="no-referrer" />}
            </span>
          )}
          {track?.thumbnail ? (
            <img className="cover" src={hiRes(track.thumbnail, 226)} alt="" referrerPolicy="no-referrer" />
          ) : (
            <span className="cover cover-empty">
              <Icon name="music_note" />
            </span>
          )}
          {has && <Icon name="open_in_full" size={18} className="cover-open" />}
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
          <Range
            className="seek"
            value={p.position}
            max={duration}
            disabled={!has || !duration}
            label="Posición"
            valueText={`${formatTime(p.position)} de ${formatTime(duration)}`}
            onChange={p.seek}
          />
          <span>{formatTime(duration)}</span>
        </div>
      </div>
      <div className="player-extra">
        <button
          className={ui.nowPanelOpen && !ui.queueOpen ? 'on' : undefined}
          aria-label="Panel Reproduciendo"
          aria-pressed={ui.nowPanelOpen && !ui.queueOpen}
          title="Reproduciendo"
          onClick={() => ui.toggleNowPanel()}
        >
          <Icon name="view_sidebar" size={20} />
        </button>
        <button disabled={!has} aria-label="Letras" title="Letras" onClick={() => ui.setNowPlaying(true)}>
          <Icon name="lyrics" size={20} />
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
        <TogetherButton />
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

/** Abre «Escuchar juntos»; se marca cuando hay una sala activa. */
function TogetherButton() {
  const navigate = useUi((s) => s.navigate)
  const inRoom = useTogether((s) => s.state.status === 'in-room')
  return (
    <button
      aria-label={inRoom ? 'Escuchar juntos, en una sala' : 'Escuchar juntos'}
      title="Escuchar juntos"
      className={inRoom ? 'on' : undefined}
      onClick={() => navigate('together')}
    >
      <Icon name="groups" size={20} filled={inRoom} />
    </button>
  )
}
