/**
 * DJ Dezzy en el escritorio: arma la sesión, la pone y habla entre canciones con el guion de
 * Gemini y la voz que el usuario haya puesto en Ajustes › DJ (o la del sistema, gratis).
 */
import { create } from 'zustand'
import type { DjState, DjStyle, DjVoiceTry } from '@shared/dj'
import type { Track } from '@shared/music'
import { blocksOf, buildPersonalSet, buildRequestSet, type DjBlock, type DjKind, type DjPick } from '../lib/djSet'
import { linkedProfile, useAccounts } from './accounts'
import { duckMusic, usePlayer } from './player'
import { settings, useSettings } from './settings'
import { useUi } from './ui'

export const DJ_SOURCE = 'DJ Dezzy'

const DEFAULT_VIBES = [
  'Ritmos de power pop para esta noche',
  'Lo-fi house atmosférico',
  'Alternativo intenso de tu playlist',
  'Trap y reggaetón para motivar',
]

export const KIND_LABEL: Record<DjKind, string> = {
  request: 'Lo que has pedido',
  favorites: 'Tus favoritas',
  throwback: 'Hace tiempo que no oyes',
  artist: 'Nuevas de tus artistas',
  discovery: 'Descubrimiento',
}

export const KIND_ICON: Record<DjKind, string> = {
  request: 'auto_awesome',
  favorites: 'favorite',
  throwback: 'history',
  artist: 'person_add',
  discovery: 'explore',
}

/** 'asking': el DJ aún no conoce al usuario y le ha preguntado qué le gusta. */
type Status = 'idle' | 'asking' | 'building' | 'live'

interface DjStore {
  /** Lo que guarda el proceso principal (si hay cerebro y qué voz). null hasta cargarlo. */
  setup: DjState | null
  status: Status
  /** Lo que está diciendo (o lo último que dijo). */
  line: string | null
  speaking: boolean
  vibes: string[]
  picks: DjPick[]
  blocks: DjBlock[]
  /** Aviso si algo falla al armar la sesión. */
  error: string | null
  /** Se pidió abrir el asistente de claves (lo recoge Ajustes › DJ al montarse). */
  wizardRequest: boolean
  refreshSetup(): Promise<void>
  /** Sin cerebro (Gemini) el DJ no puede mezclar: abre Ajustes › DJ con el asistente. */
  requireKeys(): boolean
  /** Primera vez: «No te conozco, cuéntame qué te gusta». */
  askTaste(): Promise<void>
  /** La respuesta del usuario: se guarda y arma la estación con ella. */
  answerTaste(text: string): Promise<void>
  loadVibes(): Promise<void>
  start(request?: string | null): Promise<void>
  stop(): void
  skipBlock(): void
  /** «Más tranquilo» / «Más movido»: rehace lo que viene. */
  steer(mood: 'calm' | 'energy'): Promise<void>
}

/* ── Voz ── */

let audioCtx: AudioContext | null = null
let current: AudioBufferSourceNode | null = null
let talkId = 0

function stopVoice(): void {
  talkId++
  try {
    current?.stop()
  } catch {
    // Ya había terminado.
  }
  current = null
  window.speechSynthesis?.cancel()
}

function langOf(): string {
  const l = settings().djLanguage
  if (l === 'en') return 'en-US'
  return 'es-ES'
}

/** La voz del sistema (gratis). Se elige una del idioma, mejor si es «natural» u «online». */
function systemVoice(lang: string, wanted: string): SpeechSynthesisVoice | null {
  const all = window.speechSynthesis?.getVoices() ?? []
  const exact = all.find((v) => v.voiceURI === wanted || v.name === wanted)
  if (exact) return exact
  const same = all.filter((v) => v.lang.toLowerCase().startsWith(lang.slice(0, 2)))
  return same.find((v) => /natural|online/i.test(v.name)) ?? same[0] ?? null
}

export function systemVoices(): SpeechSynthesisVoice[] {
  const lang = langOf().slice(0, 2)
  return (window.speechSynthesis?.getVoices() ?? []).filter((v) => v.lang.toLowerCase().startsWith(lang))
}

async function playBytes(bytes: Uint8Array, id: number): Promise<void> {
  audioCtx ??= new AudioContext()
  if (audioCtx.state === 'suspended') await audioCtx.resume().catch(() => undefined)
  const copy = bytes.slice().buffer
  const buffer = await audioCtx.decodeAudioData(copy)
  if (id !== talkId) return
  await new Promise<void>((resolve) => {
    const src = audioCtx!.createBufferSource()
    src.buffer = buffer
    src.connect(audioCtx!.destination)
    src.onended = () => resolve()
    current = src
    src.start()
  })
}

