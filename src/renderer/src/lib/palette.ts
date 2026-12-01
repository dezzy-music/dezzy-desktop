/**
 * Paletas y tema. Mismos nombres y colores semilla que PalettePickerScreen en Android. A partir
 * de la semilla se rehacen todas las variables de color de theme.css, en oscuro o en claro.
 */
import { currentTrack, usePlayer } from '../store/player'
import { settings, useSettings, type Settings } from '../store/settings'

export const PALETTES: [string, string][] = [
  ['Por defecto', '#ED5564'], ['Blanco total', '#FFFFFF'], ['Spotify', '#1DB954'], ['Azul Océano', '#4A90D9'], ['Ártico', '#00BFFF'], ['Medianoche', '#2C3E50'],
  ['Azul Cielo', '#87CEEB'], ['Cobalto', '#0047AB'], ['Eléctrico', '#7DF9FF'], ['Esmeralda', '#2ECC71'],
  ['Ola Verde Azulada', '#1ABC9C'], ['Bosque', '#228B22'], ['Menta', '#98FF98'], ['Oliva', '#808000'],
  ['Salvia', '#9CAF88'], ['Atardecer', '#E67E22'], ['Dorado', '#F39C12'], ['Ámbar', '#FFBF00'],
  ['Mandarina', '#FF9800'], ['Durazno', '#FFDAB9'], ['Naranja Mango', '#FF8243'], ['Púrpura Real', '#9B59B6'],
  ['Lavanda', '#B39DDB'], ['Uva', '#6B5B95'], ['Violeta', '#EE82EE'], ['Ametista', '#9966CC'],
  ['Ultravioleta', '#645394'], ['Cerezos', '#FFB7C5'], ['Cuarzo Rosa', '#F7CAC9'], ['Magenta', '#FF00FF'],
  ['Rosa Fuerte', '#FF69B4'], ['Rubor', '#DE5D83'], ['Coral', '#FF7F50'], ['Chicle', '#FFC1CC'],
  ['Carmesí', '#DC143C'], ['Vino', '#722F37'], ['Rubí', '#E0115F'], ['Escarlata', '#FF2400'],
  ['Carbón', '#36454F'], ['Plateado', '#C0C0C0'], ['Pizarra', '#708090'], ['Grafito', '#474747'],
  ['Terracota', '#E2725B'], ['Café', '#6F4E37'], ['Moca', '#967969'], ['Arena', '#C2B280'],
  ['Arcilla', '#B66A50'], ['Rosa Pastel', '#FFD1DC'], ['Azul Pastel', '#AEC6CF'], ['Verde Pastel', '#77DD77'],
  ['Amarillo Pastel', '#FDFD96'], ['Purpura Pastel', '#B19CD9'], ['Verde Neón', '#39FF14'], ['Rosa Neón', '#FF10F0'],
  ['Azul Neón', '#00F5FF'], ['Naranja Neón', '#FF5F1F'], ['Ciberpunk', '#FF00FF'], ['Synthwave', '#FF6EC7'],
  ['Océano', '#006994'], ['Bosque Profundo', '#0B3D0B'], ['Otoño', '#D2691E'], ['Invierno', '#ADD8E6'],
  ['Primavera', '#98FB98'], ['Verano', '#FFD700'], ['Crepúsculo', '#4B0082'], ['Aurora', '#00FF7F'],
  ['Dulce', '#FF69B4'], ['Arco Iris', '#FF0000'],
]

export function paletteSeed(name: string): string {
  return PALETTES.find(([n]) => n === name)?.[1] ?? PALETTES[0][1]
}

function hexToHsl(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16)
  const r = ((n >> 16) & 255) / 255
  const g = ((n >> 8) & 255) / 255
  const b = (n & 255) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h * 60, s, l]
}

const hsl = (h: number, s: number, l: number) =>
  `hsl(${Math.round(((h % 360) + 360) % 360)} ${Math.round(Math.min(1, s) * 100)}% ${Math.round(l * 100)}%)`

