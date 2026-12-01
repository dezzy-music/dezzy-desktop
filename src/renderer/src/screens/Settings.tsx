import { useEffect, useState } from 'react'
import { Avatar } from '../components/Brand'
import { Icon } from '../components/Icon'
import { LinkPanel } from '../components/LinkPanel'
import { isLinked, linkedProfile, useAccounts } from '../store/accounts'
import { useUi, type SettingsSection } from '../store/ui'
import { AppearancePanel, DownloadsPanel, PlayerPanel } from './SettingsPanels'
import { AboutPanel, IntegrationsPanel, ShortcutsPanel, WindowsPanel } from './SettingsDesktop'
import { DjPanel } from './SettingsDj'
import { LogsPanel } from './SettingsLogs'

type SectionId = SettingsSection

const SECTIONS: { id: SectionId; label: string; icon: string; soon?: boolean; keys: string }[] = [
  { id: 'link', label: 'Móvil vinculado', icon: 'phonelink', keys: 'cuenta vincular desvincular código qr sincronizar' },
  { id: 'appearance', label: 'Apariencia', icon: 'palette', keys: 'tema oscuro claro dezzy style nothing apple liquid glass glyph oled fondo cristal paleta color icono letras canvas desenfoque negro' },
  { id: 'player', label: 'Reproductor y audio', icon: 'tune', keys: 'calidad audio salida normalizar volumen fundido crossfade videoclip' },
  { id: 'dj', label: 'DJ', icon: 'graphic_eq', keys: 'dj dezzy voz gemini cerebro clave elevenlabs openai locutor personalidad estilo' },
  { id: 'downloads', label: 'Descargas', icon: 'download', keys: 'carpeta formato calidad espacio' },
  { id: 'shortcuts', label: 'Atajos', icon: 'keyboard', keys: 'teclado teclas combinaciones' },
  { id: 'integrations', label: 'Integraciones', icon: 'extension', keys: 'discord last.fm scrobble spotify youtube' },
  { id: 'windows', label: 'Windows', icon: 'desktop_windows', keys: 'ventana inicio bandeja avisos notificaciones' },
  { id: 'logs', label: 'Registros', icon: 'terminal', keys: 'logs registros depuración errores consola reproducción fallos copiar diagnóstico' },
  { id: 'about', label: 'Acerca de', icon: 'info', keys: 'versión actualizar licencias' },
]

const fold = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')

const SYNCED = ['Tu inicio, tus mixes y tus recomendaciones', 'Tu biblioteca, tus playlists y tus me gusta']

function formatDate(ms: number): string {
  const d = new Date(ms)
  const month = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'][d.getMonth()]
  return `${String(d.getDate()).padStart(2, '0')}/${month}/${d.getFullYear()}`
}

function LinkedCard({ onRelink }: { onRelink(): void }) {
  const accounts = useAccounts((s) => s.accounts)
  const unlink = useAccounts((s) => s.unlink)
  const [confirming, setConfirming] = useState(false)
  const profile = linkedProfile(accounts)

  return (
    <article className="account-card" aria-label="Móvil vinculado">
      <header className="account-card-head">
        <span className="provider-badge" style={{ background: 'var(--primary-container)', color: 'var(--on-primary-container)' }}>
          <Icon name="smartphone" />
        </span>
        <div className="account-row-text">
          <b>{profile.device ?? 'Tu móvil'}</b>
          <small>{profile.connectedAt ? `Vinculado el ${formatDate(profile.connectedAt)}` : 'Vinculado'}</small>
        </div>
        <span className="status-ok">
          <Icon name="check_circle" filled size={20} />
          Sincronizado
        </span>
      </header>

      <div className="who">
        <Avatar src={profile.avatar} name={profile.name} size={32} />
        <div>
          <b>{profile.name ?? 'Tu cuenta'}</b>
          <small>Las mismas cuentas que en el móvil</small>
        </div>
      </div>

      <ul className="uses">
        {SYNCED.map((use) => (
          <li key={use}>
            <Icon name="check" size={18} />
            {use}
          </li>
        ))}
      </ul>

      {confirming ? (
        <footer className="account-card-actions">
          <span className="hint grow">Se borrarán de este ordenador. El móvil no cambia.</span>
          <button className="btn text" onClick={() => setConfirming(false)}>
            Cancelar
          </button>
          <button className="btn outlined" onClick={() => void unlink()}>
            Desvincular
          </button>
        </footer>
      ) : (
        <footer className="account-card-actions">
          <button className="btn text" onClick={onRelink}>
            Volver a vincular
          </button>
          <button className="btn outlined" onClick={() => setConfirming(true)}>
            Desvincular
          </button>
        </footer>
      )}
    </article>
  )
}