function speakSystem(text: string, voiceName: string, id: number): Promise<void> {
  return new Promise((resolve) => {
    const synth = window.speechSynthesis
    if (!synth || id !== talkId) return resolve()
    const u = new SpeechSynthesisUtterance(text)
    u.lang = langOf()
    const v = systemVoice(u.lang, voiceName)
    if (v) u.voice = v
    u.rate = settings().djStyle === 'party' ? 1.1 : settings().djStyle === 'chill' ? 0.92 : 1
    u.onend = () => resolve()
    u.onerror = () => resolve()
    synth.speak(u)
  })
}

/**
 * Dice `text` con la voz guardada; si no hay voz de pago (o falla), con la del sistema.
 * `trial`: la voz que se está probando en el asistente. Baja la música mientras habla.
 */
export async function say(text: string, trial?: DjVoiceTry | null, systemName?: string): Promise<void> {
  stopVoice()
  const id = talkId
  useDj.setState({ speaking: true })
  duckMusic(true)
  try {
    const style: DjStyle = settings().djStyle
    const bytes = trial === undefined || trial ? await window.dezzy.dj.speak(text, style, trial ?? null) : null
    if (id !== talkId) return
    if (bytes?.length) await playBytes(bytes, id).catch(() => speakSystem(text, systemName ?? '', id))
    else await speakSystem(text, systemName ?? useDj.getState().setup?.voice ?? '', id)
  } finally {
    if (id === talkId) {
      useDj.setState({ speaking: false })
      duckMusic(false)
    }
  }
}

/** Para la voz (botón «Parar» del asistente o al terminar la sesión). */
export function hush(): void {
  stopVoice()
  useDj.setState({ speaking: false })
  duckMusic(false)
}

/** Reproduce la muestra de una voz de ElevenLabs. */
export async function playPreview(url: string): Promise<boolean> {
  stopVoice()
  const id = talkId
  const bytes = await window.dezzy.dj.preview(url)
  if (!bytes?.length || id !== talkId) return false
  useDj.setState({ speaking: true })
  try {
    await playBytes(bytes, id)
  } finally {
    if (id === talkId) useDj.setState({ speaking: false })
  }
  return true
}

/* ── Guion ── */

const firstName = () => linkedProfile(useAccounts.getState().accounts).name?.split(' ')[0] ?? ''

function languageInstruction(): string {
  const l = settings().djLanguage
  if (l === 'es') return 'Responde en español.'
  if (l === 'en') return 'Respond in English.'
  return 'Responde en español.'
}

function styleInstruction(): string {
  const s = settings().djStyle
  if (s === 'party') return 'Estilo: fiesta, muy animado, como un DJ de club. Frases cortas.'
  if (s === 'chill') return 'Estilo: tranquilo, cálido y pausado, como radio de madrugada. Nada de gritos.'
  return 'Estilo: locutor de radio cercano y con ritmo.'
}

/** Frase fija cuando no hay cerebro (o Gemini no responde). */
function fixedLine(pick: DjPick, first: boolean, request: string | null): string {
  const en = settings().djLanguage === 'en'
  const name = settings().djName || 'Dezzy'
  const user = firstName()
  const artist = pick.track.artists.split(',')[0]
  const t = pick.track.title
  const hello = first ? (en ? `Hi${user ? ` ${user}` : ''}, I'm ${name}, your DJ. ` : `Hola${user ? `, ${user}` : ''}. Soy ${name}, tu DJ. `) : ''
  if (en) {
    const body: Record<DjKind, string> = {
      request: `You asked for ${request ?? 'something special'}: here's ${t} by ${artist}.`,
      favorites: `Let's start with what you love lately: ${t} by ${artist}.`,
      throwback: `A throwback: ${t}, you used to play it a lot.`,
      artist: `Something new from ${artist} you haven't heard yet: ${t}.`,
      discovery: `Now something new${pick.seed ? ` that sounds like ${pick.seed}` : ''}. This is ${t} by ${artist}.`,
    }
    return hello + body[pick.kind]
  }
  const body: Record<DjKind, string> = {
    request: `Marchando: ${request ?? 'lo que me has pedido'}. Arrancamos con ${t}, de ${artist}.`,
    favorites: `${first ? 'Empezamos' : 'Volvemos'} con lo que más te gusta últimamente: ${t}, de ${artist}.`,
    throwback: `Un recuerdo: ${t}, que ponías mucho hace unos meses.`,
    artist: `De ${artist}, una que todavía no tienes fichada: ${t}.`,
    discovery: `Ahora, algo nuevo${pick.seed ? ` que suena parecido a «${pick.seed}»` : ''}. Escucha ${t}, de ${artist}.`,
  }
  return hello + body[pick.kind]
}

