/**
 * Icono de la app: dos formas (d·play, la predeterminada, y la estrella de Dezzy) y tres colores
 * libres (fondo, figura y acento). Es el mismo dibujo que en Android, sobre un lienzo de 512.
 */
export type IconShape = 'd' | 'star'

export interface IconStyle {
  shape: IconShape
  bg: string
  fg: string
  ac: string
}

export interface IconPalette {
  name: string
  bg: string
  fg: string
  ac: string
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

/** Normaliza lo guardado: forma conocida y colores #RRGGBB; si no, el original. */
export function iconStyleOf(raw: { iconShape: string; iconBg: string; iconFg: string; iconAc: string }): IconStyle {
  const p = ICON_PALETTES[0]
  return {
    shape: raw.iconShape === 'star' ? 'star' : 'd',
    bg: HEX.test(raw.iconBg) ? raw.iconBg : p.bg,
    fg: HEX.test(raw.iconFg) ? raw.iconFg : p.fg,
    ac: HEX.test(raw.iconAc) ? raw.iconAc : p.ac,
  }
}

export function paletteIndex(s: IconStyle): number {
  return ICON_PALETTES.findIndex((p) => p.bg.toLowerCase() === s.bg.toLowerCase() && p.fg.toLowerCase() === s.fg.toLowerCase() && p.ac.toLowerCase() === s.ac.toLowerCase())
}

/** Pinta el icono en un lienzo 2D de `size` px. `background: false` dibuja sólo la marca. */
export function paintIcon(ctx: CanvasRenderingContext2D, size: number, s: IconStyle, background = true, corner = 0.22, mono?: string): void {
  ctx.save()
  if (background) {
    ctx.fillStyle = s.bg
    ctx.beginPath()
    ctx.roundRect(0, 0, size, size, size * corner)
    ctx.fill()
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
  if (s.shape === 'd') {
    ctx.strokeStyle = fg
    ctx.lineWidth = 56
    ctx.stroke(new Path2D(ICON_PATHS.ring))
    ctx.fillStyle = fg
    ctx.fill(new Path2D(ICON_PATHS.stem))
    ctx.fillStyle = ac
    ctx.fill(new Path2D(ICON_PATHS.play))
  } else {
    ctx.translate(76, 76)
    ctx.scale(0.375, 0.375)
    ctx.fillStyle = fg
    ctx.fill(new Path2D(`${ICON_PATHS.starOut} ${ICON_PATHS.starIn}`), 'evenodd')
    if (!mono) {
      ctx.fillStyle = ac
      ctx.fill(new Path2D(ICON_PATHS.starIn))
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
