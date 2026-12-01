import { useEffect, useState, type ReactNode } from 'react'
import type { AboutInfo, DesktopPrefs, DesktopState, IntegrationsState, ReleaseNote, ShortcutId } from '@shared/desktop'
import { Icon } from '../components/Icon'
import { LastFmIcon, ListenBrainzIcon } from '../components/BrandIcons'
import { desktopState, eventToKeys, keysLabel, onDesktopState, setCapturing, setDesktopState } from '../lib/desktopBridge'

// ── Piezas comunes ─────────────────────────────────────────────────────────────

function Toggle({ title, sub, checked, disabled, onChange }: { title: string; sub?: string; checked: boolean; disabled?: boolean; onChange(on: boolean): void }) {
  return (
    <label className={`set-row toggle${disabled ? ' disabled' : ''}`}>
      <span className="set-text">
        <b>{title}</b>
        {sub && <small>{sub}</small>}
      </span>
      <input type="checkbox" role="switch" className="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    </label>
  )
}

function useDesktop(): [DesktopState | null, (patch: Partial<DesktopPrefs>) => void] {
  const [state, setState] = useState<DesktopState | null>(desktopState())
  useEffect(() => {
    const off = onDesktopState(setState)
    void window.dezzy.desktop.get().then(setDesktopState)
    return off
  }, [])
  const update = (patch: Partial<DesktopPrefs>): void => {
    void window.dezzy.desktop.setPrefs(patch).then(setDesktopState)
  }
  return [state, update]
}

// ── Atajos ─────────────────────────────────────────────────────────────────────

const GROUPS: { title: string; sub?: string; ids: ShortcutId[] }[] = [
  { title: 'Reproducir / pausar', ids: ['toggle'] },
  { title: 'Siguiente / anterior', ids: ['next', 'prev'] },
  { title: 'Avanzar / retroceder 10 s', ids: ['forward', 'back'] },
  { title: 'Volumen', sub: 'Subir / bajar', ids: ['volUp', 'volDown'] },
  { title: 'Me gusta', ids: ['like'] },
  { title: 'Buscar', ids: ['search'] },
  { title: 'Mini reproductor', ids: ['mini'] },
  { title: 'Enseñar u ocultar Dezzy', sub: 'Desde cualquier app', ids: ['show'] },
]

const NAMES: Record<ShortcutId, string> = {
  toggle: 'Reproducir / pausar',
  next: 'Siguiente',
  prev: 'Anterior',
  forward: 'Avanzar 10 s',
  back: 'Retroceder 10 s',
  volUp: 'Subir volumen',
  volDown: 'Bajar volumen',
  like: 'Me gusta',
  search: 'Buscar',
  mini: 'Mini reproductor',
  show: 'Enseñar u ocultar Dezzy',
}

const canBeGlobal = (keys: string): boolean => /(^|\+)(Ctrl|Alt)\+/.test(keys)