/** Lo último que dijo en esta sesión, para no repetir ideas ni muletillas. */
const recentLines: string[] = []

const ANGLES = [
  'un dato curioso y poco conocido de la canción',
  'una anécdota de cómo se grabó o se compuso',
  'qué detalle escuchar en la canción (un instrumento, la voz, el ritmo)',
  'cómo conecta con lo que sonaba antes',
  'el momento o ambiente ideal para esta canción',
  'algo sobre la trayectoria del artista en ese momento',
]

function remember(line: string): string {
  recentLines.push(line)
  if (recentLines.length > 6) recentLines.shift()
  return line
}

async function scriptFor(pick: DjPick, first: boolean, request: string | null): Promise<string> {
  if (first) recentLines.length = 0
  const setup = useDj.getState().setup
  if (!setup?.brain) return remember(fixedLine(pick, first, request))
  const name = settings().djName || 'Dezzy'
  const user = firstName()
  const why = pick.reason ? ` Motivo por el que suena (cuéntalo con naturalidad): ${pick.reason}` : ''
  const song = `'${pick.track.title}' de '${pick.track.artists}'`
  let prompt: string
  if (first) {
    // Sólo al empezar: se presenta por su nombre y saluda (con el nombre del oyente si lo sabe).
    const who = user ? ` El oyente se llama ${user}.` : ''
    const taste = settings().djTaste ? ` Lo que te contó que le gusta: «${settings().djTaste}».` : ''
    prompt = `Eres ${name}, el DJ con IA de la app Dezzy.${who}${taste} Preséntate por tu nombre y saluda en una sola frase corta. Vas a empezar la sesión con ${song}.${why} Añade 1 dato curioso rápido. Máximo 3 frases. ${languageInstruction()} ${styleInstruction()}`
  } else {
    const angle = ANGLES[Math.floor(Math.random() * ANGLES.length)]
    const memory = recentLines.length
      ? ` Lo que ya dijiste antes (no repitas ideas, aperturas ni muletillas): ${recentLines
          .slice(-4)
          .map((l) => `«${l}»`)
          .join(' | ')}.`
      : ''
    prompt = `Eres el DJ con IA de la app Dezzy y ya estás en mitad de la sesión. REGLAS: ya te presentaste. NO digas tu nombre, NO saludes y NO digas el nombre del oyente. No empieces con «¡Hola!», «¿Qué tal?» ni «Seguimos». Ahora suena ${song}.${why} Enfoque de esta vez: ${angle}.${memory} Habla natural, como un locutor que conoce al oyente. Máximo 2 frases. ${languageInstruction()} ${styleInstruction()}`
  }
  const text = await window.dezzy.dj.write(prompt, false, 120)
  return remember(text?.replace(/\*+/g, '').trim() || fixedLine(pick, first, request))
}

/* ── Sesión ── */

let request: string | null = null
let spoken = 0
let skips = 0
let lastIndex = -1
let lastTrack: Track | null = null
let lastPos = 0

function speaksAt(index: number, blocks: DjBlock[]): boolean {
  if (index === 0) return true
  const talk = settings().djTalk
  if (talk === 'start') return false
  const blockStart = blocks.some((b) => b.start === index)
  if (talk === 'often') return blockStart || index - spoken >= 2
  return blockStart
}

export function blockAt(index: number, blocks: DjBlock[]): DjBlock | null {
  let found: DjBlock | null = null
  for (const b of blocks) if (b.start <= index) found = b
  return found
}

function live(): boolean {
  const p = usePlayer.getState()
  return useDj.getState().status === 'live' && p.source === DJ_SOURCE
}

