/**
 * Motor compartido de los 4 visualizadores de Android (Esfera, Cordillera, Túnel y Espejo).
 * Portado 1:1 desde `NcsVisualizerScreen.kt`, `VisualizerStyles.kt`, `VisualizerPreview.kt`
 * y `AudioSpectrumEngine.kt` para usarlo tanto en pantalla completa como en las vistas
 * previas animadas de Ajustes › Apariencia.
 */

export type VisualizerStyleId = 'esfera' | 'cordillera' | 'tunel' | 'espejo'

export interface VisualizerStyleMeta {
  id: VisualizerStyleId
  label: string
  description: string
}

export const VISUALIZER_STYLES: VisualizerStyleMeta[] = [
  { id: 'esfera', label: 'Esfera', description: 'Esfera de puntos con ondas, destellos y barras al pie.' },
  { id: 'cordillera', label: 'Cordillera', description: 'Crestas apiladas con el historial reciente del espectro.' },
  { id: 'tunel', label: 'Túnel', description: 'Anillos concéntricos que avanzan y se deforman con el ritmo.' },
  { id: 'espejo', label: 'Espejo', description: 'Barras clásicas con reflejo inferior y picos que caen.' },
]

export const BANDS = 64

const TWO_PI = Math.PI * 2
const SPHERE_POINTS = 950
const GOLDEN_ANGLE = 2.399963
const STAR_COUNT = 110
const SPARKLE_COUNT = 18
const ORBITER_COUNT = 3
const RIDGE_ROWS = 34
const RIDGE_POINTS = 60
const RIDGE_STEP_SEC = 0.07
const TUNNEL_RINGS = 22
const TUNNEL_SEGMENTS = 48
const MIRROR_BARS = 40

type RGB = [number, number, number]

export interface VisualizerPalette {
  base: RGB
  light: RGB
  accent: RGB
  deep: RGB
}

function mulberry32(seed: number): () => number {
  let a = seed | 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v))
}

/** Acepta `#rrggbb`, `rgb(...)` o `color(srgb ...)` y devuelve RGB 0..255. */
export function parseCssColor(input: string): RGB {
  const hex = /^#?([0-9a-f]{6})$/i.exec(input.trim())
  if (hex) {
    const n = parseInt(hex[1], 16)
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
  }
  const nums = (input.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number)
  if (nums.length === 3 && nums.every(Number.isFinite)) {
    if (input.trim().startsWith('color(')) {
      return [Math.round(nums[0] * 255), Math.round(nums[1] * 255), Math.round(nums[2] * 255)]
    }
    return [Math.round(nums[0]), Math.round(nums[1]), Math.round(nums[2])]
  }
  return [27, 169, 201]
}

function rgbToHsl([r, g, b]: RGB): [number, number, number] {
  const rr = r / 255
  const gg = g / 255
  const bb = b / 255
  const max = Math.max(rr, gg, bb)
  const min = Math.min(rr, gg, bb)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const h =
    max === rr
      ? ((gg - bb) / d + (gg < bb ? 6 : 0)) / 6
      : max === gg
        ? ((bb - rr) / d + 2) / 6
        : ((rr - gg) / d + 4) / 6
  return [h * 360, s, l]
}

function hslToRgb(hDeg: number, s: number, l: number): RGB {
  const h = ((hDeg % 360) + 360) % 360
  const c = (1 - Math.abs(2 * l - 1)) * s
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = l - c / 2
  const [r1, g1, b1] =
    h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x]
  return [Math.round((r1 + m) * 255), Math.round((g1 + m) * 255), Math.round((b1 + m) * 255)]
}

const rgba = ([r, g, b]: RGB, a: number): string => `rgba(${r},${g},${b},${clamp(a, 0, 1)})`

/**
 * Saca la paleta del visualizador a partir del color dominante de la portada o del tema.
 * Igual que en Android: si la carátula es casi monocroma, conserva el cian #1BA9C9.
 */
export function visualizerPaletteOf(colorInput: string): VisualizerPalette {
  const raw = parseCssColor(colorInput)
  const [h0, s0] = rgbToHsl(raw)
  const baseRgb = s0 < 0.12 ? ([27, 169, 201] as RGB) : hslToRgb(h0, clamp(s0 * 1.15, 0.45, 0.85), 0.52)
  const [h, s] = rgbToHsl(baseRgb)
  return {
    base: baseRgb,
    light: hslToRgb(h, s * 0.7, 0.82),
    accent: hslToRgb(h, s, 0.66),
    deep: hslToRgb(h, s, 0.36),
  }
}

