/**
 * DJ Dezzy con las claves de cada usuario (Ajustes › DJ). Dezzy no lleva ninguna clave dentro:
 * sin clave de Gemini el DJ dice frases fijas y sin clave de voz habla con la voz del sistema.
 *
 * Las claves se guardan cifradas con el llavero del sistema (safeStorage) y nunca salen de este
 * proceso: la interfaz pide «escribe esto» o «di esto» y recibe el texto o el audio.
 */
import { app, net, safeStorage } from 'electron'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  ELEVENLABS_DEFAULT,
  OPENAI_DEFAULT,
  OPENAI_VOICES,
  type DjKeyCheck,
  type DjProvider,
  type DjState,
  type DjStyle,
  type DjVoiceOption,
  type DjVoiceTry,
} from '@shared/dj'

const GEMINI_MODEL = 'gemini-flash-lite-latest'
const GEMINI = 'https://generativelanguage.googleapis.com/v1beta'

interface Stored {
  gemini: string
  provider: DjProvider
  ttsKey: string
  voice: string
  voiceName: string
}

const EMPTY: Stored = { gemini: '', provider: 'free', ttsKey: '', voice: '', voiceName: '' }
const file = () => join(app.getPath('userData'), 'dj.bin')
let cache: Stored | null = null

function load(): Stored {
  if (cache) return cache
  cache = { ...EMPTY }
  try {
    if (existsSync(file()) && safeStorage.isEncryptionAvailable()) {
      cache = { ...EMPTY, ...(JSON.parse(safeStorage.decryptString(readFileSync(file()))) as Partial<Stored>) }
    }
  } catch {
    cache = { ...EMPTY }
  }
  return cache
}

function persist(): void {
  const data = load()
  if (!safeStorage.isEncryptionAvailable()) return
  if (!data.gemini && !data.ttsKey && data.provider === 'free' && !data.voice) {
    rmSync(file(), { force: true })
    return
  }
  writeFileSync(file(), safeStorage.encryptString(JSON.stringify(data)))
}

const isProvider = (v: unknown): v is DjProvider => v === 'free' || v === 'elevenlabs' || v === 'openai'

/** La voz guardada si vale para el proveedor; si no, la predeterminada. */
function voiceFor(provider: DjProvider, saved: string): string {
  const v = saved.trim()
  if (provider === 'openai') return OPENAI_VOICES.some((o) => o.id === v) ? v : OPENAI_DEFAULT
  if (provider === 'elevenlabs') return /^[A-Za-z0-9]{16,40}$/.test(v) ? v : ELEVENLABS_DEFAULT
  return v
}

export function djState(): DjState {
  const s = load()
  return {
    brain: !!s.gemini,
    provider: s.provider,
    voice: s.voice,
    voiceName: s.voiceName,
    secure: safeStorage.isEncryptionAvailable(),
  }
}

export function saveGemini(key: string): DjState {
  load().gemini = key.trim()
  persist()
  return djState()
}

export function saveVoice(provider: unknown, key: string, voice: string, voiceName: string): DjState {
  const s = load()
  const p = isProvider(provider) ? provider : 'free'
  s.provider = p
  s.ttsKey = p === 'free' ? '' : key.trim()
  s.voice = p === 'free' ? voice.slice(0, 200) : voiceFor(p, voice)
  s.voiceName = voiceName.slice(0, 80)
  persist()
  return djState()
}

/** Sólo cambia la voz del sistema (proveedor gratuito). */
export function forgetVoice(): DjState {
  const s = load()
  s.provider = 'free'
  s.ttsKey = ''
  s.voice = ''
  s.voiceName = ''
  persist()
  return djState()
}

export function forgetGemini(): DjState {
  load().gemini = ''
  persist()
  return djState()
}

/* ── Comprobar claves ── */

const fail = (message: string): DjKeyCheck => ({ ok: false, message, voices: [], remaining: null })
/** Muestras de voz que se pueden descargar: sólo las que ha devuelto ElevenLabs. */
const previews = new Set<string>()

async function get(url: string, headers: Record<string, string>): Promise<Response> {
  return net.fetch(url, { headers, signal: AbortSignal.timeout(15_000) })
}

export async function checkGemini(key: string): Promise<DjKeyCheck> {
  const k = key.trim()
  if (k.length < 10) return fail('Pega tu clave')
  try {
    const r = await get(`${GEMINI}/models?pageSize=1`, { 'x-goog-api-key': k })
    if (r.ok) return { ok: true, message: 'Clave válida', voices: [], remaining: null }
    if (r.status === 400 || r.status === 401 || r.status === 403) return fail('Esa clave no es válida')
    if (r.status === 429) return fail('Has llegado al límite gratuito de hoy')
    return fail(`Google no responde (${r.status})`)
  } catch {
    return fail('Sin conexión. Inténtalo de nuevo')
  }
}