/** Esquema tipo Material 3: tonos fijos por rol, matiz y croma de la semilla. */
export function schemeFrom(seed: string, dark: boolean, pureBlack: boolean): Record<string, string> {
  const out = baseScheme(seed, dark, pureBlack)
  const l0 = hexToHsl(seed)[2]
  // «Blanco total»: acento blanco puro (negro en tema claro) y grises sin tinte.
  if (l0 >= 0.97) {
    const g = (l: number) => hsl(0, 0, l)
    if (dark)
      Object.assign(out, {
        '--primary': '#ffffff', '--on-primary': '#000000', '--primary-container': g(0.3), '--on-primary-container': '#ffffff',
        '--secondary-container': g(0.17), '--tertiary': g(0.85),
        '--surface': pureBlack ? '#000' : g(0.015), '--surface-low': g(0.07), '--surface-container': g(0.095),
        '--surface-high': g(0.12), '--surface-highest': g(0.165), '--on-surface-variant': g(0.75), '--outline': g(0.5), '--outline-variant': g(0.25),
      })
    else
      Object.assign(out, {
        '--primary': '#000000', '--on-primary': '#ffffff', '--primary-container': g(0.9), '--on-primary-container': '#000000',
        '--secondary-container': g(0.92), '--on-secondary-container': g(0.1), '--tertiary': g(0.25),
        '--surface': '#ffffff', '--surface-low': g(0.975), '--surface-container': g(0.96), '--surface-high': g(0.94),
        '--surface-highest': g(0.92), '--on-surface': g(0.07), '--on-surface-variant': g(0.32), '--outline': g(0.55), '--outline-variant': g(0.85),
      })
  }
  // Spotify: su verde exacto y los grises neutros de su app.
  if (seed.toUpperCase() === '#1DB954') {
    if (dark)
      Object.assign(out, {
        '--primary': '#1ED760', '--on-primary': '#000000', '--primary-container': '#1DB954', '--on-primary-container': '#000000',
        '--secondary-container': '#2a2a2a', '--surface': pureBlack ? '#000' : '#000000', '--surface-low': '#121212',
        '--surface-container': '#181818', '--surface-high': '#1f1f1f', '--surface-highest': '#2a2a2a',
        '--on-surface-variant': '#b3b3b3', '--outline': '#727272', '--outline-variant': '#333333',
      })
    else Object.assign(out, { '--primary': '#1DB954', '--on-primary': '#000000' })
  }
  return out
}

function baseScheme(seed: string, dark: boolean, pureBlack: boolean): Record<string, string> {
  const [h, s0] = hexToHsl(seed)
  // Las semillas grises (Plateado, Grafito…) se quedan casi neutras.
  const s = Math.max(s0, 0.08)
  const c = (v: number) => Math.min(s, v)
  const n = Math.min(s * 0.35, 0.16)
  if (dark) {
    // Fondo casi negro y paneles grises apenas teñidos, como el tema por defecto.
    const base = pureBlack ? 0 : 0.015
    const n2 = Math.min(n, 0.06)
    return {
      '--primary': hsl(h, c(0.85), 0.66),
      '--on-primary': hsl(h, c(0.7), 0.1),
      '--primary-container': hsl(h, c(0.5), 0.32),
      '--on-primary-container': hsl(h, c(0.95), 0.92),
      '--secondary-container': hsl(h, c(0.08), 0.17),
      '--on-secondary-container': '#ffffff',
      '--tertiary': hsl(h + 50, c(0.55), 0.78),
      '--surface': pureBlack ? '#000' : hsl(h, n2, base),
      '--surface-low': hsl(h, n2, base + 0.055),
      '--surface-container': hsl(h, n2, base + 0.08),
      '--surface-high': hsl(h, n2, base + 0.105),
      '--surface-highest': hsl(h, n2, base + 0.15),
      '--on-surface': '#ffffff',
      '--on-surface-variant': hsl(h, n2, 0.72),
      '--outline': hsl(h, n2, 0.49),
      '--outline-variant': hsl(h, n2, 0.24),
    }
  }
  return {
    '--primary': hsl(h, c(0.7), 0.4),
    '--on-primary': '#fff',
    '--primary-container': hsl(h, c(0.95), 0.9),
    '--on-primary-container': hsl(h, c(0.8), 0.14),
    '--secondary-container': hsl(h, c(0.4), 0.9),
    '--on-secondary-container': hsl(h, c(0.4), 0.15),
    '--tertiary': hsl(h + 50, c(0.5), 0.36),
    '--surface': hsl(h, n, 0.98),
    '--surface-low': hsl(h, n, 0.955),
    '--surface-container': hsl(h, n, 0.94),
    '--surface-high': hsl(h, n, 0.92),
    '--surface-highest': hsl(h, n, 0.895),
    '--on-surface': hsl(h, n, 0.11),
    '--on-surface-variant': hsl(h, n, 0.3),
    '--outline': hsl(h, n * 0.7, 0.48),
    '--outline-variant': hsl(h, n, 0.8),
    '--success': '#2e7d4a',
    '--error': '#ba1a1a',
  }
}