/** Espectro sintético con bombo a ~120 bpm para previews y fallback sin audio local. */
export class FakeSpectrum {
  readonly bands = new Float32Array(BANDS)
  loudness = 0

  step(t: number): void {
    const beat = Math.pow(Math.max(0, Math.sin((t * Math.PI * 2) / 0.5)), 12)
    this.loudness = this.loudness * 0.85 + beat * 0.15
    for (let i = 0; i < BANDS; i++) {
      const f = i / BANDS
      const base =
        (1 - f) * 0.7 * (0.55 + 0.45 * beat) +
        0.25 * Math.abs(Math.sin(t * 1.7 + i * 0.35)) * (1 - f * 0.5) +
        0.18 * Math.abs(Math.sin(t * 5.3 + i * 1.3)) * f
      this.bands[i] = this.bands[i] * 0.6 + Math.min(1, base) * 0.4
    }
  }
}

/** Espectro en vivo de 64 bandas log-espaciadas desde Web Audio AnalyserNode. */
export class LiveSpectrum {
  readonly bands = new Float32Array(BANDS)
  loudness = 0
  private freq: Uint8Array<ArrayBuffer> | null = null

  update(analyser: AnalyserNode | null, active: boolean): void {
    if (!analyser || !active) {
      let total = 0
      for (let b = 0; b < BANDS; b++) {
        this.bands[b] *= 0.88
        total += this.bands[b]
      }
      this.loudness = this.loudness * 0.86 + clamp((total / BANDS) * 3, 0, 1) * 0.14
      return
    }
    const bins = analyser.frequencyBinCount
    if (!this.freq || this.freq.length !== bins) {
      this.freq = new Uint8Array(new ArrayBuffer(bins))
    }
    analyser.getByteFrequencyData(this.freq)
    let total = 0
    for (let b = 0; b < BANDS; b++) {
      const startBin = Math.max(1, Math.floor(Math.pow(bins - 1, b / BANDS)))
      const endBin = Math.min(bins, Math.max(startBin + 1, Math.floor(Math.pow(bins - 1, (b + 1) / BANDS))))
      let sum = 0
      let count = 0
      for (let i = startBin; i < endBin; i++) {
        sum += this.freq[i] / 255
        count++
      }
      const raw = count > 0 ? sum / count : 0
      const boosted = clamp(raw * (1 + b * 0.025), 0, 1)
      this.bands[b] = boosted > this.bands[b] ? this.bands[b] + (boosted - this.bands[b]) * 0.55 : this.bands[b] * 0.86
      total += this.bands[b]
    }
    this.loudness = this.loudness * 0.82 + clamp((total / BANDS) * 3, 0, 1) * 0.18
  }
}

interface SpherePoint {
  x: number
  y: number
  z: number
  lat: number
}

interface Star {
  x: number
  y: number
  z: number
  phase: number
  speed: number
}

interface Sparkle {
  angle: number
  dist: number
  phase: number
  rotSpeed: number
  scale: number
  band: number
}

export class EsferaScene {
  readonly sphere: SpherePoint[]
  readonly stars: Star[]
  readonly sparkles: Sparkle[]

  constructor() {
    this.sphere = Array.from({ length: SPHERE_POINTS }, (_, i) => {
      const y = 1 - (2 * (i + 0.5)) / SPHERE_POINTS
      const r = Math.sqrt(Math.max(0, 1 - y * y))
      const phi = i * GOLDEN_ANGLE
      return { x: Math.cos(phi) * r, y, z: Math.sin(phi) * r, lat: Math.asin(y) }
    })

    const rndStars = mulberry32(20260716)
    this.stars = Array.from({ length: STAR_COUNT }, () => ({
      x: rndStars(),
      y: rndStars(),
      z: rndStars(),
      phase: rndStars() * TWO_PI,
      speed: 0.6 + rndStars() * 1.8,
    }))

    const rndSparkles = mulberry32(777)
    this.sparkles = Array.from({ length: SPARKLE_COUNT }, () => ({
      angle: rndSparkles() * TWO_PI,
      dist: 1.25 + rndSparkles() * 0.75,
      phase: rndSparkles() * TWO_PI,
      rotSpeed: (rndSparkles() - 0.5) * 1.6,
      scale: 0.5 + rndSparkles(),
      band: Math.floor(rndSparkles() * BANDS),
    }))
  }
}

