import type { CSSProperties } from 'react'
import { useSettings } from '../store/settings'

/**
 * Capa de cristal óptico Liquid Glass Pro v2 (sin filtros SVG feDisplacementMap por panel):
 * proyecta el brillo especular superior, la cáustica inferior y el bisel Fresnel a 135°
 * directamente en compositor GPU con coste mínimo.
 */
export function LiquidGlassLayer({
  borderRadius = 20,
  subtle = false,
}: {
  borderRadius?: number
  subtle?: boolean
}) {
  const active = useSettings((s) => s.interfaceTheme === 'apple' && s.theme !== 'dezzy')
  if (!active) return null

  return (
    <span
      aria-hidden="true"
      className={`lg-surface-layer${subtle ? ' lg-surface-layer--subtle' : ''}`}
      style={{ '--lg-radius': `${borderRadius}px` } as CSSProperties}
    >
      <span className="lg-sheen" />
      <span className="lg-caustic" />
      <span className="lg-fresnel" />
    </span>
  )
}
