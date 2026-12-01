import { create } from 'zustand'

export const EQ_FREQUENCIES = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const

export interface EqPreset {
  id: string
  name: string
  gains: readonly number[]
}

export const EQ_PRESETS: EqPreset[] = [
  { id: 'flat', name: 'Plano', gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { id: 'bass', name: 'Bass Boost', gains: [6, 5, 3.5, 1.5, 0, 0, 0, 0, 0, 0] },
  { id: 'pop', name: 'Pop', gains: [-1, 1.5, 3, 3.5, 1.5, -0.5, -1, 1, 2.5, 3] },
  { id: 'rock', name: 'Rock', gains: [4.5, 3, 1.5, 0, -1, 0.5, 2.5, 4, 4.5, 3.5] },
  { id: 'electronic', name: 'Electrónica', gains: [5, 4, 1.5, 0, -1.5, 1, 2, 3, 4.5, 5] },
  { id: 'acoustic', name: 'Acústico', gains: [2.5, 2, 1, 0.5, 1.5, 1, 2, 3, 2.5, 1.5] },
  { id: 'vocal', name: 'Vocal', gains: [-2, -1.5, 0, 1.5, 3.5, 4, 3, 1.5, 0, -1] },
  { id: 'night', name: 'Club nocturno', gains: [4, 3.5, 2, 0.5, -0.5, 0, 1.5, 2.5, 3, 2] },
]

export interface DspState {
  eqEnabled: boolean
  presetId: string
  bands: number[]
  bassBoost: number
  outputGainDb: number
  limiterEnabled: boolean
  /** -1 = Karaoke (Sin voz), 0 = Normal, +1 = Acapella (Solo voz) */
  vocalMix: number
  /** Atmósfera: filtro Muffled [0..1] y Reverberación [0..1] */
  muffledAmount: number
  reverbMix: number
  setEqEnabled: (on: boolean) => void
  setBand: (index: number, db: number) => void
  applyPreset: (id: string) => void
  setBassBoost: (v: number) => void
  setOutputGainDb: (db: number) => void
  setLimiterEnabled: (on: boolean) => void
  setVocalMix: (mix: number) => void
  setMuffledAmount: (v: number) => void
  setReverbMix: (v: number) => void
  reset: () => void
}

const KEY = 'dezzy.dsp'

type PersistedDsp = Pick<
  DspState,
  'eqEnabled' | 'presetId' | 'bands' | 'bassBoost' | 'outputGainDb' | 'limiterEnabled' | 'vocalMix' | 'muffledAmount' | 'reverbMix'
>

const DEFAULTS: PersistedDsp = {
  eqEnabled: false,
  presetId: 'flat',
  bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  bassBoost: 0,
  outputGainDb: 0,
  limiterEnabled: true,
  vocalMix: 0,
  muffledAmount: 0,
  reverbMix: 0,
}

function read(): PersistedDsp {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<PersistedDsp>
    const bands =
      Array.isArray(raw.bands) && raw.bands.length === 10
        ? raw.bands.map((v) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(-12, Math.min(12, v)) : 0))
        : [...DEFAULTS.bands]
    return {
      eqEnabled: raw.eqEnabled === true,
      presetId: typeof raw.presetId === 'string' ? raw.presetId : DEFAULTS.presetId,
      bands,
      bassBoost: typeof raw.bassBoost === 'number' ? Math.max(0, Math.min(1, raw.bassBoost)) : 0,
      outputGainDb: typeof raw.outputGainDb === 'number' ? Math.max(-12, Math.min(12, raw.outputGainDb)) : 0,
      limiterEnabled: raw.limiterEnabled !== false,
      vocalMix: typeof raw.vocalMix === 'number' ? Math.max(-1, Math.min(1, raw.vocalMix)) : 0,
      muffledAmount: typeof raw.muffledAmount === 'number' ? Math.max(0, Math.min(1, raw.muffledAmount)) : 0,
      reverbMix: typeof raw.reverbMix === 'number' ? Math.max(0, Math.min(1, raw.reverbMix)) : 0,
    }
  } catch {
    return { ...DEFAULTS, bands: [...DEFAULTS.bands] }
  }
}

function persist(s: DspState): void {
  try {
    const out: PersistedDsp = {
      eqEnabled: s.eqEnabled,
      presetId: s.presetId,
      bands: s.bands,
      bassBoost: s.bassBoost,
      outputGainDb: s.outputGainDb,
      limiterEnabled: s.limiterEnabled,
      vocalMix: s.vocalMix,
      muffledAmount: s.muffledAmount,
      reverbMix: s.reverbMix,
    }
    localStorage.setItem(KEY, JSON.stringify(out))
  } catch {
    // Sin almacenamiento.
  }
}

export const useDsp = create<DspState>((set, get) => {
  const update = (patch: Partial<PersistedDsp>) => {
    set(patch)
    persist(get())
  }
  return {
    ...read(),
    setEqEnabled: (eqEnabled) => update({ eqEnabled }),
    setBand: (index, db) => {
      const next = [...get().bands]
      next[index] = Math.max(-12, Math.min(12, Math.round(db * 2) / 2))
      update({ bands: next, presetId: 'custom', eqEnabled: true })
    },
    applyPreset: (id) => {
      const preset = EQ_PRESETS.find((p) => p.id === id)
      if (!preset) return
      update({ presetId: id, bands: [...preset.gains], eqEnabled: id !== 'flat' })
    },
    setBassBoost: (v) => update({ bassBoost: Math.max(0, Math.min(1, v)) }),
    setOutputGainDb: (db) => update({ outputGainDb: Math.max(-12, Math.min(12, db)) }),
    setLimiterEnabled: (limiterEnabled) => update({ limiterEnabled }),
    setVocalMix: (mix) => update({ vocalMix: Math.max(-1, Math.min(1, mix)) }),
    setMuffledAmount: (v) => update({ muffledAmount: Math.max(0, Math.min(1, v)) }),
    setReverbMix: (v) => update({ reverbMix: Math.max(0, Math.min(1, v)) }),
    reset: () => update({ ...DEFAULTS, bands: [...DEFAULTS.bands] }),
  }
})