export class RidgeState {
  readonly rows: Float32Array[] = []
  lastPush = -1
}

export class TunnelState {
  z = 0
  lastT = -1
}

export class MirrorState {
  readonly peaks = new Float32Array(MIRROR_BARS)
}

export interface VisualizerStates {
  esfera: EsferaScene
  ridge: RidgeState
  tunnel: TunnelState
  mirror: MirrorState
}

export function createVisualizerStates(): VisualizerStates {
  return {
    esfera: new EsferaScene(),
    ridge: new RidgeState(),
    tunnel: new TunnelState(),
    mirror: new MirrorState(),
  }
}

export function drawEsfera(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  bands: Float32Array,
  loud: number,
  pal: VisualizerPalette,
  scene: EsferaScene,
): void {
  const bg = ctx.createLinearGradient(0, 0, 0, h)
  bg.addColorStop(0, '#090D0F')
  bg.addColorStop(0.5, '#0D1113')
  bg.addColorStop(1, '#0A1013')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, w, h)

  const cx = w / 2
  const cy = h / 2
  const minDim = Math.min(w, h)
  const baseR = minDim * 0.34 * (1 + loud * 0.06)
  const spreadX = clamp(w / Math.max(1, h), 1, 2.2)

  // 1. Estrellas de fondo
  for (const s of scene.stars) {
    const drift = t * 0.012 * (0.25 + s.z)
    const sx = ((s.x + drift) % 1) * w
    const sy = s.y * h
    const twinkle = 0.5 + 0.5 * Math.sin(t * s.speed + s.phase)
    const alpha = clamp(0.05 + 0.3 * twinkle * (0.35 + loud), 0, 0.5)
    ctx.fillStyle = rgba(pal.base, alpha)
    ctx.beginPath()
    ctx.arc(sx, sy, minDim * 0.0016 * (0.6 + s.z * 1.6), 0, TWO_PI)
    ctx.fill()
  }

  // 2. Barras de espectro al pie (espejo centro -> bordes)
  const barsPerSide = 42
  const barW = w / (barsPerSide * 2)
  const maxBarH = h * 0.08
  const barRadius = barW * 0.3
  for (let i = 0; i < barsPerSide; i++) {
    const bandIdx = Math.floor((i * (BANDS - 1)) / (barsPerSide - 1))
    const band = bands[bandIdx]
    const bh = minDim * 0.004 + band * maxBarH * (0.35 + loud)
    const alpha = clamp(0.08 + band * 0.42, 0, 0.6)
    ctx.fillStyle = rgba(pal.base, alpha)
    const bw = Math.max(1, barW * 0.62)
    ctx.beginPath()
    ctx.roundRect(cx + i * barW, h - bh, bw, bh, barRadius)
    ctx.roundRect(cx - (i + 1) * barW, h - bh, bw, bh, barRadius)
    ctx.fill()
  }

  // 3. Chispas orbitando con estela
  for (let k = 0; k < ORBITER_COUNT; k++) {
    const dir = k % 2 === 0 ? 1 : -1
    const speed = 0.55 + k * 0.18
    const orbR = baseR * (1.3 + k * 0.22)
    const tilt = 0.3 + k * 0.1
    const baseA = t * speed * dir + k * 2.1
    const treble = bands[40 + k * 6]
    for (let j = 0; j < 7; j++) {
      const a = baseA - dir * j * 0.05 * (1 + loud)
      const fade = 1 - j / 7
      ctx.fillStyle = rgba(pal.base, clamp(0.1 + 0.75 * fade * (0.35 + 0.65 * treble), 0, 1))
      ctx.beginPath()
      ctx.arc(cx + Math.cos(a) * orbR * spreadX, cy + Math.sin(a) * orbR * tilt, baseR * 0.018 * fade * (1 + treble), 0, TWO_PI)
      ctx.fill()
    }
  }

  // 4. Destellos "+"
  ctx.lineCap = 'round'
  ctx.lineWidth = Math.max(1, minDim * 0.0022)
  for (const sp of scene.sparkles) {
    const band = bands[sp.band]
    const pulse = 0.5 + 0.5 * Math.sin(t * 1.8 + sp.phase)
    const alpha = clamp(0.05 + 0.65 * pulse * (0.25 + 0.75 * band), 0, 0.9)
    if (alpha < 0.07) continue
    const px = cx + Math.cos(sp.angle) * baseR * sp.dist * spreadX
    const py = cy + Math.sin(sp.angle) * baseR * sp.dist
    const len = baseR * 0.045 * sp.scale * (0.7 + band)
    const rot = t * sp.rotSpeed + sp.phase
    const c = Math.cos(rot)
    const s2 = Math.sin(rot)
    ctx.strokeStyle = rgba(pal.base, alpha)
    ctx.beginPath()
    ctx.moveTo(px - c * len, py - s2 * len)
    ctx.lineTo(px + c * len, py + s2 * len)
    ctx.moveTo(px + s2 * len, py - c * len)
    ctx.lineTo(px - s2 * len, py + c * len)
    ctx.stroke()
  }

  // 5. Esfera de puntos Fibonacci con ondas viajeras
  const rotY = t * 0.3
  const cosR = Math.cos(rotY)
  const sinR = Math.sin(rotY)
  const dotBase = baseR * 0.016

  for (const p of scene.sphere) {
    const x1 = p.x * cosR + p.z * sinR
    const z1 = -p.x * sinR + p.z * cosR
    const y1 = p.y
    const bandIdx = clamp(Math.floor(((y1 + 1) / 2) * (BANDS - 1)), 0, BANDS - 1)
    const band = bands[bandIdx]
    const ripple = 1 + 0.055 * Math.sin(p.lat * 9 - t * 2.6) * (0.35 + loud) + band * 0.11
    const rr = baseR * ripple
    const sx = cx + x1 * rr
    const sy = cy + y1 * rr
    const depth = (z1 + 1) / 2
    ctx.fillStyle = rgba(pal.base, clamp(0.22 + 0.72 * depth, 0, 1))
    ctx.beginPath()
    ctx.arc(sx, sy, dotBase * (0.55 + 0.85 * depth) * (1 + band * 0.5), 0, TWO_PI)
    ctx.fill()
  }
}