export function ShortcutsPanel() {
  const [state, update] = useDesktop()
  const [editing, setEditing] = useState<ShortcutId | null>(null)
  const [note, setNote] = useState<string | null>(null)

  useEffect(() => {
    if (!editing) return
    setCapturing(true)
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape') {
        setEditing(null)
        return
      }
      const keys = eventToKeys(e)
      if (!keys || !state) return
      const other = (Object.keys(state.prefs.shortcuts) as ShortcutId[]).find((id) => id !== editing && state.prefs.shortcuts[id].keys === keys)
      if (other) {
        setNote(`${keysLabel(keys)} ya es «${NAMES[other]}». Elige otra.`)
        return
      }
      if (/^(L|V|Z|F11|Escape)$/.test(keys)) {
        setNote(`${keysLabel(keys)} ya se usa en Reproduciendo. Elige otra.`)
        return
      }
      const current = state.prefs.shortcuts[editing]
      update({ shortcuts: { ...state.prefs.shortcuts, [editing]: { keys, global: current.global && canBeGlobal(keys) } } })
      setNote(null)
      setEditing(null)
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      setCapturing(false)
    }
  }, [editing, state])

  if (!state) return <div className="loading-line" aria-label="Cargando" />
  const { shortcuts } = state.prefs

  const setGlobal = (ids: ShortcutId[], on: boolean): void => {
    const next = { ...shortcuts }
    for (const id of ids) next[id] = { ...next[id], global: on && canBeGlobal(next[id].keys) }
    update({ shortcuts: next })
  }

  return (
    <div className="set-col">
      <h2>Atajos</h2>
      <p className="hint">Haz clic en una tecla para cambiarla. Los marcados como globales funcionan aunque Dezzy esté detrás de otra ventana.</p>

      {GROUPS.map((g) => {
        const globalOk = g.ids.every((id) => canBeGlobal(shortcuts[id].keys))
        const isGlobal = g.ids.every((id) => shortcuts[id].global)
        const busy = g.ids.some((id) => state.busy.includes(id))
        return (
          <div key={g.title} className="set-row sc-row">
            <div className="set-text">
              <b>{g.title}</b>
              {g.sub && <small>{g.sub}</small>}
              {busy && (
                <small className="sc-busy">
                  <Icon name="warning" size={16} /> Ocupado por otra app. Elige otra combinación.
                </small>
              )}
            </div>
            <div className="sc-keys">
              {g.ids.map((id) => (
                <button
                  key={id}
                  className={`kbd${editing === id ? ' capturing' : ''}`}
                  aria-label={`${NAMES[id]}: ${keysLabel(shortcuts[id].keys)}. Cambiar`}
                  onClick={() => {
                    setNote(null)
                    setEditing(editing === id ? null : id)
                  }}
                >
                  {editing === id ? 'Pulsa una tecla…' : keysLabel(shortcuts[id].keys)}
                </button>
              ))}
            </div>
            <label className={`sc-global${globalOk ? '' : ' disabled'}`} title={globalOk ? 'Funciona desde cualquier app' : 'Sólo con Ctrl o Alt'}>
              <input type="checkbox" checked={isGlobal && globalOk} disabled={!globalOk} onChange={(e) => setGlobal(g.ids, e.target.checked)} />
              global
            </label>
          </div>
        )
      })}
      <div className="set-row sc-row">
        <div className="set-text">
          <b>Letras · Video · Pantalla completa</b>
          <small>En Reproduciendo</small>
        </div>
        <div className="sc-keys">
          <span className="kbd fixed">L</span>
          <span className="kbd fixed">V</span>
          <span className="kbd fixed">Z</span>
        </div>
        <span className="sc-global" aria-hidden="true" />
      </div>

      {note && (
        <p className="set-note sc-note" role="status">
          {note}
        </p>
      )}
      <p className="set-note">
        Las teclas ⏯ ⏭ ⏮ del teclado y de los auriculares funcionan siempre, igual que el panel multimedia de Windows.
      </p>
      <div className="row-btns">
        <button className="btn text" onClick={() => void window.dezzy.desktop.resetShortcuts().then(setDesktopState)}>
          <Icon name="restart_alt" /> Restablecer atajos
        </button>
      </div>
    </div>
  )
}

// ── Integraciones ──────────────────────────────────────────────────────────────

function IntegCard({ icon, title, status, children, action }: { icon: ReactNode; title: string; status: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <article className="integ-card">
      <header>
        <span className="integ-icon">
          {typeof icon === 'string' ? <Icon name={icon} /> : icon}
        </span>
        <div className="set-text">
          <b>{title}</b>
          <small>{status}</small>
        </div>
        {action}
      </header>
      {children}
    </article>
  )
}

