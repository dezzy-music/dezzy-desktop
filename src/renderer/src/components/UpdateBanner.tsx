import { useEffect, useState } from 'react'
import type { AboutInfo } from '@shared/desktop'
import { Icon } from './Icon'

/**
 * Banner discreto en la zona principal cuando hay una descarga en curso o una
 * actualización lista para instalar. Se puede ocultar por sesión sin perder progreso.
 */
export function UpdateBanner() {
  const [info, setInfo] = useState<AboutInfo | null>(null)
  const [dismissedVersion, setDismissedVersion] = useState<string | null>(null)

  useEffect(() => {
    void window.dezzy.about.get().then(setInfo)
    return window.dezzy.about.onChange(setInfo)
  }, [])

  const u = info?.update
  if (!u || (u.status !== 'downloading' && u.status !== 'ready')) return null
  if (dismissedVersion === u.version && u.status !== 'ready') return null
  if (dismissedVersion === `ready:${u.version}`) return null

  const ready = u.status === 'ready'
  const progress = u.status === 'downloading' ? Math.max(0, Math.min(100, Math.round(u.progress ?? 0))) : 100

  return (
    <aside className={`update-banner${ready ? ' ready' : ''}`} role="status" aria-live="polite">
      <span className="update-banner-ico" aria-hidden="true">
        <Icon name={ready ? 'system_update' : 'downloading'} size={20} />
      </span>
      <div className="update-banner-body">
        <div className="update-banner-text">
          <b>{ready ? `Dezzy ${u.version} listo para instalar` : `Descargando Dezzy ${u.version}`}</b>
          <small>
            {ready
              ? u.notes[0] ?? 'Reinicia un instante para aplicar las mejoras y novedades.'
              : `${progress} % descargado en segundo plano`}
          </small>
        </div>
        {!ready && (
          <div className="update-banner-bar" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
            <span style={{ width: `${progress}%` }} />
          </div>
        )}
      </div>
      <div className="update-banner-actions">
        {ready && (
          <button type="button" className="btn filled sm" onClick={() => window.dezzy.about.install()}>
            Reiniciar y actualizar
          </button>
        )}
        <button
          type="button"
          className="icon-btn"
          aria-label="Ocultar aviso"
          title="Ocultar"
          onClick={() => setDismissedVersion(ready ? `ready:${u.version}` : u.version ?? 'x')}
        >
          <Icon name="close" size={18} />
        </button>
      </div>
    </aside>
  )
}
