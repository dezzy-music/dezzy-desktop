/**
 * Icono de la app: dos formas (d·play, la predeterminada, y la estrella de Dezzy), tres colores
 * libres (fondo, figura y acento) y acabado (Sólido, Puntos Nothing o Liquid Glass).
 * Es el mismo dibujo que en Android (`AppIcon.kt`), sobre un lienzo de 512.
 */
export type IconShape = 'd' | 'star'
export type IconFinish = 'solid' | 'nothing_dots' | 'liquid_glass_dark'

export interface IconStyle {
  shape: IconShape
  bg: string
  fg: string
  ac: string
  finish: IconFinish
}

export interface IconPalette {
  name: string
  bg: string
  fg: string
  ac: string
  finish?: IconFinish
}

export const ICON_PALETTES: IconPalette[] = [
  { name: 'Original', bg: '#7C3AED', fg: '#0B0B10', ac: '#34D399' },
  { name: 'Medianoche', bg: '#0B0B10', fg: '#F7F5FF', ac: '#7C3AED' },
  { name: 'Dezzy', bg: '#ED5564', fg: '#FFFFFF', ac: '#2A0E14' },
  { name: 'Lima', bg: '#C6F432', fg: '#0B0B10', ac: '#7C3AED' },
  { name: 'Océano', bg: '#0EA5E9', fg: '#0B1220', ac: '#FDE047' },
  { name: 'Coral', bg: '#FF7A59', fg: '#1B1B1F', ac: '#FFF1E6' },
  { name: 'Bosque', bg: '#14532D', fg: '#ECFDF5', ac: '#FACC15' },
  { name: 'Papel', bg: '#F7F5FF', fg: '#0B0B10', ac: '#7C3AED' },
  { name: 'Nothing OLED', bg: '#07080B', fg: '#F4F4F0', ac: '#D71920', finish: 'nothing_dots' },
  { name: 'Nothing Claro', bg: '#F2F2EC', fg: '#121316', ac: '#D71920', finish: 'nothing_dots' },
  { name: 'Liquid Glass', bg: '#0B0D14', fg: '#E2E8F0', ac: '#38BDF8', finish: 'liquid_glass_dark' },
]

export const SHAPE_LABEL: Record<IconShape, string> = { d: 'd · play', star: 'Estrella' }

export const ICON_PATHS = {
  ring: 'M110,300a110,110 0 1,0 220,0a110,110 0 1,0 -220,0',
  stem: 'M328,130a30,30 0 0,1 30,30v220a30,30 0 0,1 -60,0v-220a30,30 0 0,1 30,-30z',
  play: 'M188,250L292,300L188,350Z',
  starOut: 'M233,840L298,559L80,370L368,345L480,80L592,345L880,370L662,559L727,840L480,691L233,840Z',
  starIn: 'M354,673L480,597L606,674L573,530L684,434L538,421L480,285L422,420L276,433L387,530L354,673Z',
}

/** Caja de la figura en el lienzo de 512 (para dibujar sólo la marca, sin fondo). */
export const GLYPH_BOX: Record<IconShape, [number, number, number, number]> = {
  d: [82, 130, 276, 308],
  star: [106, 106, 300, 285],
}

const HEX = /^#[0-9a-f]{6}$/i

function isLightHex(hex: string): boolean {
  const n = parseInt(hex.slice(1), 16)
  const r = (n >> 16) / 255
  const g = ((n >> 8) & 255) / 255
  const b = (n & 255) / 255
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.5
}

/** Normaliza lo guardado: forma conocida, colores #RRGGBB y acabado; si no, el original. */
export function iconStyleOf(raw: { iconShape: string; iconBg: string; iconFg: string; iconAc: string; iconFinish?: string }): IconStyle {
  const p = ICON_PALETTES[0]
  const finish: IconFinish =
    raw.iconFinish === 'nothing_dots' || raw.iconFinish === 'liquid_glass_dark' ? raw.iconFinish : 'solid'
  return {
    shape: raw.iconShape === 'star' ? 'star' : 'd',
    bg: HEX.test(raw.iconBg) ? raw.iconBg : p.bg,
    fg: HEX.test(raw.iconFg) ? raw.iconFg : p.fg,
    ac: HEX.test(raw.iconAc) ? raw.iconAc : p.ac,
    finish,
  }
}

export function paletteIndex(s: IconStyle): number {
  return ICON_PALETTES.findIndex(
    (p) =>
      p.bg.toLowerCase() === s.bg.toLowerCase() &&
      p.fg.toLowerCase() === s.fg.toLowerCase() &&
      p.ac.toLowerCase() === s.ac.toLowerCase() &&
      (p.finish ?? 'solid') === s.finish,
  )
}

