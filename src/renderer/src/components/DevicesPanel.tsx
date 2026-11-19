import { useEffect, useRef, useState, type CSSProperties } from 'react'
import type { ConnectDevice, ConnectMode } from '@shared/connect'
import { describe, rememberedMode, useConnect } from '../store/connect'
import { usePlayer } from '../store/player'
import { useUi } from '../store/ui'
import { Icon } from './Icon'

const deviceIcon = (kind: string): string => (kind === 'phone' ? 'smartphone' : 'computer')

function Slider({
  value,
  min,
  max,
  step,
  label,
  valueText,
  onChange,
}: {
  value: number
  min: number
  max: number
  step: number
  label: string
  valueText: string
  onChange(value: number): void
}) {
  const pct = ((value - min) / (max - min)) * 100
  return (
    <input
      type="range"
      className="range"
      min={min}
      max={max}
      step={step}
      value={value}
      aria-label={label}
      aria-valuetext={valueText}
      style={{ '--pct': `${pct}%` } as CSSProperties}
      onChange={(e) => onChange(Number(e.target.value))}
    />
  )
}

/** Botón «Dispositivos» del reproductor con su panel. */
export function DevicesButton() {
  const [open, setOpen] = useState(false)
  const role = useConnect((s) => s.role)
  const peer = useConnect((s) => s.conn.peer)
  const wrap = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    if (!open) return
    useConnect.getState().search()
    const onDown = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  const active = Boolean(peer && role)
  return (
    <span className="devices-wrap" ref={wrap}>
      <button
        aria-label={active && peer ? `Dispositivos, conectado a ${peer.name}` : 'Conectar a un dispositivo'}
        aria-expanded={open}
        title="Conectar a un dispositivo"
        className={active || open ? 'on' : undefined}
        onClick={() => setOpen((v) => !v)}
      >
        <Icon name="devices" size={20} filled={active} />
      </button>
      {open && <DevicesPanel onClose={() => setOpen(false)} />}
    </span>
  )
}