const systemDark = window.matchMedia('(prefers-color-scheme: dark)')

export function isDark(s: Pick<Settings, 'theme' | 'dzGlass'>): boolean {
  if (s.theme === 'dezzy') return s.dzGlass === 'dark'
  return s.theme === 'dark' || (s.theme === 'system' && systemDark.matches)
}

/** Color dominante de la portada, sacado de una miniatura de 24×24. */
const dominantCache = new Map<string, string | null>()
export function dominantColor(src: string): Promise<string | null> {
  if (dominantCache.has(src)) return Promise.resolve(dominantCache.get(src) ?? null)
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.referrerPolicy = 'no-referrer'
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = 24
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        if (!ctx) throw new Error('sin canvas')
        ctx.drawImage(img, 0, 0, 24, 24)
        const data = ctx.getImageData(0, 0, 24, 24).data
        // Se premia la saturación para no quedarse con el gris del fondo.
        let best = { score: -1, r: 0, g: 0, b: 0 }
        const buckets = new Map<number, { n: number; r: number; g: number; b: number }>()
        for (let i = 0; i < data.length; i += 4) {
          const [r, g, b] = [data[i], data[i + 1], data[i + 2]]
          const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5)
          const e = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 }
          e.n++
          e.r += r
          e.g += g
          e.b += b
          buckets.set(key, e)
        }
        for (const e of buckets.values()) {
          const r = e.r / e.n
          const g = e.g / e.n
          const b = e.b / e.n
          const max = Math.max(r, g, b)
          const sat = max ? (max - Math.min(r, g, b)) / max : 0
          const score = e.n * (0.25 + sat) * (max > 30 ? 1 : 0.2)
          if (score > best.score) best = { score, r, g, b }
        }
        const hex = '#' + [best.r, best.g, best.b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')
        dominantCache.set(src, hex)
        resolve(hex)
      } catch {
        dominantCache.set(src, null)
        resolve(null)
      }
    }
    img.onerror = () => resolve(null)
    img.src = src
  })
}

let applied = ''
let dynamicSeed: string | null = null

function nothingScheme(dark: boolean): Record<string, string> {
  if (dark) {
    return {
      '--primary': '#D71920',
      '--on-primary': '#FFFFFF',
      '--primary-container': '#4F090C',
      '--on-primary-container': '#FFDAD9',
      '--secondary-container': '#17191D',
      '--on-secondary-container': '#F4F4F0',
      '--tertiary': '#F4F4F0',
      '--surface': '#000000',
      '--surface-low': '#0A0B0D',
      '--surface-container': '#101114',
      '--surface-high': '#17191D',
      '--surface-highest': '#22252B',
      '--on-surface': '#F4F4F0',
      '--on-surface-variant': '#A8ADB8',
      '--outline': '#434750',
      '--outline-variant': '#262930',
      '--success': '#9bd3a6',
      '--error': '#FF5449',
    }
  }
  return {
    '--primary': '#D71920',
    '--on-primary': '#FFFFFF',
    '--primary-container': '#FFDAD9',
    '--on-primary-container': '#5D0A0E',
    '--secondary-container': '#E7E6DF',
    '--on-secondary-container': '#121316',
    '--tertiary': '#121316',
    '--surface': '#F2F2EC',
    '--surface-low': '#EAE9E2',
    '--surface-container': '#E7E6DF',
    '--surface-high': '#DFDED6',
    '--surface-highest': '#D5D4CB',
    '--on-surface': '#121316',
    '--on-surface-variant': '#5A5D66',
    '--outline': '#94969E',
    '--outline-variant': '#CDCCC4',
    '--success': '#2e7d4a',
    '--error': '#BA1A1A',
  }
}

