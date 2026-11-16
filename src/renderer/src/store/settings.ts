import { create } from 'zustand'
import type { AudioQuality } from '@shared/music'

/** Ajustes de Apariencia y de Reproductor y audio. Sólo viven en este ordenador. */
export interface Settings {
  theme: 'system' | 'dark' | 'light'
  pureBlack: boolean
  dynamicColor: boolean
  palette: string
  randomPalette: boolean
  slider: 'standard' | 'wavy' | 'thick' | 'dots'
  disableBlur: boolean
  lyricsAlign: 'left' | 'center' | 'right'
  lyricsAnim: 'focus' | 'fade' | 'slide' | 'none'

  quality: AudioQuality
  /** Id del dispositivo de salida; '' es el predeterminado del sistema. */
  sinkId: string
  normalize: boolean
  skipSilence: boolean
  persistentQueue: boolean
  autoSkip: boolean
  /** 0 = sin límite. */
  historyDays: number
}

const KEY = 'dezzy.settings'

const DEFAULTS: Settings = {
  theme: 'dark',
  pureBlack: false,
  dynamicColor: false,
  palette: 'Por defecto',
  randomPalette: false,
  slider: 'standard',
  disableBlur: false,
  lyricsAlign: 'left',
  lyricsAnim: 'focus',
  quality: 'auto',
  sinkId: '',
  normalize: false,
  skipSilence: false,
  persistentQueue: true,
  autoSkip: true,
  historyDays: 0,
}

function read(): Settings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>
    const out = { ...DEFAULTS }
    // Sólo se aceptan claves conocidas con el mismo tipo que el valor por defecto.
    for (const k of Object.keys(DEFAULTS) as (keyof Settings)[]) {
      if (typeof raw[k] === typeof DEFAULTS[k]) (out as Record<string, unknown>)[k] = raw[k]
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