export function IntegrationsPanel() {
  const [s, setS] = useState<IntegrationsState | null>(null)
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void window.dezzy.integrations.get().then(setS)
    return window.dezzy.integrations.onChange(setS)
  }, [])

  if (!s) return <div className="loading-line" aria-label="Cargando" />
  const run = (p: Promise<IntegrationsState>): void => {
    setBusy(true)
    void p.then(setS).finally(() => setBusy(false))
  }

  return (
    <div className="set-col">
      <h2>Integraciones</h2>
      <p className="hint">Se conectan sólo en este ordenador; el móvil no cambia.</p>

      <IntegCard
        icon="sports_esports"
        title="Discord"
        status={!s.discord.enabled ? 'Muestra «Escuchando Dezzy» en tu perfil' : s.discord.connected ? 'Conectado · se ve en tu perfil' : 'Esperando a que abras Discord en este ordenador'}
        action={<input type="checkbox" role="switch" className="switch" aria-label="Discord" checked={s.discord.enabled} onChange={(e) => run(window.dezzy.integrations.discord({ enabled: e.target.checked }))} />}
      >
        {s.discord.enabled && (
          <Toggle
            title="Enseñar la portada y el botón «Escuchar»"
            checked={s.discord.showCover}
            onChange={(on) => run(window.dezzy.integrations.discord({ showCover: on }))}
          />
        )}
      </IntegCard>

      <IntegCard
        icon={<LastFmIcon size={22} />}
        title="Last.fm"
        status={
          !s.lastfm.available
            ? 'No disponible en esta versión'
            : s.lastfm.user
              ? `Conectado como ${s.lastfm.user}${s.lastfm.scrobbles !== null ? ` · ${s.lastfm.scrobbles.toLocaleString('es')} scrobbles` : ''}`
              : s.lastfm.connecting
                ? 'Acepta el permiso en el navegador que se ha abierto…'
                : 'Guarda en tu perfil lo que escuchas'
        }
        action={
          s.lastfm.available &&
          (s.lastfm.user || s.lastfm.connecting ? (
            <button className="btn outlined" disabled={busy} onClick={() => run(Promise.resolve(window.dezzy.integrations.lastfmDisconnect()))}>
              {s.lastfm.connecting ? 'Cancelar' : 'Desconectar'}
            </button>
          ) : (
            <button className="btn tonal" disabled={busy} onClick={() => run(window.dezzy.integrations.lastfmConnect())}>
              Conectar
            </button>
          ))
        }
      >
        {s.lastfm.error && <p className="error-text">{s.lastfm.error}</p>}
      </IntegCard>

      <IntegCard
        icon={<ListenBrainzIcon size={22} />}
        title="ListenBrainz"
        status={s.listenbrainz.user ? `Conectado como ${s.listenbrainz.user}` : 'Pega tu token de usuario'}
        action={
          s.listenbrainz.user && (
            <button className="btn outlined" disabled={busy} onClick={() => run(window.dezzy.integrations.lbDisconnect())}>
              Desconectar
            </button>
          )
        }
      >
        {!s.listenbrainz.user && (
          <form
            className="integ-token"
            onSubmit={(e) => {
              e.preventDefault()
              if (token.trim()) run(window.dezzy.integrations.lbConnect(token).then((r) => (r.listenbrainz.user && setToken(''), r)))
            }}
          >
            <input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="Token de usuario" aria-label="Token de usuario de ListenBrainz" autoComplete="off" spellCheck={false} />
            <button type="submit" className="btn tonal" disabled={busy || !token.trim()}>
              Conectar
            </button>
            <button type="button" className="btn text" onClick={() => void window.dezzy.openExternal('https://listenbrainz.org/settings/')}>
              Dónde está mi token
            </button>
          </form>
        )}
        {s.listenbrainz.error && <p className="error-text">{s.listenbrainz.error}</p>}
      </IntegCard>

      <p className="set-note integ-note">
        <Icon name="sync_disabled" size={18} />
        Para no contar dos veces: si el móvil también hace scrobbling y suena «En ambos», sólo lo hace quien marca el paso.
      </p>
    </div>
  )
}

// ── Windows ────────────────────────────────────────────────────────────────────

export function WindowsPanel() {
  const [state, update] = useDesktop()
  if (!state) return <div className="loading-line" aria-label="Cargando" />
  const p = state.prefs
  return (
    <div className="set-col">
      <h2>Windows</h2>
      <p className="hint">Dezzy sale en el panel multimedia de Windows, en la vista previa de la barra de tareas (⏮ ⏯ ⏭) y en la bandeja, junto al reloj.</p>

      <h3 className="set-group">Ventana</h3>
      <div className="set-row">
        <div className="set-text">
          <b>Al cerrar la ventana</b>
          <small>{p.closeToTray ? 'La música sigue; vuelve desde la bandeja' : 'Dezzy se cierra del todo'}</small>
        </div>
        <div className="segmented" role="radiogroup" aria-label="Al cerrar la ventana">
          {(
            [
              [true, 'Seguir en la bandeja'],
              [false, 'Salir'],
            ] as const
          ).map(([v, label]) => (
            <button key={label} role="radio" aria-checked={p.closeToTray === v} className={p.closeToTray === v ? 'on' : undefined} onClick={() => update({ closeToTray: v })}>
              {p.closeToTray === v && <Icon name="check" size={16} />}
              {label}
            </button>
          ))}
        </div>
      </div>
      <Toggle
        title="Abrir al iniciar Windows"
        sub={state.packaged ? 'Arranca en la bandeja, sin abrir la ventana' : 'Sólo en la app instalada'}
        checked={p.openAtLogin}
        disabled={!state.packaged}
        onChange={(on) => update({ openAtLogin: on })}
      />

      <h3 className="set-group">Avisos</h3>
      <Toggle
        title="Avisar al cambiar de canción"
        sub="Sin sonido, y nunca con Dezzy en primer plano"
        checked={p.notifyOnChange}
        onChange={(on) => update({ notifyOnChange: on })}
      />
    </div>
  )
}