function DevicesPanel({ onClose }: { onClose(): void }) {
  const conn = useConnect((s) => s.conn)
  const role = useConnect((s) => s.role)
  const busy = useConnect((s) => s.busy)
  const drift = useConnect((s) => s.drift)
  const offset = useConnect((s) => s.offset)
  const peerVolume = useConnect((s) => s.peerVolume)
  const notice = useConnect((s) => s.notice)
  const volume = usePlayer((s) => (s.muted ? 0 : s.volume))
  const openSettings = useUi((s) => s.openSettings)
  const navigate = useUi((s) => s.navigate)
  const [choosing, setChoosing] = useState<string | null>(null)
  const [remember, setRemember] = useState(false)
  const [menuFor, setMenuFor] = useState<string | null>(null)

  const peer = conn.peer
  const others = conn.devices.filter((d) => d.id !== peer?.id)
  const available = others.filter((d) => d.available)
  const away = others.filter((d) => !d.available)
  const both = role === 'leader' || role === 'follower'
  const playingHere = role !== 'remote'
  const store = useConnect.getState()

  const pick = (device: ConnectDevice) => {
    const mode = rememberedMode(device.id)
    if (mode) void store.connectTo(device.id, mode)
    else {
      setChoosing(device.id)
      setRemember(false)
    }
  }

  const go = (id: string, mode: ConnectMode) => {
    setChoosing(null)
    void store.connectTo(id, mode, remember)
  }

  let status: string
  if (!conn.ready) status = 'Falta la clave de tu móvil'
  else if (conn.error) status = conn.error
  else if (peer) status = describe(role, peer.name) ?? `Conectado a ${peer.name}`
  else if (conn.searching && !available.length) status = 'Buscando en tu red…'
  else status = available.length === 1 ? '1 dispositivo en tu red' : `${available.length} dispositivos en tu red`

  return (
    <div className="devices-panel" role="dialog" aria-label="Conectar a un dispositivo">
      <header className="devices-head">
        <div>
          <h2>Conectar a un dispositivo</h2>
          <small className={conn.error ? 'error' : undefined}>{status}</small>
        </div>
        <button
          className="icon-btn"
          aria-label="Buscar de nuevo"
          title="Buscar de nuevo"
          disabled={!conn.ready || conn.searching}
          onClick={() => store.search()}
        >
          <Icon name="refresh" size={20} className={conn.searching ? 'spin' : undefined} />
        </button>
      </header>

      {notice && (
        <div className="devices-notice" role="status">
          <Icon name="info" size={18} />
          <span>{notice}</span>
          <button aria-label="Cerrar aviso" onClick={() => store.clearNotice()}>
            <Icon name="close" size={16} />
          </button>
        </div>
      )}

      {!conn.ready ? (
        <div className="devices-empty">
          <Icon name="link" size={32} />
          <b>Vincula el móvil otra vez</b>
          <p>
            Para encontrar tus otros Dezzy, este ordenador necesita la clave de grupo que da el móvil al vincularlo.
            Actualiza Dezzy en el móvil y vuelve a escanear el código.
          </p>
          <button
            className="btn filled"
            onClick={() => {
              onClose()
              openSettings('link')
            }}
          >
            Vincular
          </button>
        </div>
      ) : (
        <>
          <ul className="devices-list">
            <li className={`device-row${playingHere ? ' current' : ''}`}>
              <button
                className="device-main"
                disabled={role !== 'remote'}
                onClick={() => store.bringHere()}
              >
                <span className="device-icon">
                  <Icon name="computer" size={22} filled={playingHere} />
                </span>
                <span className="device-text">
                  <b>Este ordenador</b>
                  <small>
                    {role === 'remote'
                      ? 'Toca para traer la música aquí'
                      : role === 'host'
                        ? `Suena aquí · lo controla ${peer?.name ?? ''}`
                        : 'Suena aquí'}
                  </small>
                </span>
                {playingHere && <Icon name="volume_up" size={20} className="device-live" />}
              </button>
              <button
                className="icon-btn"
                aria-label="Salida de audio"
                title="Salida de audio"
                onClick={() => {
                  onClose()
                  openSettings('player')
                }}
              >
                <Icon name="speaker" size={20} />
              </button>
            </li>
            {both && (
              <li className="device-sub">
                <Icon name="volume_down" size={18} />
                <Slider
                  value={volume}
                  min={0}
                  max={1}
                  step={0.01}
                  label="Volumen de este ordenador"
                  valueText={`${Math.round(volume * 100)} %`}
                  onChange={(v) => usePlayer.getState().setVolume(v)}
                />
              </li>
            )}

            {peer && role && (
              <>
                <li className="device-row current peer">
                  <div className="device-main">
                    <span className="device-icon">
                      <Icon name={deviceIcon(peer.kind)} size={22} filled />
                    </span>
                    <span className="device-text">
                      <b>{peer.name}</b>
                      <small>
                        {role === 'remote'
                          ? 'Suena allí · controlas desde aquí'
                          : role === 'host'
                            ? 'Te está controlando'
                            : 'Suena a la vez'}
                        {conn.rtt !== null && ` · ${conn.rtt} ms`}
                      </small>
                    </span>
                    {role !== 'host' && <Icon name="volume_up" size={20} className="device-live" />}
                  </div>
                  <button
                    className="icon-btn"
                    aria-label={role === 'host' ? 'Desconectar' : `Dejar de usar ${peer.name}`}
                    title={role === 'host' ? 'Desconectar' : 'Quitar'}
                    onClick={() => (role === 'host' ? store.release() : store.dropPeer())}
                  >
                    <Icon name="close" size={20} />
                  </button>
                </li>
                {(role === 'remote' || role === 'leader') && (
                  <li className="device-sub">
                    <Icon name="volume_down" size={18} />
                    <Slider
                      value={role === 'remote' ? volume : (peerVolume ?? 0.8)}
                      min={0}
                      max={1}
                      step={0.01}
                      label={`Volumen de ${peer.name}`}
                      valueText={`${Math.round((role === 'remote' ? volume : (peerVolume ?? 0.8)) * 100)} %`}
                      onChange={(v) =>
                        role === 'remote' ? usePlayer.getState().setVolume(v) : store.setPeerVolume(v)
                      }
                    />
                  </li>
                )}
                {both && (
                  <li className="devices-sync">
                    <div className="sync-head">
                      <span>Sincronía</span>
                      <span className={`sync-pill${drift !== null && Math.abs(drift) > 40 ? ' warn' : ''}`}>
                        {drift === null ? 'Midiendo…' : `${drift > 0 ? '+' : ''}${drift} ms`}
                      </span>
                    </div>
                    <label className="sync-adjust">
                      <span>Ajustar sincronía</span>
                      <Slider
                        value={offset}
                        min={-300}
                        max={300}
                        step={10}
                        label="Ajustar sincronía"
                        valueText={`${offset} ms`}
                        onChange={(v) => store.setOffset(v)}
                      />
                      <small>{offset === 0 ? 'Sin ajuste' : `${offset > 0 ? '+' : ''}${offset} ms`}</small>
                    </label>
                    <p className="sync-hint">Si uno suena antes que el otro, mueve el ajuste hasta que coincidan.</p>
                  </li>
                )}
              </>
            )}
          </ul>

          {available.length > 0 && <h3 className="devices-section">En tu red</h3>}
          <ul className="devices-list">
            {available.map((device) => (
              <li key={device.id} className="device-block">
                <div className="device-row">
                  <button
                    className="device-main"
                    disabled={Boolean(busy)}
                    aria-expanded={choosing === device.id}
                    onClick={() => (choosing === device.id ? setChoosing(null) : pick(device))}
                  >
                    <span className="device-icon">
                      <Icon name={deviceIcon(device.kind)} size={22} />
                    </span>
                    <span className="device-text">
                      <b>{device.name}</b>
                      <small>
                        {busy === device.id
                          ? 'Conectando…'
                          : device.kind === 'phone'
                            ? 'Dezzy para Android'
                            : 'Dezzy para PC'}
                      </small>
                    </span>
                  </button>
                  <DeviceMenu
                    open={menuFor === device.id}
                    onToggle={() => setMenuFor(menuFor === device.id ? null : device.id)}
                    onForget={() => {
                      setMenuFor(null)
                      store.forget(device.id)
                    }}
                  />
                </div>
                {choosing === device.id && (
                  <div className="device-modes">
                    <button className="mode" onClick={() => go(device.id, 'there')}>
                      <Icon name={deviceIcon(device.kind)} size={22} />
                      <span>
                        <b>Sólo en {device.name}</b>
                        <small>Aquí se queda el mando</small>
                      </span>
                    </button>
                    <button className="mode" onClick={() => go(device.id, 'both')}>
                      <Icon name="devices" size={22} />
                      <span>
                        <b>En ambos a la vez</b>
                        <small>Suena aquí y allí, sincronizado</small>
                      </span>
                    </button>
                    <label className="remember">
                      <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
                      Recordar mi elección
                    </label>
                  </div>
                )}
              </li>
            ))}
            {away.map((device) => (
              <li key={device.id} className="device-row away">
                <div className="device-main">
                  <span className="device-icon">
                    <Icon name={deviceIcon(device.kind)} size={22} />
                  </span>
                  <span className="device-text">
                    <b>{device.name}</b>
                    <small>No está en tu red ahora</small>
                  </span>
                </div>
                <DeviceMenu
                  open={menuFor === device.id}
                  onToggle={() => setMenuFor(menuFor === device.id ? null : device.id)}
                  onForget={() => {
                    setMenuFor(null)
                    store.forget(device.id)
                  }}
                />
              </li>
            ))}
          </ul>

          {!peer && !available.length && !conn.searching && (
            <div className="devices-empty">
              <Icon name="wifi_find" size={32} />
              <b>No hay dispositivos a la vista</b>
              <ul className="devices-tips">
                <li>Que estén en la misma Wi‑Fi que este ordenador.</li>
                <li>Abre Dezzy en el móvil o en el otro ordenador.</li>
                <li>Tienen que estar vinculados con el mismo móvil.</li>
                <li>Si Windows preguntó, permite Dezzy en redes privadas.</li>
              </ul>
              <div className="devices-empty-actions">
                <button className="btn outlined" onClick={() => store.search()}>
                  Buscar de nuevo
                </button>
                <button
                  className="btn text"
                  onClick={() => {
                    onClose()
                    openSettings('link')
                  }}
                >
                  Vincular
                </button>
              </div>
            </div>
          )}
        </>
      )}

      <footer className="devices-foot">
        {role === 'remote' ? (
          <button className="btn tonal" onClick={() => store.alsoHere()}>
            <Icon name="add" size={18} /> Sonar también aquí
          </button>
        ) : both && role === 'leader' ? (
          <button className="btn text" onClick={() => store.stopHere()}>
            Dejar de sonar aquí
          </button>
        ) : (
          <button
            className="btn text"
            onClick={() => {
              onClose()
              navigate('together')
            }}
          >
            <Icon name="groups" size={18} /> Escuchar juntos con amigos
          </button>
        )}
      </footer>
    </div>
  )
}

