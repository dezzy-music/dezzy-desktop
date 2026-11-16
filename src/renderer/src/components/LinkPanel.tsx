import { useEffect, useState } from 'react'
import { useAccounts } from '../store/accounts'
import { Icon } from './Icon'

function remaining(expiresAt: number, now: number): string {
  const s = Math.max(0, Math.round((expiresAt - now) / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/**
 * QR y código para vincular este ordenador con Dezzy en el móvil. Mientras está a la vista hay
 * un código activo; al cerrarse se anula.
 */
export function LinkPanel() {
  const link = useAccounts((s) => s.link)
  const startLink = useAccounts((s) => s.startLink)
  const cancelLink = useAccounts((s) => s.cancelLink)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    void startLink()
    return () => void cancelLink()
  }, [startLink, cancelLink])

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])

  const active = link.status === 'waiting' || link.status === 'receiving' ? link : null

  return (
    <div className="link-panel">
      <div className="link-qr">
        {active ? (
          <img src={active.qr} alt={`Código QR para vincular. Código ${active.code}`} />
        ) : link.status === 'error' ? (
          <Icon name="qr_code_2" size={56} />
        ) : (
          <span className="spinner" aria-label="Preparando el código" />
        )}
      </div>
      <div className="link-info">
        <ol className="link-steps">
          <li>Abre Dezzy en tu móvil.</li>
          <li>Ve a Ajustes, Vincular escritorio.</li>
          <li>Escanea el QR o escribe el código.</li>
        </ol>
        <div className="link-code" aria-live="off">
          {active ? active.code : '····-····'}
        </div>

        {link.status === 'receiving' && (
          <p className="link-status" role="status">
            <span className="spinner small" aria-hidden="true" />
            Tu móvil ha encontrado este ordenador. Recibiendo…
          </p>
        )}
        {link.status === 'waiting' && link.error && (
          <p className="error" role="alert">
            {link.error}
          </p>
        )}
        {link.status === 'waiting' && !link.error && (
          <p className="hint">
            Caduca en {remaining(link.expiresAt, now)}; luego sale otro. Viaja cifrado de extremo a extremo.
          </p>
        )}
        {link.status === 'error' && (
          <>
            <p className="error" role="alert">
              {link.message}
            </p>
            <button className="btn tonal" onClick={() => void startLink()}>
              Reintentar
            </button>
          </>
        )}
      </div>
    </div>
  )
}
