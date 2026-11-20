import { useSettings } from '../store/settings'
import { GLYPH_BOX, ICON_PATHS, iconStyleOf, type IconStyle } from '../lib/appIcon'

/** Estilo del icono elegido en Ajustes › Apariencia › Icono (reactivo). */
export function useIconStyle(): IconStyle {
  const iconShape = useSettings((s) => s.iconShape)
  const iconBg = useSettings((s) => s.iconBg)
  const iconFg = useSettings((s) => s.iconFg)
  const iconAc = useSettings((s) => s.iconAc)
  return iconStyleOf({ iconShape, iconBg, iconFg, iconAc })
}

function Glyph({ s, mono }: { s: IconStyle; mono?: string }) {
  const fg = mono ?? s.fg
  const ac = mono ?? s.ac
  return s.shape === 'd' ? (
    <>
      <path d={ICON_PATHS.ring} fill="none" stroke={fg} strokeWidth={56} />
      <path d={ICON_PATHS.stem} fill={fg} />
      <path d={ICON_PATHS.play} fill={ac} />
    </>
  ) : (
    <g transform="translate(76 76) scale(.375)">
      <path fillRule="evenodd" fill={fg} d={`${ICON_PATHS.starOut} ${ICON_PATHS.starIn}`} />
      {!mono && <path fill={ac} d={ICON_PATHS.starIn} />}
    </g>
  )
}

/** El icono completo (fondo + figura). `corner` es el radio como fracción (0.5 = círculo). */
export function AppIcon({ size = 32, corner = 0.22, style, className }: { size?: number; corner?: number; style?: IconStyle; className?: string }) {
  const current = useIconStyle()
  const s = style ?? current
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 512 512" aria-hidden="true" style={{ display: 'block', flex: 'none' }}>
      <rect width="512" height="512" rx={512 * corner} fill={s.bg} />
      <Glyph s={s} />
    </svg>
  )
}

/** Sólo la marca, sin fondo; con `mono` se pinta de un color (p. ej. "currentColor"). */
export function LogoMark({ size = 24, mono, style }: { size?: number; mono?: string; style?: IconStyle }) {
  const current = useIconStyle()
  const s = style ?? current
  const [x, y, w, h] = GLYPH_BOX[s.shape]
  const m = Math.max(w, h)
  return (
    <svg width={size} height={size} viewBox={`${x - (m - w) / 2} ${y - (m - h) / 2} ${m} ${m}`} aria-hidden="true" style={{ display: 'block', flex: 'none' }}>
      <Glyph s={s} mono={mono} />
    </svg>
  )
}
