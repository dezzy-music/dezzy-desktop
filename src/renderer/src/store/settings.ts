import { create } from 'zustand'
import type { AudioQuality } from '@shared/music'
import type { VisualizerStyleId } from '../lib/visualizerEngine'

/** Ajustes de Apariencia y de Reproductor y audio. Sólo viven en este ordenador. */
export interface Settings {
  theme: 'system' | 'dark' | 'light' | 'dezzy'
  /** Estilo global de la interfaz (mismos que Android): Normal, Apple Liquid Glass o Nothing OS. */
  interfaceTheme: 'normal' | 'apple' | 'nothing'
  /** Intensidad del cristal óptico cuando interfaceTheme === 'apple'. */
  glassIntensity: 'subtle' | 'pure' | 'intense'
  /** Dezzy Style: fondo (dezzy-media://bg/…), su tipo y nombre, color del cristal, desenfoque (px) y opacidad (%). */
  dzBg: string
  dzBgKind: 'image' | 'video'
  dzBgName: string
  dzGlass: 'dark' | 'light'
  dzBlur: number
  dzOpacity: number
  /** Video corto de la canción en el panel derecho y en Reproduciendo. */
  canvas: boolean
  /** Cabecera en movimiento en la página del artista (videoclip de su canción más popular). */
  artistCanvas: boolean
  pureBlack: boolean
  dynamicColor: boolean
  palette: string
  randomPalette: boolean
  slider: 'standard' | 'wavy' | 'thick' | 'dots' | 'circular' | 'simple' | 'neon' | 'capsule' | 'double' | 'waveform' | 'star' | 'aurora'
  /** Estilo del visualizador ✨ (Esfera, Cordillera, Túnel, Espejo); se elige en Apariencia. */
  vizMode: VisualizerStyleId
  disableBlur: boolean
  lyricsAlign: 'left' | 'center' | 'right'
  lyricsAnim: 'focus' | 'fade' | 'slide' | 'none'
  lyricsBlur: boolean
  lyricsRomanize: boolean

  quality: AudioQuality
  /** Id del dispositivo de salida; '' es el predeterminado del sistema. */
  sinkId: string
  normalize: boolean
  skipSilence: boolean
  persistentQueue: boolean
  autoSkip: boolean
  /** 0 = sin límite. */
  historyDays: number
  /** Segundos de fundido entre canciones; 0 = sin fundido. */
  crossfade: number
  /** Altura máxima del videoclip (360, 480, 720 o 1080). */
  videoQuality: number
  /** Idioma al que se traduce la letra ('' = sin traducción). */
  translateLang: string
  /** Icono de la app: forma ('d' = d·play, 'star'), colores #RRGGBB y acabado ('solid' | 'nothing_dots' | 'liquid_glass_dark'). */
  iconShape: string
  iconBg: string
  iconFg: string
  iconAc: string
  iconFinish: 'solid' | 'nothing_dots' | 'liquid_glass_dark'
  /** DJ Dezzy (las claves van aparte, cifradas en el proceso principal). */
  djName: string
  /** 'auto', 'es' o 'en'. */
  djLanguage: string
  djStyle: 'radio' | 'party' | 'chill'
  /** Cada cuánto habla: al empezar, al empezar cada bloque o cada 2 canciones. */
  djTalk: 'start' | 'blocks' | 'often'
  /** Lo que el usuario le contó al DJ que le gusta la primera vez (vacío: aún no se lo ha dicho). */
  djTaste: string
}

const KEY = 'dezzy.settings'

const DEFAULTS: Settings = {
  theme: 'dark',
  interfaceTheme: 'normal',
  glassIntensity: 'pure',
  dzBg: '',
  dzBgKind: 'image',
  dzBgName: '',
  dzGlass: 'dark',
  dzBlur: 28,
  dzOpacity: 42,
  canvas: true,
  artistCanvas: true,
  pureBlack: false,
  dynamicColor: false,
  palette: 'Por defecto',
  randomPalette: false,
  slider: 'standard',
  vizMode: 'esfera',
  disableBlur: false,
  lyricsAlign: 'left',
  lyricsAnim: 'focus',
  lyricsBlur: true,
  lyricsRomanize: false,
  quality: 'auto',
  sinkId: '',
  normalize: false,
  skipSilence: false,
  persistentQueue: true,
  autoSkip: true,
  historyDays: 0,
  crossfade: 0,
  videoQuality: 720,
  translateLang: '',
  iconShape: 'd',
  iconBg: '#7C3AED',
  iconFg: '#0B0B10',
  iconAc: '#34D399',
  iconFinish: 'solid',
  djName: 'Dezzy',
  djLanguage: 'auto',
  djStyle: 'radio',
  djTalk: 'blocks',
  djTaste: '',
}

const LEGACY_VIZ: Record<string, VisualizerStyleId> = {
  sphere: 'esfera',
  tunnel: 'tunel',
  galaxy: 'esfera',
}

const VALID_VIZ = new Set<VisualizerStyleId>(['esfera', 'cordillera', 'tunel', 'espejo'])

function read(): Settings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings> & { vizMode?: string }
    const out = { ...DEFAULTS }
    // Sólo se aceptan claves conocidas con el mismo tipo que el valor por defecto.
    for (const k of Object.keys(DEFAULTS) as (keyof Settings)[]) {
      if (typeof raw[k] === typeof DEFAULTS[k]) (out as Record<string, unknown>)[k] = raw[k]
    }
    if (typeof raw.vizMode === 'string') {
      if (VALID_VIZ.has(raw.vizMode as VisualizerStyleId)) out.vizMode = raw.vizMode as VisualizerStyleId
      else if (raw.vizMode in LEGACY_VIZ) out.vizMode = LEGACY_VIZ[raw.vizMode]
      else out.vizMode = 'esfera'
    }
    return out
  } catch {
    return { ...DEFAULTS }
  }
}

interface SettingsStore extends Settings {
  set<K extends keyof Settings>(key: K, value: Settings[K]): void
}

export const useSettings = create<SettingsStore>((set, get) => ({
  ...read(),
  set(key, value) {
    set({ [key]: value } as Partial<Settings>)
    const { set: _omit, ...plain } = get()
    try {
      localStorage.setItem(KEY, JSON.stringify(plain))
    } catch {
      // Sin almacenamiento: el cambio dura hasta cerrar la app.
    }
  },
}))

export function settings(): Settings {
  return useSettings.getState()
}

/** Lo que necesita el proceso principal (calidad del stream y duración del historial). */
function syncMain(s: Settings): void {
  window.dezzy.prefs.player({ quality: s.quality, historyDays: s.historyDays })
}
syncMain(settings())
useSettings.subscribe((s, prev) => {
  if (s.quality !== prev.quality || s.historyDays !== prev.historyDays) syncMain(s)
})