export async function checkVoice(provider: unknown, key: string): Promise<DjKeyCheck> {
  const k = key.trim()
  if (provider === 'free') return { ok: true, message: 'No hace falta clave', voices: [], remaining: null }
  if (k.length < 10) return fail('Pega tu clave')
  try {
    if (provider === 'openai') {
      const r = await get('https://api.openai.com/v1/models', { authorization: `Bearer ${k}` })
      if (r.status === 401) return fail('Esa clave no es válida')
      if (r.status === 429) return fail('Tu cuenta de OpenAI no tiene saldo')
      if (!r.ok) return fail(`OpenAI no responde (${r.status})`)
      return { ok: true, message: 'Clave válida', voices: OPENAI_VOICES, remaining: null }
    }
    if (provider !== 'elevenlabs') return fail('Proveedor desconocido')
    const r = await get('https://api.elevenlabs.io/v1/voices', { 'xi-api-key': k })
    if (r.status === 401 || r.status === 403) return fail('Esa clave no es válida')
    if (!r.ok) return fail(`ElevenLabs no responde (${r.status})`)
    const body = (await r.json()) as { voices?: Array<Record<string, unknown>> }
    const voices: DjVoiceOption[] = (body.voices ?? [])
      .map((o) => {
        const labels = (o.labels ?? {}) as Record<string, string>
        const desc = [labels.description, labels.accent].filter((x) => x && x.trim()).join(' · ') || labels.gender || ''
        const preview = typeof o.preview_url === 'string' && o.preview_url.startsWith('https://') ? o.preview_url : null
        if (preview) previews.add(preview)
        return {
          id: String(o.voice_id ?? ''),
          name: String(o.name ?? '') || 'Voz',
          description: desc ? desc[0].toUpperCase() + desc.slice(1) : '',
          previewUrl: preview,
        }
      })
      .filter((v) => v.id)
    // Las claves con permisos recortados pueden no leer el plan: no pasa nada.
    let remaining: number | null = null
    try {
      const s = await get('https://api.elevenlabs.io/v1/user/subscription', { 'xi-api-key': k })
      if (s.ok) {
        const o = (await s.json()) as { character_limit?: number; character_count?: number }
        remaining = Math.max(0, (o.character_limit ?? 0) - (o.character_count ?? 0))
      }
    } catch {
      remaining = null
    }
    const message = remaining !== null ? `Clave válida · ${remaining.toLocaleString('es-ES')} caracteres restantes` : 'Clave válida'
    return { ok: true, message, voices, remaining }
  } catch {
    return fail('Sin conexión. Inténtalo de nuevo')
  }
}

/** Descarga la muestra de una voz de ElevenLabs (sólo URLs que ha dado su API). */
export async function preview(url: string): Promise<Uint8Array | null> {
  if (!previews.has(url)) return null
  try {
    const r = await net.fetch(url, { signal: AbortSignal.timeout(20_000) })
    return r.ok ? new Uint8Array(await r.arrayBuffer()) : null
  } catch {
    return null
  }
}

/* ── Escribir (Gemini) ── */

/** Pide a Gemini un texto con la clave guardada; null si no hay clave o falla. */
export async function write(prompt: string, json: boolean, maxTokens: number): Promise<string | null> {
  const key = load().gemini
  if (!key || !prompt.trim()) return null
  try {
    const r = await net.fetch(`${GEMINI}/models/${GEMINI_MODEL}:generateContent`, {
      method: 'POST',
      headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt.slice(0, 6000) }] }],
        generationConfig: {
          temperature: json ? 0.7 : 0.8,
          maxOutputTokens: Math.min(Math.max(maxTokens, 40), 600),
          ...(json ? { response_mime_type: 'application/json' } : {}),
        },
      }),
      signal: AbortSignal.timeout(20_000),
    })
    if (!r.ok) return null
    const body = (await r.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> }
    const text = body.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? ''
    return text.trim() || null
  } catch {
    return null
  }
}

/* ── Hablar ── */

function styleInstructions(style: DjStyle): string {
  if (style === 'party') return 'Habla como un DJ de club: mucha energía, ritmo rápido y alegría.'
  if (style === 'chill') return 'Habla tranquilo, cálido y pausado, como radio de madrugada.'
  return 'Habla como un locutor de radio cercano y con ritmo.'
}

/**
 * Graba `text` con la voz guardada (o con `trial`, lo que se está eligiendo en el asistente).
 * Devuelve el MP3, o null si la voz es la gratuita o el proveedor falla: entonces la interfaz
 * usa la voz del sistema.
 */
export async function speak(text: string, style: DjStyle, trial: DjVoiceTry | null): Promise<Uint8Array | null> {
  const s = load()
  const provider = trial ? trial.provider : s.provider
  const key = (trial ? trial.key : s.ttsKey).trim()
  if (provider === 'free' || !key || !text.trim()) return null
  const voice = voiceFor(provider, trial ? trial.voice : s.voice)
  const input = text.slice(0, 1200)
  try {
    const r =
      provider === 'elevenlabs'
        ? await net.fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice}`, {
            method: 'POST',
            headers: { 'xi-api-key': key, 'content-type': 'application/json', accept: 'audio/mpeg' },
            body: JSON.stringify({ text: input, model_id: 'eleven_multilingual_v2' }),
            signal: AbortSignal.timeout(30_000),
          })
        : await net.fetch('https://api.openai.com/v1/audio/speech', {
            method: 'POST',
            headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
            body: JSON.stringify({
              model: 'gpt-4o-mini-tts',
              input,
              voice,
              response_format: 'mp3',
              instructions: styleInstructions(style),
            }),
            signal: AbortSignal.timeout(30_000),
          })
    if (!r.ok) return null
    return new Uint8Array(await r.arrayBuffer())
  } catch {
    return null
  }
}