export function drawCordillera(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  bands: Float32Array,
  pal: VisualizerPalette,
  st: RidgeState,
): void {
  if (st.lastPush < 0 || t - st.lastPush >= RIDGE_STEP_SEC || t < st.lastPush) {
    st.lastPush = t
    st.rows.unshift(bands.slice())
    while (st.rows.length > RIDGE_ROWS) st.rows.pop()
  }

  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, w, h)

  const pad = w * 0.11
  const base = h * 0.66
  const gap = h * 0.0135
  const amp = h * 0.19
  const usable = w - pad * 2
  const unitScale = Math.max(1, Math.min(w, h) / 420)
  ctx.lineJoin = 'round'

  for (let r = st.rows.length - 1; r >= 0; r--) {
    const row = st.rows[r]
    const y0 = base - r * gap
    ctx.beginPath()
    ctx.moveTo(pad, y0)
    for (let i = 0; i <= RIDGE_POINTS; i++) {
      const f = i / RIDGE_POINTS
      const c = Math.exp(-Math.pow((f - 0.5) * 2.6, 2))
      const idx = clamp(Math.floor(Math.abs(f - 0.5) * 2 * (BANDS - 1)), 0, BANDS - 1)
      const v = row[idx] + 0.12 * Math.abs(Math.sin(f * 40 + r))
      ctx.lineTo(pad + f * usable, y0 - v * c * amp)
    }
    ctx.lineTo(w - pad, y0)
    ctx.closePath()
    ctx.fillStyle = '#000'
    ctx.fill()
    const front = r === 0
    ctx.strokeStyle = front ? rgba(pal.accent, 1) : rgba(pal.light, clamp(1 - r / 40, 0, 1))
    ctx.lineWidth = (front ? 2 : 1.2) * Math.min(1.8, unitScale)
    ctx.stroke()
  }
}