// ── Acerca de ──────────────────────────────────────────────────────────────────

const LICENSES: [string, string][] = [
  ['Electron', 'MIT'],
  ['React', 'MIT'],
  ['Zustand', 'MIT'],
  ['YouTube.js', 'MIT'],
  ['BgUtils', 'MIT'],
  ['nostr-tools', 'Unlicense'],
  ['node-qrcode', 'MIT'],
  ['Material Symbols', 'Apache 2.0'],
  ['Roboto y Roboto Flex', 'SIL OFL 1.1'],
]

function formatDate(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const month = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'][d.getMonth()]
  return `${String(d.getDate()).padStart(2, '0')}/${month}/${d.getFullYear()}`
}

function UpdateCard({ info }: { info: AboutInfo }) {
  const u = info.update
  const check = (): void => void window.dezzy.about.check()
  if (u.status === 'available' || u.status === 'ready' || u.status === 'downloading') {
    return (
      <article className="update-card new">
        <header>
          <Icon name="system_update" />
          <b className="grow">Hay una versión nueva: {u.version}</b>
          {u.status === 'available' && (
            <button className="btn filled" onClick={() => void window.dezzy.about.download()}>
              Actualizar
            </button>
          )}
          {u.status === 'ready' && (
            <button className="btn filled" onClick={() => window.dezzy.about.install()}>
              Reiniciar y actualizar
            </button>
          )}
        </header>
        {u.notes.length > 0 && (
          <ul>
            {u.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        )}
        {u.status === 'downloading' ? (
          <div className="update-progress" role="progressbar" aria-valuenow={u.progress} aria-valuemin={0} aria-valuemax={100} aria-label="Descargando">
            <span style={{ width: `${u.progress}%` }} />
          </div>
        ) : null}
        <small>
          {u.status === 'available'
            ? 'Pulsa Actualizar para descargar e instalar sin salir de Dezzy'
            : u.status === 'downloading'
              ? `Descargando… ${u.progress} %`
              : 'Descargada · instalando y reiniciando Dezzy…'}
        </small>
      </article>
    )
  }
  return (
    <article className="update-card">
      <header>
        <Icon name={u.status === 'error' ? 'error' : u.status === 'latest' ? 'check_circle' : 'update'} />
        <span className="set-text">
          <b>{u.status === 'checking' ? 'Buscando actualizaciones…' : u.status === 'latest' ? 'Tienes la última versión' : u.status === 'error' ? 'No se pudo actualizar' : 'Actualizaciones'}</b>
          {u.status === 'error' && <small>{u.message}</small>}
          {u.status === 'latest' && <small>Comprobado a las {new Date(u.checkedAt).toLocaleTimeString('es', { hour: 'numeric', minute: '2-digit' })}</small>}
        </span>
        <button className="btn tonal" disabled={u.status === 'checking'} onClick={check}>
          {u.status === 'error' ? 'Reintentar' : 'Buscar ahora'}
        </button>
      </header>
    </article>
  )
}

/* ── «Acerca de» brutalista: el mismo tablero de bloques que en Android (boceto B) ── */

const URL_GITHUB = 'https://github.com/dezzy-music'
const URL_INSTAGRAM = 'https://www.instagram.com/dezzy_9n9_/'
const URL_FACEBOOK = 'https://www.facebook.com/share/18nog3EfkG/'
const URL_WEBSITE = 'https://dezzy.space'
const URL_LICENSE = 'https://polyformproject.org/licenses/strict/1.0.0'
const CONTRIBUTORS = [{ name: 'dani36652', role: 'Contribuidor', avatar: 'https://github.com/dani36652.png', url: 'https://github.com/dani36652' }]

const link = (url: string) => () => void window.dezzy.openExternal(url)

/** Flecha de trazo recto (como los iconos vectoriales del tablero de Android). */
function Arrow({ size = 22 }: { size?: number }) {
  return (
    <svg className="bx-arrow" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M6 18 18 6M8 6h10v10" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="square" />
    </svg>
  )
}

function Cross() {
  return (
    <svg width={44} height={44} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 2v20M5 8h14" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="square" />
    </svg>
  )
}

/** Cara cuadrada: las iniciales se ven mientras carga la foto o sin conexión. */
function Face({ initials, avatar, tone }: { initials: string; avatar: string; tone: string }) {
  return (
    <span className={`bx-face ${tone}`}>
      {initials}
      <img src={avatar} alt="" referrerPolicy="no-referrer" onError={(e) => (e.currentTarget.style.display = 'none')} />
    </span>
  )
}

function AboutBoard({ info }: { info: AboutInfo }) {
  const [copied, setCopied] = useState(false)
  const u = info.update
  const label = `Dezzy ${info.version} (${info.platform})`
  const copy = () => {
    void navigator.clipboard.writeText(label).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    })
  }
  const chip =
    u.status === 'checking'
      ? 'BUSCANDO…'
      : u.status === 'latest'
        ? 'AL DÍA'
        : u.status === 'available' || u.status === 'ready' || u.status === 'downloading'
          ? `NUEVA ${u.version}`
          : 'BUSCAR'
  const fresh = u.status === 'available' || u.status === 'ready' || u.status === 'downloading'

  return (
    <div className="bx-board">
      <div className="bx-top">
        <h2>
          ACERCA DE
          <small>07 / AJUSTES</small>
        </h2>
        <button className="bx bx-paper bx-icon" onClick={copy} title="Copiar versión" aria-label="Copiar versión">
          <Icon name={copied ? 'check' : 'content_copy'} size={22} />
        </button>
      </div>

      <section className="bx bx-primary bx-title">
        <h1>
          DEZZY<span>*</span>
        </h1>
        <p className="bx-mono">* OBSESSION WAS ALWAYS THE KEY.</p>
        <span className="bx-sticker bx-mono">GRATIS ✕ OFICIAL</span>
      </section>

      <div className="bx-row">
        <button className="bx bx-acid bx-s3" onClick={() => void window.dezzy.about.check()} title="Buscar actualizaciones">
          <span className="bx-label">VERSIÓN</span>
          <b className="bx-big">{info.version}</b>
          <span className={`bx-chip${fresh ? ' inv' : ''}`}>
            <Icon name="sync" size={12} />
            {chip}
          </span>
        </button>
        <div className="bx bx-ink bx-s3">
          <span className="bx-label">BUILD</span>
          <b className="bx-big">{info.platform.toUpperCase()}</b>
          <span className="bx-chip dark">{import.meta.env.DEV ? 'DEBUG' : 'STABLE'}</span>
        </div>
      </div>

      <div className="bx-row">
        <button className="bx bx-blush bx-s4 bx-person" onClick={link(URL_GITHUB)}>
          <Face initials="JH" avatar="https://github.com/dezzy-music.png" tone="ink" />
          <span>
            <b className="bx-name">Jhonny Hernández</b>
            <span className="bx-mono">LEAD DEVELOPER</span>
          </span>
        </button>
        <div className="bx bx-sky bx-s2">
          <span className="bx-label">DESDE</span>
          <b className="bx-mid">20/30</b>
          <span className="bx-mono">NY</span>
        </div>
      </div>

      {CONTRIBUTORS.map((c, i) => (
        <button key={c.name} className={`bx ${i % 2 ? 'bx-sky' : 'bx-acid'} bx-person`} onClick={link(c.url)}>
          <Face initials={c.name.slice(0, 1).toUpperCase()} avatar={c.avatar} tone="ink" />
          <span className="grow">
            <b className="bx-name">{c.name}</b>
            <span className="bx-mono">{c.role.toUpperCase()} · NUEVO</span>
          </span>
          <Arrow size={24} />
        </button>
      ))}

      <div className="bx-row">
        {(
          [
            ['GH', 'GITHUB', 'bx-paper', URL_GITHUB],
            ['IG', 'INSTAGRAM', 'bx-ink', URL_INSTAGRAM],
            ['FB', 'FACEBOOK', 'bx-sky', URL_FACEBOOK],
          ] as const
        ).map(([short, name, tone, url]) => (
          <button key={short} className={`bx ${tone} bx-s2 bx-link`} onClick={link(url)} aria-label={name}>
            <Arrow size={18} />
            <span>
              <b className="bx-big">{short}</b>
              <span className="bx-mono bx-tiny">{name}</span>
            </span>
          </button>
        ))}
      </div>

      <button className="bx bx-paper bx-line" onClick={link(URL_WEBSITE)}>
        <Icon name="code" size={24} />
        <b className="bx-mid grow">dezzy.space</b>
        <Arrow />
      </button>

      <div className="bx-row">
        <div className="bx bx-ink bx-s4">
          <b className="bx-mid">JESUS CHRIST</b>
          <span className="bx-mono bx-acid-text">loves you</span>
        </div>
        <div className="bx bx-acid bx-s2 bx-center">
          <Cross />
        </div>
      </div>

      <button className="bx bx-cream bx-line" onClick={link(URL_LICENSE)}>
        <Icon name="description" size={26} />
        <span className="grow">
          <span className="bx-label">LICENCIA</span>
          <b className="bx-mid">POLYFORM STRICT 1.0</b>
        </span>
        <span className="bx-chip dark">VER LICENCIA</span>
      </button>

      <p className="bx-foot bx-mono">HECHO CON OBSESIÓN · DEZZY · NEW YORK · ESTD 2030</p>
    </div>
  )
}

