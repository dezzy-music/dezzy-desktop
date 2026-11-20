/** DJ Dezzy: tipos compartidos entre el proceso principal y la interfaz. */

export type DjProvider = 'free' | 'elevenlabs' | 'openai'
export type DjStyle = 'radio' | 'party' | 'chill'

export interface DjVoiceOption {
  id: string
  name: string
  description: string
  /** Muestra de ElevenLabs; se descarga desde el proceso principal. */
  previewUrl: string | null
}

/** Lo que la interfaz puede saber del DJ: nunca las claves. */
export interface DjState {
  /** Hay clave de Gemini guardada (el «cerebro»). */
  brain: boolean
  provider: DjProvider
  voice: string
  voiceName: string
  /** El cifrado del sistema está disponible (si no, las claves no se guardan en disco). */
  secure: boolean
}

export interface DjKeyCheck {
  ok: boolean
  message: string
  voices: DjVoiceOption[]
  /** Caracteres que le quedan este mes (ElevenLabs), si se sabe. */
  remaining: number | null
}

/** Para «Probar» en el asistente, antes de guardar. */
export interface DjVoiceTry {
  provider: DjProvider
  key: string
  voice: string
}

export const DJ_KEY_URL: Record<'gemini' | 'elevenlabs' | 'openai', string> = {
  gemini: 'https://aistudio.google.com/app/apikey',
  elevenlabs: 'https://elevenlabs.io/app/settings/api-keys',
  openai: 'https://platform.openai.com/api-keys',
}

export const DJ_PROVIDER_NAME: Record<DjProvider, string> = {
  free: 'Voz gratuita',
  elevenlabs: 'ElevenLabs',
  openai: 'OpenAI',
}

/** Sarah: cálida y multilingüe, la misma que en el móvil. */
export const ELEVENLABS_DEFAULT = 'EXAVITQu4vr4xnSDxMaL'
export const OPENAI_DEFAULT = 'nova'

export const OPENAI_VOICES: DjVoiceOption[] = [
  ['nova', 'Nova', 'Cálida y clara'],
  ['coral', 'Coral', 'Alegre'],
  ['shimmer', 'Shimmer', 'Suave'],
  ['sage', 'Sage', 'Serena'],
  ['alloy', 'Alloy', 'Neutra'],
  ['ash', 'Ash', 'Cercana'],
  ['echo', 'Echo', 'Grave'],
  ['onyx', 'Onyx', 'Locutor grave'],
  ['fable', 'Fable', 'Narradora'],
].map(([id, name, description]) => ({ id, name, description, previewUrl: null }))
