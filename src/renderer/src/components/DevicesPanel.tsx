import { createPortal } from 'react-dom'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import type { CastDevice, CastDisplayMode, CastKind } from '@shared/cast'
import { useCast } from '../store/cast'
import { describe, hasLivePlayback, useConnect } from '../store/connect'
import { usePlayer } from '../store/player'
import { useUi } from '../store/ui'
import { Icon } from './Icon'

const deviceIcon = (kind: string): string => (kind === 'phone' ? 'smartphone' : 'computer')

const castIcon = (kind: CastKind): string => (kind === 'tv' ? 'tv' : kind === 'group' ? 'speaker_group' : 'speaker')

function castLabel(device: CastDevice): string {
  if (device.kind === 'group') return 'Grupo de altavoces'
  const kind = device.kind === 'tv' ? 'Tele' : 'Altavoz'
  return device.model && !/^google cast$/i.test(device.model) ? `${kind} · ${device.model}` : kind
}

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

/**
 * Botón «Dispositivos» con su panel. `top`: en la barra de «Reproduciendo», con el panel
 * hacia abajo; por defecto, en la barra del reproductor, hacia arriba.
 */
export function DevicesButton({ variant = 'bar' }: { variant?: 'bar' | 'top' } = {}) {
  const [open, setOpen] = useState(false)
  const role = useConnect((s) => s.role)
  const members = useConnect((s) => s.members)
  const hub = useConnect((s) => s.hub)
  const devices = useConnect((s) => s.conn.devices)
  const castSession = useCast((s) => s.session)
  const wifi = useCast((s) => s.wifi)
  const wrap = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    if (!open) return
    if (useConnect.getState().conn.ready) useConnect.getState().search()
    useCast.getState().search()
    const onDown = (e: MouseEvent) => {
      // El panel lateral vive fuera del botón (portal), así que también cuenta como «dentro».
      const t = e.target as Element
      if (!wrap.current?.contains(t) && !t.closest?.('.devices-panel')) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  const casting = castSession !== null || wifi.clientCount > 0 || wifi.activeDlnaId !== null
  const others = members.length ? members.map((m) => m.name).join(', ') : (hub?.name ?? null)
  const active = Boolean(role && others) || casting
  const remotePlaying = !active ? devices.find((d) => d.available && d.now?.playing) : undefined
  const label = castSession
    ? `Dispositivos, transmitiendo a ${castSession.name}`
    : wifi.activeDlnaId || wifi.clientCount > 0
      ? 'Dispositivos, transmitiendo por Wi‑Fi Cast'
      : active && others
        ? `Dispositivos, conectado a ${others}`
        : remotePlaying?.now
          ? `${remotePlaying.name} está reproduciendo «${remotePlaying.now.title}»`
          : 'Conectar a un dispositivo'
  const on = active || open
  return (
    <span className="devices-wrap" ref={wrap}>
      <button
        aria-label={label}
        aria-expanded={open}
        title={label}
        className={variant === 'top' ? `dzib${on ? ' on' : ''}` : on ? 'on' : undefined}
        onClick={() => setOpen((v) => !v)}
      >
        <Icon name={casting ? 'cast_connected' : 'devices'} size={variant === 'top' ? 24 : 20} filled={active} />
        {remotePlaying && <span className="devices-live-dot" aria-hidden="true" />}
      </button>
      {open &&
        (variant === 'top' ? (
          <DevicesPanel down onClose={() => setOpen(false)} />
        ) : (
          // Desde la barra de abajo se abre como panel lateral (boceto B), fuera de la barra
          // para que su cristal o sus transformaciones no lo encierren.
          createPortal(<DevicesPanel side onClose={() => setOpen(false)} />, document.body)
        ))}
    </span>
  )
}

function DevicesPanel({ onClose, down = false, side = false }: { onClose(): void; down?: boolean; side?: boolean }) {
  const conn = useConnect((s) => s.conn)
  const role = useConnect((s) => s.role)
  const members = useConnect((s) => s.members)
  const hub = useConnect((s) => s.hub)
  const controlAll = useConnect((s) => s.controlAll)
  const busy = useConnect((s) => s.busy)
  const drift = useConnect((s) => s.drift)
  const notice = useConnect((s) => s.notice)
  const volume = usePlayer((s) => (s.muted ? 0 : s.volume))
  const openSettings = useUi((s) => s.openSettings)
  const navigate = useUi((s) => s.navigate)
  const [menuFor, setMenuFor] = useState<string | null>(null)
  const [syncFor, setSyncFor] = useState<string | null>(null)
  const castSession = useCast((s) => s.session)
  const castSearching = useCast((s) => s.searching)
  const castDevices = useCast((s) => s.devices)
  const castError = useCast((s) => s.error)
  const casting = castSession !== null

  const center = role === 'leader' || role === 'remote'
  const taken = new Set([...members.map((m) => m.id), ...(hub ? [hub.id] : [])])
  const others = conn.devices.filter((d) => !taken.has(d.id))
  const available = others.filter((d) => d.available)
  const away = others.filter((d) => !d.available)
  const playingHere = role !== 'remote' && !casting
  const localLive = hasLivePlayback()
  const localPlaying = usePlayer((s) => s.status === 'playing' || s.status === 'loading')
  const full = members.length >= 3
  const store = useConnect.getState()

  let status: string
  if (castSession) {
    status = castSession.status === 'connecting' ? `Conectando con ${castSession.name}…` : `Transmitiendo a ${castSession.name}`
  } else if (!conn.ready && castDevices.length) status = castDevices.length === 1 ? '1 tele o altavoz en tu red' : `${castDevices.length} teles y altavoces en tu red`
  else if (!conn.ready) status = 'Falta la clave de tu móvil'
  else if (conn.error) status = conn.error
  else if (role) status = describe() ?? 'Conectado'
  else if (conn.searching && !available.length) status = 'Buscando en tu red…'
  else status = available.length === 1 ? '1 dispositivo en tu red' : `${available.length} dispositivos en tu red`

  const rttOf = (id: string): number | null => conn.peers.find((p) => p.id === id)?.rtt ?? null

  return (
    <div className={`devices-panel${down ? ' down' : ''}${side ? ' side' : ''}`} role="dialog" aria-label="Conectar a un dispositivo">
      <header className="devices-head">
        <div>
          <h2>Conectar a un dispositivo</h2>
          <small className={conn.error ? 'error' : undefined}>{status}</small>
        </div>
        <button
          className="icon-btn"
          aria-label="Buscar de nuevo"
          title="Buscar de nuevo"
          disabled={conn.searching || castSearching}
          onClick={() => {
            if (conn.ready) store.search()
            useCast.getState().search()
          }}
        >
          <Icon name="refresh" size={20} className={conn.searching || castSearching ? 'spin' : undefined} />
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
          {center && members.length > 0 && <h3 className="devices-section">Suena en</h3>}
          <ul className="devices-list">
            <li className={`device-row${playingHere ? ' current' : ''}`}>
              <button
                className="device-main"
                disabled={role !== 'remote' && !casting}
                onClick={() => (casting ? useCast.getState().bringHere() : store.bringHere())}
              >
                <span className="device-icon">
                  <Icon name="computer" size={22} filled={playingHere} />
                </span>
                <span className="device-text">
                  <b>Este ordenador</b>
                  <small>
                    {casting
                      ? 'Toca para traer la música aquí'
                      : role === 'remote'
                        ? 'Haces de mando · toca para traer la música aquí'
                        : role === 'host'
                          ? `Suena aquí · lo controla ${hub?.name ?? ''}`
                          : role === 'follower'
                            ? `Suena a la vez que ${hub?.name ?? ''}`
                            : 'Suena aquí'}
                  </small>
                </span>
                {playingHere && !center && <Icon name="volume_up" size={20} className="device-live" />}
              </button>
              {center && members.length > 0 ? (
                <input
                  type="checkbox"
                  className="device-check"
                  aria-label="Que suene en este ordenador"
                  checked={playingHere}
                  onChange={(e) => store.setHere(e.target.checked)}
                />
              ) : (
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
              )}
            </li>
            {(role === 'leader' || role === 'follower') && (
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

            {center &&
              members.map((m) => {
                const vol = m.volume ?? (m.host ? volume : 0.8)
                const rtt = rttOf(m.id)
                return (
                  <li key={m.id} className="device-block">
                    <div className="device-row current peer">
                      <button
                        className="device-main"
                        disabled={m.host && members.length === 1}
                        title={m.host ? undefined : `Que suene sólo en ${m.name}`}
                        onClick={() => void store.moveTo(m.id)}
                      >
                        <span className="device-icon">
                          <Icon name={deviceIcon(m.kind)} size={22} filled />
                        </span>
                        <span className="device-text">
                          <b>{m.name}</b>
                          <small>
                            {m.host
                              ? 'Suena aquí · lo controlas desde este ordenador'
                              : m.drift === null
                                ? 'Suena a la vez · midiendo…'
                                : `Suena a la vez · ${m.drift > 0 ? '+' : ''}${m.drift} ms`}
                            {rtt !== null && ` · ${rtt} ms de red`}
                          </small>
                        </span>
                      </button>
                      {!m.host && (
                        <button
                          className={`icon-btn${syncFor === m.id ? ' on' : ''}`}
                          aria-label={`Ajustar sincronía de ${m.name}`}
                          title="Ajustar sincronía"
                          aria-expanded={syncFor === m.id}
                          onClick={() => setSyncFor(syncFor === m.id ? null : m.id)}
                        >
                          <Icon name="sync" size={20} />
                        </button>
                      )}
                      <input
                        type="checkbox"
                        className="device-check"
                        aria-label={`Que suene en ${m.name}`}
                        checked
                        onChange={() => void store.setPlaying(m.id, false)}
                      />
                    </div>
                    <div className="device-sub">
                      <Icon name="volume_down" size={18} />
                      <Slider
                        value={vol}
                        min={0}
                        max={1}
                        step={0.01}
                        label={`Volumen de ${m.name}`}
                        valueText={`${Math.round(vol * 100)} %`}
                        onChange={(v) => store.setMemberVolume(m.id, v)}
                      />
                    </div>
                    {syncFor === m.id && !m.host && (
                      <div className="devices-sync">
                        <label className="sync-adjust">
                          <span>Ajustar sincronía</span>
                          <Slider
                            value={m.offset}
                            min={-300}
                            max={300}
                            step={10}
                            label={`Ajustar sincronía de ${m.name}`}
                            valueText={`${m.offset} ms`}
                            onChange={(v) => store.setOffset(m.id, v)}
                          />
                          <small>{m.offset === 0 ? 'Sin ajuste' : `${m.offset > 0 ? '+' : ''}${m.offset} ms`}</small>
                        </label>
                        <p className="sync-hint">Si suena antes o después que este ordenador, mueve el ajuste hasta que coincidan.</p>
                      </div>
                    )}
                  </li>
                )
              })}

            {hub && (role === 'host' || role === 'follower') && (
              <li className="device-row current peer">
                <div className="device-main">
                  <span className="device-icon">
                    <Icon name={deviceIcon(conn.peers.find((p) => p.id === hub.id)?.kind ?? 'phone')} size={22} filled />
                  </span>
                  <span className="device-text">
                    <b>{hub.name}</b>
                    <small>
                      {role === 'host' ? 'Te está controlando' : drift === null ? 'Marca el paso · midiendo…' : `Marca el paso · ${drift > 0 ? '+' : ''}${drift} ms`}
                      {rttOf(hub.id) !== null && ` · ${rttOf(hub.id)} ms de red`}
                    </small>
                  </span>
                </div>
                <button
                  className="icon-btn"
                  aria-label={role === 'host' ? 'Desconectar' : 'Dejar de sonar aquí'}
                  title={role === 'host' ? 'Desconectar' : 'Dejar de sonar aquí'}
                  onClick={() => (role === 'host' ? store.release() : store.stopHere())}
                >
                  <Icon name="close" size={20} />
                </button>
              </li>
            )}
          </ul>

          {hub && role === 'follower' && (
            <p className="devices-hint">
              <Icon name={hub.controlAll ? 'group' : 'person'} size={16} />
              {hub.controlAll
                ? 'Puedes cambiar la música desde aquí: se cambia en todos.'
                : `Sólo ${hub.name} puede cambiar la música.`}
            </p>
          )}

          {center && members.length > 0 && (
            <label className="devices-control">
              <span>
                <b>Todos pueden cambiar la música</b>
                <small>
                  {controlAll
                    ? 'Cualquiera puede pausar o cambiar de canción, de uno en uno: gana el último.'
                    : 'Los demás sólo escuchan; la música se cambia desde este ordenador.'}
                </small>
              </span>
              <input type="checkbox" className="switch" checked={controlAll} onChange={(e) => store.setControlAll(e.target.checked)} />
            </label>
          )}

          {available.length > 0 && <h3 className="devices-section">{center && members.length ? 'Añadir' : 'Tus Dezzy'}</h3>}
          <ul className="devices-list">
            {available.map((device) => {
              const now = device.now
              const primaryJoins = Boolean(now && !localPlaying)
              return (
                <li key={device.id} className={`device-block${now ? ' has-now' : ''}`}>
                  <div className="device-row">
                    <button
                      className="device-main"
                      disabled={Boolean(busy)}
                      title={
                        primaryJoins
                          ? `Entrar y controlar lo que suena en ${device.name}`
                          : `Que suene sólo en ${device.name}`
                      }
                      onClick={() => void (primaryJoins ? store.joinRemote(device.id) : store.moveTo(device.id))}
                    >
                      <span className="device-icon">
                        <Icon name={deviceIcon(device.kind)} size={22} />
                      </span>
                      <span className="device-text">
                        <b>
                          {device.name}
                          {now?.playing && <span className="device-now-badge">Sonando</span>}
                        </b>
                        <small>
                          {busy === device.id
                            ? 'Conectando…'
                            : now
                              ? `${now.playing ? '▶' : '⏸'} ${now.title}${now.artists ? ` · ${now.artists}` : ''}`
                              : device.kind === 'phone'
                                ? 'Dezzy para Android · toca para pasar la música'
                                : 'Dezzy para PC · toca para pasar la música'}
                        </small>
                      </span>
                    </button>
                    <input
                      type="checkbox"
                      className="device-check"
                      aria-label={
                        !localLive && now
                          ? `Escuchar aquí también lo de ${device.name}`
                          : `Que suene también en ${device.name}`
                      }
                      title={
                        full
                          ? 'Ya suena en 4 dispositivos, el máximo'
                          : !localLive && now
                            ? `Escuchar aquí también lo de ${device.name}`
                            : `Que suene también en ${device.name}`
                      }
                      disabled={Boolean(busy) || full || role === 'host' || casting}
                      checked={false}
                      onChange={() => void store.setPlaying(device.id, true)}
                    />
                    <DeviceMenu
                      open={menuFor === device.id}
                      onToggle={() => setMenuFor(menuFor === device.id ? null : device.id)}
                      onForget={() => {
                        setMenuFor(null)
                        store.forget(device.id)
                      }}
                    />
                  </div>
                  {now && (
                    <div className="device-now-actions">
                      <button
                        type="button"
                        className="chip"
                        disabled={Boolean(busy)}
                        title={`Controlar la música de ${device.name} desde este ordenador`}
                        onClick={() => void store.joinRemote(device.id)}
                      >
                        <Icon name="settings_remote" size={15} />
                        Controlar
                      </button>
                      <button
                        type="button"
                        className="chip"
                        disabled={Boolean(busy)}
                        title={`Continuar esta canción en este ordenador`}
                        onClick={() => void store.pullFrom(device.id)}
                      >
                        <Icon name="download" size={15} />
                        Reproducir aquí
                      </button>
                      {localLive && (
                        <button
                          type="button"
                          className="chip"
                          disabled={Boolean(busy)}
                          title={`Pasar lo que suena aquí a ${device.name}`}
                          onClick={() => void store.moveTo(device.id)}
                        >
                          <Icon name="send" size={15} />
                          Pasar la mía
                        </button>
                      )}
                    </div>
                  )}
                </li>
              )
            })}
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

          {!role && !available.length && !conn.searching && !castDevices.length && !casting && (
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

      <CastSection blocked={role === 'remote'} error={castError} />
      <WifiCastSection />

      <footer className="devices-foot">
        {center && members.length > 0 ? (
          <button className="btn text" onClick={() => store.dropPeer()}>
            <Icon name="close" size={18} /> Desconectar todos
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

/** «Teles y altavoces» (boceto B): Chromecast, Google TV y altavoces Nest de la red. */
function CastSection({ blocked, error }: { blocked: boolean; error: string | null }) {
  const devices = useCast((s) => s.devices)
  const session = useCast((s) => s.session)
  const volume = usePlayer((s) => (s.muted ? 0 : s.volume))
  const cast = useCast.getState()

  const list: CastDevice[] = [...devices]
  if (session && !list.some((d) => d.id === session.deviceId)) {
    list.unshift({ id: session.deviceId, name: session.name, model: '', kind: session.kind })
  }
  if (!list.length && !error) return null

  return (
    <>
      <h3 className="devices-section">Teles y altavoces</h3>
      {error && !session && (
        <div className="devices-notice" role="status">
          <Icon name="info" size={18} />
          <span>{error}</span>
        </div>
      )}
      <ul className="devices-list">
        {list.map((device) => {
          const active = session?.deviceId === device.id
          const connecting = active && session?.status === 'connecting'
          return (
            <li key={device.id} className={`device-block cast${active ? ' casting' : ''}`}>
              <div className={`device-row${active ? ' current' : ''}`}>
                <button
                  className="device-main"
                  disabled={active || blocked || session?.status === 'connecting'}
                  onClick={() => void cast.connect(device.id)}
                >
                  <span className="device-icon">
                    <Icon name={active ? 'cast_connected' : castIcon(device.kind)} size={22} filled={active} />
                  </span>
                  <span className="device-text">
                    <b>{device.name}</b>
                    <small>
                      {connecting
                        ? 'Conectando…'
                        : active
                          ? session?.playerState === 'BUFFERING'
                            ? 'Transmitiendo · cargando…'
                            : 'Transmitiendo'
                          : blocked
                            ? 'Trae la música aquí primero'
                            : castLabel(device)}
                    </small>
                  </span>
                  {active && !connecting && <Icon name="volume_up" size={20} className="device-live" />}
                </button>
                {active && (
                  <button
                    className="icon-btn"
                    aria-label={`Dejar de transmitir a ${device.name}`}
                    title="Dejar de transmitir"
                    onClick={() => cast.bringHere()}
                  >
                    <Icon name="close" size={20} />
                  </button>
                )}
              </div>
              {active && !connecting && (
                <div className="device-sub">
                  <Icon name="volume_down" size={18} />
                  <Slider
                    value={volume}
                    min={0}
                    max={1}
                    step={0.01}
                    label={`Volumen de ${device.name}`}
                    valueText={`${Math.round(volume * 100)} %`}
                    onChange={(v) => usePlayer.getState().setVolume(v)}
                  />
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </>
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

const CAST_MODES: { id: CastDisplayMode; label: string; icon: string }[] = [
  { id: 'now_playing', label: 'Música', icon: 'album' },
  { id: 'lyrics', label: 'Letra', icon: 'lyrics' },
  { id: 'canvas', label: 'Canvas', icon: 'auto_awesome' },
  { id: 'video', label: 'Video', icon: 'slow_motion_video' },
]

/** Tarjeta de controles globales para el Cast conectado (4 modos + toggle QR). */
function CastDisplayControlsCard() {
  const wifi = useCast((s) => s.wifi)
  const store = useCast.getState()

  return (
    <div className="cast-controls-card">
      <div className="cast-controls-head">
        <span>EN LA PANTALLA DEL CAST</span>
        {wifi.clientCount > 0 && <small>{wifi.clientCount} pantalla(s)</small>}
      </div>
      <div className="cast-mode-grid" role="radiogroup" aria-label="Modo de pantalla en Cast">
        {CAST_MODES.map((m) => {
          const on = wifi.mode === m.id
          return (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={on}
              className={`cast-mode-btn${on ? ' on' : ''}`}
              onClick={() => store.setDisplayMode(m.id)}
            >
              <Icon name={m.icon} size={18} />
              <span>{m.label}</span>
            </button>
          )
        })}
      </div>
      <label className="cast-qr-toggle">
        <span>Mostrar QR en la pantalla</span>
        <input
          type="checkbox"
          className="switch"
          checked={wifi.showQr}
          onChange={(e) => store.setShowQr(e.target.checked)}
        />
      </label>
    </div>
  )
}

/** Wi-Fi Cast local (QR + URL para cualquier Smart TV/navegador) y teles DLNA. */
function WifiCastSection() {
  const wifi = useCast((s) => s.wifi)
  const castSession = useCast((s) => s.session)
  const store = useCast.getState()
  const [copied, setCopied] = useState(false)
  const [dlnaErr, setDlnaErr] = useState<string | null>(null)
  const activeCast = Boolean(castSession || wifi.running || wifi.activeDlnaId)

  const copyUrl = () => {
    if (!wifi.joinUrl) return
    void navigator.clipboard.writeText(wifi.joinUrl).then(() => {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    })
  }

  return (
    <>
      <h3 className="devices-section">Wi‑Fi Cast · Pantalla sin cables</h3>
      {activeCast && <CastDisplayControlsCard />}
      <div className="wifi-cast-card">
        <div className="wifi-cast-top">
          <span className="device-icon">
            <Icon name="qr_code_2" size={22} filled={wifi.running} />
          </span>
          <span className="device-text">
            <b>Pantalla web / Smart TV (4 modos)</b>
            <small>
              {wifi.running
                ? wifi.clientCount > 0
                  ? `${wifi.clientCount} pantalla(s) conectada(s)`
                  : 'Listo: escanea el QR o abre la URL'
                : 'Música, Letra, Canvas y Video en cualquier navegador'}
            </small>
          </span>
          <button
            type="button"
            className={`btn ${wifi.running ? 'outlined' : 'tonal'}`}
            onClick={() => (wifi.running ? store.stopWifi() : void store.startWifi())}
          >
            {wifi.running ? 'Detener' : 'Activar'}
          </button>
        </div>

        {wifi.running && wifi.joinUrl && (
          <div className="wifi-cast-qr-row">
            {wifi.qrDataUrl && <img className="wifi-cast-qr" src={wifi.qrDataUrl} alt="QR de Wi-Fi Cast" />}
            <div className="wifi-cast-url-col">
              <code>{wifi.joinUrl}</code>
              <div className="wifi-cast-btns">
                <button type="button" className="chip" onClick={copyUrl}>
                  <Icon name={copied ? 'check' : 'content_copy'} size={14} />
                  {copied ? 'Copiada' : 'Copiar URL'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {wifi.dlnaDevices.length > 0 && (
        <ul className="devices-list">
          {wifi.dlnaDevices.map((tv) => {
            const on = wifi.activeDlnaId === tv.id
            return (
              <li key={tv.id} className={`device-block cast${on ? ' casting' : ''}`}>
                <div className={`device-row${on ? ' current' : ''}`}>
                  <button
                    className="device-main"
                    disabled={on}
                    onClick={() => {
                      setDlnaErr(null)
                      void store.connectDlna(tv.id).then((r) => !r.ok && r.message && setDlnaErr(r.message))
                    }}
                  >
                    <span className="device-icon">
                      <Icon name="tv" size={22} filled={on} />
                    </span>
                    <span className="device-text">
                      <b>{tv.name}</b>
                      <small>{on ? 'Transmitiendo por DLNA' : `Smart TV DLNA · ${tv.ip}`}</small>
                    </span>
                  </button>
                  {on && (
                    <button className="icon-btn" aria-label="Detener TV DLNA" onClick={() => store.stopDlna()}>
                      <Icon name="close" size={20} />
                    </button>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {dlnaErr && <small className="error-text" style={{ paddingInline: 8 }}>{dlnaErr}</small>}
    </>
  )
}

/** Franja encima del reproductor mientras hay otro dispositivo en juego, y el aviso de control. */
export function ConnectStrip() {
  const role = useConnect((s) => s.role)
  const members = useConnect((s) => s.members)
  const hub = useConnect((s) => s.hub)
  const notice = useConnect((s) => s.notice)
  const toast = useConnect((s) => s.toast)
  const castSession = useCast((s) => s.session)
  const wifi = useCast((s) => s.wifi)
  const store = useConnect.getState()

  const bubble = toast ? (
    <div className="connect-toast" role="status" aria-live="polite">
      <Icon name="devices" size={16} />
      <span>{toast}</span>
    </div>
  ) : null

  if (castSession) {
    const cast = useCast.getState()
    return (
      <>
        {bubble}
        <div className="connect-strip cast" role="status">
          <Icon name="cast_connected" size={18} />
          <span>
            {castSession.status === 'connecting' ? `Conectando con ${castSession.name}…` : `Suena en ${castSession.name}`}
          </span>
          <button onClick={() => cast.bringHere()}>Traer aquí</button>
          <button onClick={() => cast.disconnect()}>Desconectar</button>
        </div>
      </>
    )
  }

  if (wifi.activeDlnaId || wifi.clientCount > 0) {
    const cast = useCast.getState()
    const dlnaName = wifi.dlnaDevices.find((d) => d.id === wifi.activeDlnaId)?.name
    const modeLabel = CAST_MODES.find((m) => m.id === wifi.mode)?.label ?? 'Música'
    return (
      <>
        {bubble}
        <div className="connect-strip cast" role="status">
          <Icon name="cast_connected" size={18} />
          <span>
            {dlnaName
              ? `Wi‑Fi Cast · ${dlnaName} (${modeLabel})`
              : `Wi‑Fi Cast · ${wifi.clientCount} pantalla(s) (${modeLabel})`}
          </span>
          <button onClick={() => (wifi.activeDlnaId ? cast.stopDlna() : cast.stopWifi())}>Detener</button>
        </div>
      </>
    )
  }

  const linked = role === 'host' || role === 'follower' ? hub !== null : members.length > 0
  if (role && linked) {
    const text = describe()
    const kind = role === 'host' ? 'ctrl' : role === 'remote' ? 'remote' : 'both'
    const first = members[0]
    return (
      <>
        {bubble}
        <div className={`connect-strip ${kind}`} role="status">
          <Icon
            name={role === 'host' ? 'settings_remote' : role === 'remote' && members.length === 1 ? deviceIcon(first?.kind ?? 'pc') : 'devices'}
            size={18}
          />
          <span>{text}</span>
          {role === 'remote' && <button onClick={() => store.bringHere()}>Traer aquí</button>}
          {role === 'leader' && members.length === 1 && first && (
            <button onClick={() => store.stopHere()}>Sólo en {first.name}</button>
          )}
          {role === 'follower' && <button onClick={() => store.stopHere()}>Dejar de sonar aquí</button>}
          <button onClick={() => (role === 'host' ? store.release() : store.dropPeer())}>Desconectar</button>
        </div>
      </>
    )
  }
  if (notice) {
    return (
      <>
        {bubble}
        <div className="connect-strip notice" role="status">
          <Icon name="info" size={18} />
          <span>{notice}</span>
          <button onClick={() => store.clearNotice()}>Vale</button>
        </div>
      </>
    )
  }
  return bubble
}