/** Pinta el icono en un lienzo 2D de `size` px. `background: false` dibuja sólo la marca. */
export function paintIcon(ctx: CanvasRenderingContext2D, size: number, s: IconStyle, background = true, corner = 0.22, mono?: string): void {
  ctx.save()
  if (background) {
    const r = size * corner
    if (s.finish === 'liquid_glass_dark') {
      const grad = ctx.createLinearGradient(0, 0, size, size)
      grad.addColorStop(0, '#1D2234')
      grad.addColorStop(1, '#07080D')
      ctx.fillStyle = grad
      ctx.beginPath()
      ctx.roundRect(0, 0, size, size, r)
      ctx.fill()

      // Specular top meniscus reflection
      ctx.fillStyle = 'rgba(255,255,255,0.12)'
      ctx.beginPath()
      ctx.ellipse(size * 0.5, size * 0.2, size * 0.36, size * 0.14, 0, 0, Math.PI * 2)
      ctx.fill()

      // Metallic rim border
      const lw = Math.max(1.5, size * 0.025)
      const inset = lw / 2
      const rim = ctx.createLinearGradient(0, 0, size, size)
      rim.addColorStop(0, 'rgba(255,255,255,0.6)')
      rim.addColorStop(1, 'rgba(56,189,248,0.27)')
      ctx.strokeStyle = rim
      ctx.lineWidth = lw
      ctx.beginPath()
      ctx.roundRect(inset, inset, size - lw, size - lw, Math.max(0, r - inset))
      ctx.stroke()
    } else if (s.finish === 'nothing_dots') {
      ctx.fillStyle = s.bg
      ctx.beginPath()
      ctx.roundRect(0, 0, size, size, r)
      ctx.fill()

      const lw = Math.max(1.2, size * 0.02)
      const inset = lw / 2
      ctx.strokeStyle = isLightHex(s.bg) ? 'rgba(18,19,22,0.18)' : 'rgba(255,255,255,0.24)'
      ctx.lineWidth = lw
      ctx.beginPath()
      ctx.roundRect(inset, inset, size - lw, size - lw, Math.max(0, r - inset))
      ctx.stroke()

      // Vermilion hardware LED indicator
      ctx.fillStyle = s.ac
      ctx.beginPath()
      ctx.arc(size * 0.78, size * 0.22, Math.max(2, size * 0.036), 0, Math.PI * 2)
      ctx.fill()
    } else {
      ctx.fillStyle = s.bg
      ctx.beginPath()
      ctx.roundRect(0, 0, size, size, r)
      ctx.fill()
    }
    ctx.scale(size / 512, size / 512)
  } else {
    const [x, y, w, h] = GLYPH_BOX[s.shape]
    const k = size / Math.max(w, h)
    ctx.translate((size - w * k) / 2, (size - h * k) / 2)
    ctx.scale(k, k)
    ctx.translate(-x, -y)
  }
  const fg = mono ?? s.fg
  const ac = mono ?? s.ac
  const nothingDots = !mono && s.finish === 'nothing_dots'
  if (s.shape === 'd') {
    ctx.strokeStyle = fg
    ctx.lineWidth = nothingDots ? 52 : 56
    if (nothingDots) {
      ctx.lineCap = 'round'
      ctx.setLineDash([2, 38])
    }
    ctx.stroke(new Path2D(ICON_PATHS.ring))
    ctx.setLineDash([])
    ctx.fillStyle = fg
    ctx.fill(new Path2D(ICON_PATHS.stem))
    ctx.fillStyle = ac
    ctx.fill(new Path2D(ICON_PATHS.play))
  } else {
    ctx.translate(76, 76)
    ctx.scale(0.375, 0.375)
    if (nothingDots) {
      ctx.save()
      ctx.globalAlpha = 0.18
      ctx.fillStyle = fg
      ctx.fill(new Path2D(`${ICON_PATHS.starOut} ${ICON_PATHS.starIn}`), 'evenodd')
      ctx.restore()
      ctx.strokeStyle = fg
      ctx.lineWidth = 28
      ctx.lineCap = 'round'
      ctx.setLineDash([2, 52])
      ctx.stroke(new Path2D(`${ICON_PATHS.starOut} ${ICON_PATHS.starIn}`))
      ctx.setLineDash([])
      ctx.fillStyle = ac
      ctx.fill(new Path2D(ICON_PATHS.starIn))
    } else {
      ctx.fillStyle = fg
      ctx.fill(new Path2D(`${ICON_PATHS.starOut} ${ICON_PATHS.starIn}`), 'evenodd')
      if (!mono) {
        ctx.fillStyle = ac
        ctx.fill(new Path2D(ICON_PATHS.starIn))
      }
    }
  }
  ctx.restore()
}

/** PNG (data URL) del icono completo. */
export function iconPng(s: IconStyle, size: number, corner = 0.22): string {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) return ''
  paintIcon(ctx, size, s, true, corner)
  return canvas.toDataURL('image/png')
}

// ── Color: tono y luz (para «Colores propios») ─────────────────────────────────

export function hexToHsl(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16)
  const r = (n >> 16) / 255
  const g = ((n >> 8) & 255) / 255
  const b = (n & 255) / 255
  const mx = Math.max(r, g, b)
  const mn = Math.min(r, g, b)
  const l = (mx + mn) / 2
  let h = 0
  let s = 0
  if (mx !== mn) {
    const d = mx - mn
    s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn)
    h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4
    h *= 60
  }
  return [h, s, l]
}

export function hslToHex(h: number, s: number, l: number): string {
  const f = (n: number): number => {
    const k = (n + h / 30) % 12
    const a = s * Math.min(l, 1 - l)
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))))
  }
  return '#' + [f(0), f(8), f(4)].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()
}
