import { useId } from 'react'
import { useSettings } from '../store/settings'
import { GLYPH_BOX, ICON_PATHS, iconStyleOf, type IconStyle } from '../lib/appIcon'

/** Estilo del icono elegido en Ajustes › Apariencia › Icono (reactivo). */
export function useIconStyle(): IconStyle {
  const iconShape = useSettings((s) => s.iconShape)
  const iconBg = useSettings((s) => s.iconBg)
  const iconFg = useSettings((s) => s.iconFg)
  const iconAc = useSettings((s) => s.iconAc)
  const iconFinish = useSettings((s) => s.iconFinish)
  return iconStyleOf({ iconShape, iconBg, iconFg, iconAc, iconFinish })
}

function isLightHex(hex: string): boolean {
  const n = parseInt(hex.slice(1), 16)
  const r = (n >> 16) / 255
  const g = ((n >> 8) & 255) / 255
  const b = (n & 255) / 255
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.5
}

function Glyph({ s, mono }: { s: IconStyle; mono?: string }) {
  const fg = mono ?? s.fg
  const ac = mono ?? s.ac
  const nothingDots = !mono && s.finish === 'nothing_dots'
  return s.shape === 'd' ? (
    <>
      <path
        d={ICON_PATHS.ring}
        fill="none"
        stroke={fg}
        strokeWidth={nothingDots ? 52 : 56}
        strokeLinecap={nothingDots ? 'round' : undefined}
        strokeDasharray={nothingDots ? '2 38' : undefined}
      />
      <path d={ICON_PATHS.stem} fill={fg} />
      <path d={ICON_PATHS.play} fill={ac} />
    </>
  ) : (
    <g transform="translate(76 76) scale(.375)">
      {nothingDots ? (
        <>
          <path fillRule="evenodd" fill={fg} fillOpacity={0.18} d={`${ICON_PATHS.starOut} ${ICON_PATHS.starIn}`} />
          <path
            fill="none"
            stroke={fg}
            strokeWidth={28}
            strokeLinecap="round"
            strokeDasharray="2 52"
            d={`${ICON_PATHS.starOut} ${ICON_PATHS.starIn}`}
          />
          <path fill={ac} d={ICON_PATHS.starIn} />
        </>
      ) : (
        <>
          <path fillRule="evenodd" fill={fg} d={`${ICON_PATHS.starOut} ${ICON_PATHS.starIn}`} />
          {!mono && <path fill={ac} d={ICON_PATHS.starIn} />}
        </>
      )}
    </g>
  )
}

/** El icono completo (fondo + figura + acabado). `corner` es el radio como fracción (0.5 = círculo). */
export function AppIcon({ size = 32, corner = 0.22, style, className }: { size?: number; corner?: number; style?: IconStyle; className?: string }) {
  const uid = useId().replace(/:/g, '')
  const current = useIconStyle()
  const s = style ?? current
  const r = 512 * corner
  const lgBg = `lgbg_${uid}`
  const lgRim = `lgrim_${uid}`
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 512 512" aria-hidden="true" style={{ display: 'block', flex: 'none' }}>
      {s.finish === 'liquid_glass_dark' ? (
        <>
          <defs>
            <linearGradient id={lgBg} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#1D2234" />
              <stop offset="100%" stopColor="#07080D" />
            </linearGradient>
            <linearGradient id={lgRim} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.6" />
              <stop offset="100%" stopColor="#38BDF8" stopOpacity="0.27" />
            </linearGradient>
          </defs>
          <rect width="512" height="512" rx={r} fill={`url(#${lgBg})`} />
          <ellipse cx="256" cy="102" rx="184" ry="72" fill="#FFFFFF" fillOpacity="0.12" />
          <rect x="6.5" y="6.5" width="499" height="499" rx={Math.max(0, r - 6.5)} fill="none" stroke={`url(#${lgRim})`} strokeWidth="13" />
        </>
      ) : s.finish === 'nothing_dots' ? (
        <>
          <rect width="512" height="512" rx={r} fill={s.bg} />
          <rect
            x="5"
            y="5"
            width="502"
            height="502"
            rx={Math.max(0, r - 5)}
            fill="none"
            stroke={isLightHex(s.bg) ? 'rgba(18,19,22,0.18)' : 'rgba(255,255,255,0.24)'}
            strokeWidth="10"
          />
          <circle cx="399" cy="113" r="18" fill={s.ac} />
        </>
      ) : (
        <rect width="512" height="512" rx={r} fill={s.bg} />
      )}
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