export function AboutPanel() {
  const [info, setInfo] = useState<AboutInfo | null>(null)
  const [open, setOpen] = useState<'notes' | 'licenses' | null>(null)
  const [notes, setNotes] = useState<ReleaseNote[] | null>(null)

  useEffect(() => {
    void window.dezzy.about.get().then(setInfo)
    return window.dezzy.about.onChange(setInfo)
  }, [])

  useEffect(() => {
    if (open === 'notes' && notes === null) void window.dezzy.about.notes().then(setNotes)
  }, [open, notes])

  if (!info) return <div className="loading-line" aria-label="Cargando" />

  const Item = ({ id, title, sub, onClick }: { id?: 'notes' | 'licenses'; title: string; sub?: string; onClick?(): void }) => (
    <button
      className="set-row about-item"
      aria-expanded={id ? open === id : undefined}
      onClick={onClick ?? (() => id && setOpen(open === id ? null : id))}
    >
      <span className="set-text">
        <b>{title}</b>
        {sub && <small>{sub}</small>}
      </span>
      <Icon name={id ? (open === id ? 'expand_less' : 'expand_more') : 'open_in_new'} />
    </button>
  )

  return (
    <div className="set-col">
      <AboutBoard info={info} />

      <UpdateCard info={info} />
      <Toggle title="Buscar actualizaciones al abrir" checked={info.checkOnStart} onChange={(on) => void window.dezzy.about.setCheckOnStart(on).then(setInfo)} />

      <Item id="notes" title="Novedades" sub="Lo que cambió en cada versión" />
      {open === 'notes' && (
        <div className="about-panel">
          {notes === null && <div className="loading-line" aria-label="Cargando" />}
          {notes?.length === 0 && <small className="muted">Aún no hay versiones publicadas para el escritorio.</small>}
          {notes?.map((r) => (
            <section key={r.version}>
              <b>
                {r.version} <small className="muted">{formatDate(r.date)}</small>
              </b>
              <ul>
                {r.notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
      <Item id="licenses" title="Licencias de terceros" sub="Dezzy usa PolyForm Strict 1.0.0; estas librerías tienen la suya" />
      {open === 'licenses' && (
        <div className="about-panel">
          <ul className="about-licenses">
            {LICENSES.map(([name, lic]) => (
              <li key={name}>
                <span>{name}</span>
                <small className="muted">{lic}</small>
              </li>
            ))}
          </ul>
        </div>
      )}
      <Item title="Informar de un problema" sub="Abre un informe con la versión (sin datos de tu cuenta)" onClick={() => window.dezzy.about.report()} />
    </div>
  )
}
