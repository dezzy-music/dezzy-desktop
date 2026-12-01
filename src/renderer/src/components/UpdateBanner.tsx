import { useEffect, useState } from 'react'
import type { AboutInfo } from '@shared/desktop'
import { Icon } from './Icon'

/**
 * Tarjeta in-app de actualizaciones (igual que la de Android):
 * aparece automáticamente al detectar una versión nueva con su versión y notas,
 * descarga el instalador dentro de la propia tarjeta y actualiza al finalizar.
 */
export function UpdateBanner() {
  const [info, setInfo] = useState<AboutInfo | null>(null)
  const [dismissedKey, setDismissedKey] = useState<string | null>(null)

  useEffect(() => {
    void window.dezzy.about.get().then(setInfo)
    return window.dezzy.about.onChange(setInfo)
  }, [])

  const u = info?.update
  if (!u || (u.status !== 'available' && u.status !== 'downloading' && u.status !== 'ready')) return null

  const key = `${u.status}:${u.version}`
  if (dismissedKey === key) return null

  const ready = u.status === 'ready'
  const downloading = u.status === 'downloading'
  const progress = downloading ? Math.max(0, Math.min(100, Math.round(u.progress ?? 0))) : 100

  return (
    <aside className={`update-card-float${ready ? ' ready' : ''}`} role="dialog" aria-label="Nueva actualización disponible">
      <div className="update-card-head">
        <span className="update-banner-ico" aria-hidden="true">
          <Icon name={ready ? 'check_circle' : downloading ? 'downloading' : 'system_update'} size={20} />
        </span>
        <div className="update-card-title">
          <b>
            {ready
              ? `Actualizando a Dezzy ${u.version}…`
              : downloading
                ? `Descargando Dezzy ${u.version}`
                : 'Nueva actualización disponible'}
          </b>
          <span className="update-version-pill">v{u.version}</span>
        </div>
        <button
          type="button"
          className="icon-btn"
          aria-label="Cerrar tarjeta de actualización"
          title="Ocultar"
          onClick={() => setDismissedKey(key)}
        >
          <Icon name="close" size={18} />
        </button>
      </div>

      {u.notes.length > 0 ? (
        <ul className="update-card-notes">
          {u.notes.map((n, i) => (
            <li key={`${i}-${n}`}>{n}</li>
          ))}
        </ul>
      ) : (
        <p className="update-card-sub">Incluye mejoras de reproducción, correcciones y estabilidad.</p>
      )}

      {downloading && (
        <div className="update-card-progress">
          <div className="update-banner-bar" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
            <span style={{ width: `${progress}%` }} />
          </div>
          <small>{progress} % descargado</small>
        </div>
      )}

      <div className="update-card-actions">
        {u.status === 'available' && (
          <>
            <button type="button" className="btn text sm" onClick={() => setDismissedKey(key)}>
              Ahora no
            </button>
            <button type="button" className="btn filled sm" onClick={() => void window.dezzy.about.download()}>
              Actualizar
            </button>
          </>
        )}
        {ready && (
          <button type="button" className="btn filled sm" onClick={() => window.dezzy.about.install()}>
            Reiniciar y actualizar
          </button>
        )}
      </div>
    </aside>
  )
}