export function SettingsScreen() {
  const linked = useAccounts((s) => isLinked(s.accounts))
  const linkStatus = useAccounts((s) => s.link.status)
  const [relinking, setRelinking] = useState(false)
  const [section, setSection] = useState<SectionId>(() => useUi.getState().settingsSection ?? 'link')
  const wanted = useUi((s) => s.settingsSection)
  useEffect(() => {
    if (!wanted) return
    setSection(wanted)
    useUi.setState({ settingsSection: null })
  }, [wanted])
  // Al terminar de volver a vincular, se cierra el panel del código.
  useEffect(() => {
    if (linkStatus === 'done') setRelinking(false)
  }, [linkStatus])
  const showPanel = !linked || relinking
  const [find, setFind] = useState('')
  const q = fold(find.trim())
  const matches = q ? SECTIONS.filter((s) => fold(`${s.label} ${s.keys}`).includes(q)) : SECTIONS

  return (
    <div className="settings">
      <nav className="settings-nav" aria-label="Ajustes">
        <h1>Ajustes</h1>
        <label className="set-find">
          <Icon name="search" size={20} />
          <input
            value={find}
            onChange={(e) => setFind(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && matches[0]) setSection(matches[0].id)
              if (e.key === 'Escape') setFind('')
            }}
            placeholder="Buscar ajustes"
            aria-label="Buscar ajustes"
          />
        </label>
        {matches.length === 0 && <small className="set-find-none">Nada con «{find}»</small>}
        {matches.map((s) => (
          <button
            key={s.id}
            className={`nav-item${s.id === section ? ' active' : ''}`}
            aria-current={s.id === section ? 'page' : undefined}
            disabled={s.soon}
            title={s.soon ? 'Pronto' : undefined}
            onClick={() => setSection(s.id)}
          >
            <Icon name={s.icon} filled={s.id === section} />
            {s.label}
          </button>
        ))}
      </nav>
      {section === 'appearance' && (
        <div className="settings-main scroll">
          <AppearancePanel />
        </div>
      )}
      {section === 'player' && (
        <div className="settings-main scroll">
          <PlayerPanel />
        </div>
      )}
      {section === 'dj' && (
        <div className="settings-main scroll">
          <DjPanel />
        </div>
      )}
      {section === 'downloads' && (
        <div className="settings-main scroll">
          <DownloadsPanel />
        </div>
      )}
      {section === 'shortcuts' && (
        <div className="settings-main scroll">
          <ShortcutsPanel />
        </div>
      )}
      {section === 'integrations' && (
        <div className="settings-main scroll">
          <IntegrationsPanel />
        </div>
      )}
      {section === 'windows' && (
        <div className="settings-main scroll">
          <WindowsPanel />
        </div>
      )}
      {section === 'logs' && (
        <div className="settings-main logs-main">
          <LogsPanel />
        </div>
      )}
      {section === 'about' && (
        <div className="settings-main scroll">
          <AboutPanel />
        </div>
      )}
      {section === 'link' && (
      <div className="settings-main scroll">
        <h2>Móvil vinculado</h2>
        <p className="hint">
          Las cuentas se inician en Dezzy para Android y se pasan a este ordenador cifradas de extremo a extremo, sin
          servidores de Dezzy. Aquí se guardan cifradas y nunca se ve ninguna contraseña.
        </p>
        {linked && <LinkedCard onRelink={() => setRelinking(true)} />}
        {showPanel && (
          <article className="account-card link-card">
            <div className="link-card-head">
              <b>{linked ? 'Volver a vincular' : 'Vincula tu móvil'}</b>
              {linked && (
                <button className="btn text" onClick={() => setRelinking(false)}>
                  Cancelar
                </button>
              )}
            </div>
            <LinkPanel />
          </article>
        )}
      </div>
      )}
    </div>
  )
}
