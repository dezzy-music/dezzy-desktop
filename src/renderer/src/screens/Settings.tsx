import { useEffect, useState } from 'react'
import { Avatar } from '../components/Brand'
import { Icon } from '../components/Icon'
import { LinkPanel } from '../components/LinkPanel'
import { isLinked, linkedProfile, useAccounts } from '../store/accounts'

const SECTIONS: { id: string; label: string; icon: string }[] = [
  { id: 'link', label: 'Móvil vinculado', icon: 'phonelink' },
  { id: 'audio', label: 'Audio y calidad', icon: 'graphic_eq' },
  { id: 'appearance', label: 'Apariencia', icon: 'palette' },
  { id: 'lyrics', label: 'Letras', icon: 'lyrics' },
  { id: 'downloads', label: 'Descargas', icon: 'download' },
  { id: 'shortcuts', label: 'Atajos', icon: 'keyboard' },
  { id: 'privacy', label: 'Privacidad', icon: 'shield' },
  { id: 'about', label: 'Acerca de', icon: 'info' },
]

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
  // Al terminar de volver a vincular, se cierra el panel del código.
  useEffect(() => {
    if (linkStatus === 'done') setRelinking(false)
  }, [linkStatus])
  const showPanel = !linked || relinking

  return (
    <div className="settings">
      <nav className="settings-nav" aria-label="Ajustes">
        <h1>Ajustes</h1>
        {SECTIONS.map((s) => (
          <button
            key={s.id}
            className={`nav-item${s.id === 'link' ? ' active' : ''}`}
            aria-current={s.id === 'link' ? 'page' : undefined}
            disabled={s.id !== 'link'}
            title={s.id !== 'link' ? 'Pronto' : undefined}
          >
            <Icon name={s.icon} filled={s.id === 'link'} />
            {s.label}
          </button>
        ))}
      </nav>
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
    </div>
  )
}
