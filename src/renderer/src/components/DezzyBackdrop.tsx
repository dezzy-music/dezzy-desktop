import { useEffect, useRef } from 'react'
import { useSettings } from '../store/settings'

/** Fondo de Dezzy Style: la imagen o el video que se ve detrás de los paneles de cristal. */
export function DezzyBackdrop() {
  const on = useSettings((s) => s.theme === 'dezzy')
  const bg = useSettings((s) => s.dzBg)
  const kind = useSettings((s) => s.dzBgKind)
  const video = useRef<HTMLVideoElement>(null)

  // El video se para con la ventana minimizada u oculta: no gasta batería para nadie.
  useEffect(() => {
    const sync = (): void => {
      const v = video.current
      if (!v) return
      if (document.hidden) v.pause()
      else void v.play().catch(() => undefined)
    }
    document.addEventListener('visibilitychange', sync)
    return () => document.removeEventListener('visibilitychange', sync)
  }, [])

  if (!on) return null
  return (
    <div className="dz-backdrop" aria-hidden>
      {bg && kind === 'video' && <video ref={video} key={bg} src={bg} muted loop autoPlay playsInline />}
      {bg && kind === 'image' && (
        <img
          key={bg}
          src={bg}
          alt=""
          draggable={false}
          onError={(e) => (e.currentTarget.style.visibility = 'hidden')}
        />
      )}
      <div className="dz-backdrop-shade" />
    </div>
  )
}
