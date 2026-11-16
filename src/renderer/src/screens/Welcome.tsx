import { Avatar } from '../components/Brand'
import { Icon } from '../components/Icon'
import { LinkPanel } from '../components/LinkPanel'
import { isLinked, linkedProfile, useAccounts } from '../store/accounts'
import { useUi } from '../store/ui'

export function WelcomeScreen() {
  const finish = useUi((s) => s.finishOnboarding)
  const accounts = useAccounts((s) => s.accounts)
  const linked = isLinked(accounts)
  const profile = linkedProfile(accounts)

  return (
    <div className="welcome">
      <section className="welcome-hero" aria-hidden="true">
        <div className="cover-stack">
          {Array.from({ length: 8 }, (_, i) => (
            <i key={i} className={`grad grad-${i + 1}`} />
          ))}
        </div>
        <h1>Tu música, ahora también en el ordenador</h1>
        <p>Tu biblioteca, tus letras y tus me gusta, igual que en el móvil.</p>
      </section>

      <section className="panel welcome-accounts" aria-labelledby="welcome-title">
        {linked ? (
          <>
            <h2 id="welcome-title">Todo listo</h2>
            <div className="linked-who">
              <Avatar src={profile.avatar} name={profile.name} size={48} />
              <div>
                <b>{profile.name ?? 'Tu cuenta'}</b>
                <small>
                  <Icon name="check_circle" filled size={16} /> Sincronizado
                  {profile.device ? ` con ${profile.device}` : ' con tu móvil'}
                </small>
              </div>
            </div>
            <p className="hint">Tu catálogo y tu biblioteca ya están en este ordenador.</p>
          </>
        ) : (
          <>
            <h2 id="welcome-title">Vincula tu móvil</h2>
            <p className="hint">
              Dezzy en el ordenador usa las cuentas que ya tienes en el móvil. Aquí no hace falta iniciar sesión.
            </p>
            <LinkPanel />
          </>
        )}
        <div className="welcome-footer">
          <span>{linked ? '' : 'Sin vincular puedes buscar y escuchar, pero no verás tu biblioteca.'}</span>
          <button className={`btn ${linked ? 'filled' : 'text'}`} onClick={finish}>
            {linked ? 'Empezar' : 'Ahora no'}
          </button>
        </div>
      </section>
    </div>
  )
}