export function drawTunel(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  bands: Float32Array,
  pal: VisualizerPalette,
  st: TunnelState,
): void {
  const frames = st.lastT < 0 || t < st.lastT ? 1 : clamp((t - st.lastT) * 60, 0, 3)
  st.lastT = t
  const bass = (bands[0] + bands[1] + bands[2] + bands[3]) / 4
  st.z = (st.z + (0.012 + bass * 0.01) * frames) % 1

  ctx.fillStyle = '#0A0410'
  ctx.fillRect(0, 0, w, h)

  const minDim = Math.min(w, h)
  const unit = minDim / 360
  const cx = w / 2 + Math.sin(t * 0.7) * 20 * unit
  const cy = h * 0.4 + Math.cos(t * 0.5) * 16 * unit
  const maxR = 420 * unit
  const colors = [pal.light, pal.accent, pal.deep]
  const strokeUnit = Math.min(1.8, Math.max(1, minDim / 420))

  for (let k = 0; k < TUNNEL_RINGS; k++) {
    const z = (k / TUNNEL_RINGS + st.z) % 1
    const s = Math.pow(z, 2.2)
    const r = 10 * unit + s * maxR
    ctx.beginPath()
    for (let j = 0; j <= TUNNEL_SEGMENTS; j++) {
      const a = (j / TUNNEL_SEGMENTS) * TWO_PI
      const idx = clamp(Math.floor((j / TUNNEL_SEGMENTS) * (BANDS / 2)), 0, BANDS - 1)
      const v = bands[idx] * s * 30 * unit
      const rr = r + v * Math.sin(a * 6 + t * 2)
      const x = cx + Math.cos(a) * rr
      const y = cy + Math.sin(a) * rr
      if (j === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.strokeStyle = rgba(colors[k % 3], clamp(s * 1.6, 0, 1))
    ctx.lineWidth = (1 + s * 3) * strokeUnit
    ctx.stroke()
  }
}

export function drawEspejo(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  bands: Float32Array,
  pal: VisualizerPalette,
  st: MirrorState,
): void {
  const bg = '#07070B'
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, w, h)

  const scale = Math.min(1.8, Math.max(0.7, Math.min(w, h) / 420))
  const cy = h * 0.42
  const side = w * 0.04
  const bw = (w - side * 2) / MIRROR_BARS
  const maxH = h * 0.24
  const gapPx = 3 * scale
  const barW = Math.max(1, bw - gapPx)
  const capH = 2 * scale
  const grad = ctx.createLinearGradient(0, cy - maxH, 0, cy)
  grad.addColorStop(0, rgba(pal.accent, 1))
  grad.addColorStop(1, rgba(pal.deep, 1))
  const reflection = rgba(pal.deep, 0.25)

  for (let i = 0; i < MIRROR_BARS; i++) {
    const idx = clamp(Math.floor((i / MIRROR_BARS) * BANDS * 0.8), 0, BANDS - 1)
    const v = clamp(bands[idx], 0, 1)
    st.peaks[i] = v > st.peaks[i] ? v : Math.max(v, st.peaks[i] - 0.006)
    const bh = v * maxH
    const px = side + i * bw + gapPx / 2
    if (bh > 0.5) {
      ctx.fillStyle = grad
      ctx.fillRect(px, cy - bh, barW, bh)
      ctx.fillStyle = reflection
      ctx.fillRect(px, cy + 4 * scale, barW, bh * 0.55)
    }
    const p = st.peaks[i] * maxH
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(px, cy - p - 5 * scale, barW, capH)
  }

  const fadeH = h * 0.16
  const fade = ctx.createLinearGradient(0, cy + 2, 0, cy + 2 + fadeH)
  fade.addColorStop(0, 'rgba(7,7,11,0)')
  fade.addColorStop(1, bg)
  ctx.fillStyle = fade
  ctx.fillRect(0, cy + 2, w, fadeH)
}

export function drawVisualizer(
  style: VisualizerStyleId,
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  bands: Float32Array,
  loudness: number,
  pal: VisualizerPalette,
  states: VisualizerStates,
): void {
  switch (style) {
    case 'cordillera':
      drawCordillera(ctx, w, h, t, bands, pal, states.ridge)
      break
    case 'tunel':
      drawTunel(ctx, w, h, t, bands, pal, states.tunnel)
      break
    case 'espejo':
      drawEspejo(ctx, w, h, bands, pal, states.mirror)
      break
    case 'esfera':
    default:
      drawEsfera(ctx, w, h, t, bands, loudness, pal, states.esfera)
      break
  }
}