const GLASS_PRESETS = {
  subtle: { blur: '12px', alphaDark: '0.20', alphaLight: '0.64', rim: '0.30' },
  pure: { blur: '18px', alphaDark: '0.28', alphaLight: '0.74', rim: '0.46' },
  intense: { blur: '24px', alphaDark: '0.36', alphaLight: '0.84', rim: '0.64' },
} as const

function apply(): void {
  const s = settings()
  const dark = isDark(s)
  const seed = (s.dynamicColor && dynamicSeed) || paletteSeed(s.palette)
  const root = document.documentElement
  const dezzy = s.theme === 'dezzy'
  const iface = s.interfaceTheme ?? 'normal'
  const glassIntensity = s.glassIntensity ?? 'pure'
  const preset = GLASS_PRESETS[glassIntensity] ?? GLASS_PRESETS.pure
  const pureBlack = (s.pureBlack || iface === 'nothing') && !dezzy
  const key = `${seed}|${dark}|${pureBlack}|${iface}`
  root.dataset.dezzy = String(dezzy)
  root.dataset.interface = iface
  root.dataset.glassIntensity = glassIntensity
  root.dataset.pureblack = String(pureBlack)
  root.style.setProperty('--dz-blur', `${Math.max(0, Math.min(60, s.dzBlur))}px`)
  root.style.setProperty('--dz-op', String(Math.max(5, Math.min(90, s.dzOpacity)) / 100))
  root.style.setProperty('--lg-blur', preset.blur)
  root.style.setProperty('--lg-alpha', dark ? preset.alphaDark : preset.alphaLight)
  root.style.setProperty('--lg-rim', preset.rim)
  root.dataset.theme = dark ? 'dark' : 'light'
  root.dataset.slider = s.slider
  root.dataset.noblur = String(s.disableBlur)
  root.style.colorScheme = dark ? 'dark' : 'light'
  if (key === applied) return
  applied = key
  root.classList.add('theme-anim')
  // Nothing OS usa su esquema técnico monocromo + rojo Bermellón sobre OLED o papel cálido.
  const vars = iface === 'nothing' ? nothingScheme(dark) : seed === PALETTES[0][1] && dark && !pureBlack ? {} : schemeFrom(seed, dark, pureBlack)
  for (const name of [...root.style].filter((p) => p.startsWith('--') && !p.startsWith('--dz-') && !p.startsWith('--lg-'))) root.style.removeProperty(name)
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v)
  window.setTimeout(() => root.classList.remove('theme-anim'), 450)
}

async function followCover(): Promise<void> {
  const s = settings()
  const thumb = currentTrack(usePlayer.getState())?.thumbnail
  if (!s.dynamicColor || !thumb) {
    if (dynamicSeed) {
      dynamicSeed = null
      apply()
    }
    return
  }
  const color = await dominantColor(thumb)
  if (thumb !== currentTrack(usePlayer.getState())?.thumbnail) return
  dynamicSeed = color
  apply()
}

/** Arranca el tema: lo aplica ya y lo rehace cuando cambian los ajustes, el sistema o la portada. */
export function initTheme(): void {
  if (settings().randomPalette) {
    const [name] = PALETTES[Math.floor(Math.random() * PALETTES.length)]
    useSettings.getState().set('palette', name)
  }
  apply()
  useSettings.subscribe((s, prev) => {
    if (s.dynamicColor !== prev.dynamicColor) void followCover()
    apply()
  })
  systemDark.addEventListener('change', apply)
  let lastThumb: string | null | undefined
  usePlayer.subscribe((p) => {
    const thumb = currentTrack(p)?.thumbnail
    if (thumb === lastThumb) return
    lastThumb = thumb
    void followCover()
  })
}