/** Vigila la cola: habla al empezar cada bloque y se adapta si saltas lo nuevo. */
usePlayer.subscribe((p, prev) => {
  if (p.index === prev.index && p.queue === prev.queue) {
    lastPos = p.position
    return
  }
  const dj = useDj.getState()
  if (dj.status === 'live' && p.source !== DJ_SOURCE) {
    // Ha puesto otra cosa: la sesión termina sin decir nada.
    hush()
    useDj.setState({ status: 'idle' })
    return
  }
  if (!live() || p.index === lastIndex) return
  // Mientras se carga la cola nueva, el índice aún puede ser el de antes.
  if (p.queue[p.index]?.videoId !== dj.picks[p.index]?.track.videoId) return
  const prevTrack = lastTrack
  const wasSkip = prevTrack && p.index === lastIndex + 1 && lastPos < 30
  lastIndex = p.index
  lastTrack = p.queue[p.index] ?? null
  lastPos = 0
  const blocks = dj.blocks
  const block = blockAt(p.index, blocks)

  // Dos saltos seguidos en lo nuevo: vuelve a lo suyo.
  skips = wasSkip ? skips + 1 : 0
  if (skips >= 2 && block && (block.kind === 'discovery' || block.kind === 'artist')) {
    skips = 0
    const next = blocks.find((b) => b.start > p.index && (b.kind === 'favorites' || b.kind === 'throwback'))
    if (next) {
      const line = settings().djLanguage === 'en' ? "Okay, not that. Back to your favourites." : 'Vale, eso no. Vuelvo a lo tuyo.'
      useDj.setState({ line })
      void say(line)
      usePlayer.getState().playAt(next.start)
      return
    }
  }

  const pick = dj.picks[p.index]
  if (!pick || !speaksAt(p.index, blocks)) return
  spoken = p.index
  const first = p.index === 0
  void scriptFor(pick, first, request).then((line) => {
    if (!live() || usePlayer.getState().index !== p.index) return
    useDj.setState({ line })
    void say(line)
  })
})