function DeviceMenu({ open, onToggle, onForget }: { open: boolean; onToggle(): void; onForget(): void }) {
  return (
    <span className="device-menu">
      <button className="icon-btn" aria-label="Más opciones" aria-expanded={open} onClick={onToggle}>
        <Icon name="more_vert" size={20} />
      </button>
      {open && (
        <div className="device-menu-pop" role="menu">
          <button role="menuitem" onClick={onForget}>
            <Icon name="delete" size={18} /> Olvidar este dispositivo
          </button>
        </div>
      )}
    </span>
  )
}

/** Franja encima del reproductor mientras hay otro dispositivo en juego. */
export function ConnectStrip() {
  const role = useConnect((s) => s.role)
  const peer = useConnect((s) => s.conn.peer)
  const notice = useConnect((s) => s.notice)
  const store = useConnect.getState()

  if (peer && role) {
    const text = describe(role, peer.name)
    const kind = role === 'host' ? 'ctrl' : role === 'remote' ? 'remote' : 'both'
    return (
      <div className={`connect-strip ${kind}`} role="status">
        <Icon name={role === 'host' ? 'settings_remote' : role === 'remote' ? deviceIcon(peer.kind) : 'devices'} size={18} />
        <span>{text}</span>
        {role === 'remote' && (
          <button onClick={() => store.bringHere()}>Traer aquí</button>
        )}
        {(role === 'leader' || role === 'follower') && (
          <button onClick={() => store.stopHere()}>Sólo en {peer.name}</button>
        )}
        <button onClick={() => (role === 'host' ? store.release() : store.dropPeer())}>Desconectar</button>
      </div>
    )
  }
  if (notice) {
    return (
      <div className="connect-strip notice" role="status">
        <Icon name="info" size={18} />
        <span>{notice}</span>
        <button onClick={() => store.clearNotice()}>Vale</button>
      </div>
    )
  }
  return null
}