export const useDj = create<DjStore>((set, get) => ({
  setup: null,
  status: 'idle',
  line: null,
  speaking: false,
  vibes: DEFAULT_VIBES,
  picks: [],
  blocks: [],
  error: null,
  wizardRequest: false,

  async refreshSetup() {
    set({ setup: await window.dezzy.dj.get() })
  },

  requireKeys() {
    if (get().setup?.brain) return false
    set({ wizardRequest: true, status: get().status === 'live' ? 'live' : 'idle' })
    useUi.getState().openSettings('dj')
    return true
  },

  async askTaste() {
    hush()
    useUi.getState().navigate('dj')
    const en = settings().djLanguage === 'en'
    const name = settings().djName || 'Dezzy'
    const user = firstName()
    const fallback = en
      ? `Hi${user ? ` ${user}` : ''}, I'm ${name}. I don't know you yet: tell me what you like (artists, genres, the mood you're in) and I'll build you a station around it.`
      : `Hola${user ? `, ${user}` : ''}, soy ${name}. Todavía no te conozco: cuéntame qué te gusta (artistas, géneros, el plan que tienes) y te pongo una estación basada en eso.`
    set({ status: 'asking', error: null, line: fallback })
    const text = await window.dezzy.dj
      .write(
        `Eres ${name}, el DJ con IA de la app de música Dezzy.${user ? ` El usuario se llama ${user}.` : ''} Es la primera vez que hablas con él y todavía no conoces sus gustos. Preséntate en una frase y pídele con naturalidad que te cuente qué música le gusta (artistas, géneros o el momento) para ponerle una estación basada en eso. Máximo 2 frases, sin listas ni emojis. ${languageInstruction()} ${styleInstruction()}`,
        false,
        90,
      )
      .catch(() => null)
    if (get().status !== 'asking') return
    const line = text?.replace(/\*+/g, '').trim() || fallback
    set({ line })
    void say(line)
  },

  async answerTaste(text) {
    const taste = text.trim().slice(0, 300)
    if (!taste) return
    useSettings.getState().set('djTaste', taste)
    await get().start(taste)
  },

  async loadVibes() {
    if (!get().setup) await get().refreshSetup()
    if (!get().setup?.brain) return
    const top = await window.dezzy.history.top(25).catch(() => [])
    const taste = settings().djTaste
    if (!top.length && !taste) return
    const ctx = top.length ? top.map((p) => `${p.track.title} - ${p.track.artists}`).join('; ') : taste
    const text = await window.dezzy.dj.write(
      `Basándote en estos gustos musicales del usuario: "${ctx}", genera exactamente 4 sugerencias breves de vibras o estados de ánimo musicales en español, al estilo de un DJ con IA (por ejemplo: "Ritmos de power pop para esta noche", "Lo-fi house atmosférico"). Devuelve un JSON con el campo "vibes": array de 4 strings de máximo 8 palabras cada uno.`,
      true,
      200,
    )
    try {
      const vibes = (JSON.parse((text ?? '').replace(/^```json|```$/g, '').trim()) as { vibes?: unknown }).vibes
      if (Array.isArray(vibes)) {
        const list = vibes.filter((v): v is string => typeof v === 'string' && !!v.trim()).slice(0, 4)
        if (list.length) set({ vibes: list })
      }
    } catch {
      // Se quedan las de siempre.
    }
  },

  async start(req = null) {
    if (get().status === 'building') return
    if (!get().setup) await get().refreshSetup()
    if (get().requireKeys()) return
    const wanted = req?.trim() || null
    // Primera vez y sin pedir nada concreto: antes de mezclar, pregunta qué le gusta.
    if (!wanted && !settings().djTaste) return get().askTaste()
    // Si lo primero que hace es pedir algo, eso ya dice lo que le gusta.
    if (wanted && !settings().djTaste) useSettings.getState().set('djTaste', wanted.slice(0, 300))
    hush()
    request = wanted
    set({ status: 'building', error: null, line: null })
    let picks: DjPick[] = []
    try {
      if (request) {
        let query = request
        if (get().setup?.brain) {
          const q = await window.dezzy.dj.write(
            `El usuario de una app de música ha pedido: '${request}'. Devuelve ÚNICAMENTE los términos de búsqueda ideales (género, artista o ambiente) para buscar playlists en YouTube Music. Nunca repitas palabras genéricas como 'vibra', 'vibe', 'mood' o 'mix': tradúcelas a géneros o ambientes concretos. Sin comillas ni explicaciones.`,
            false,
            40,
          )
          if (q) query = q.replace(/["«»\n]/g, ' ').trim().slice(0, 120) || request
        }
        picks = await buildRequestSet(request, query)
      } else {
        picks = await buildPersonalSet()
        // Sin historial todavía: arranca con lo que contó que le gusta (o, si no, con los éxitos del momento).
        if (!picks.length) {
          const taste = settings().djTaste
          request = taste || (settings().djLanguage === 'en' ? "today's hits" : 'los éxitos del momento')
          picks = await buildRequestSet(request, taste || 'éxitos del momento')
        }
      }
    } catch {
      picks = []
    }
    if (!picks.length) {
      set({ status: 'idle', error: 'No he podido armar la sesión. Comprueba tu conexión e inténtalo otra vez.' })
      return
    }
    spoken = 0
    skips = 0
    lastIndex = -1
    lastTrack = null
    set({ picks, blocks: blocksOf(picks), status: 'live' })
    usePlayer.getState().playTracks(
      picks.map((p) => p.track),
      0,
      DJ_SOURCE,
    )
  },

  stop() {
    hush()
    if (get().status === 'asking') return set({ status: 'idle', line: null })
    set({ status: 'idle', line: null })
  },

  skipBlock() {
    const p = usePlayer.getState()
    if (!live()) return
    const next = get().blocks.find((b) => b.start > p.index)
    if (next) p.playAt(next.start)
    else p.next()
  },

  async steer(mood) {
    const p = usePlayer.getState()
    const now = p.queue[p.index]
    if (!live() || !now) return
    const en = settings().djLanguage === 'en'
    const artist = now.artists.split(',')[0]
    const wish = mood === 'calm' ? 'algo más tranquilo' : 'algo más movido'
    let query = `${mood === 'calm' ? 'chill' : 'upbeat'} ${artist}`
    if (get().setup?.brain) {
      const q = await window.dezzy.dj.write(
        `Está sonando '${now.title}' de '${now.artists}' y el usuario quiere ${wish}. Devuelve ÚNICAMENTE unos términos de búsqueda para YouTube Music con canciones de ese estilo. Sin comillas ni explicaciones.`,
        false,
        40,
      )
      if (q) query = q.replace(/["«»\n]/g, ' ').trim().slice(0, 120) || query
    }
    const more = await buildRequestSet(wish, query)
    if (!more.length || !live()) return
    const keep = get().picks.slice(0, p.index + 1)
    const picks = [...keep, ...more.filter((m) => m.track.videoId !== now.videoId)]
    set({ picks, blocks: blocksOf(picks) })
    usePlayer.getState().replaceUpcoming(picks.slice(p.index + 1).map((x) => x.track))
    const line = en
      ? mood === 'calm'
        ? "Got it, slowing things down."
        : "Let's turn it up."
      : mood === 'calm'
        ? 'Hecho: bajo revoluciones.'
        : 'Hecho: subimos el ritmo.'
    set({ line })
    void say(line)
  },
}))

/** Abre la pantalla del DJ. */
export function openDj(): void {
  useUi.getState().navigate('dj')
}
