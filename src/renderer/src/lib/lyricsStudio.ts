import type { LyricLine, LyricsResult } from '@shared/music'

const OFFSETS_KEY = 'dezzy.lyrics.offsets'
const CUSTOM_KEY = 'dezzy.lyrics.custom'
const SCALE_KEY = 'dezzy.lyrics.scale'

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Sin almacenamiento: sólo vive durante la sesión.
  }
}

export function readLyricsScale(): number {
  try {
    const v = Number(localStorage.getItem(SCALE_KEY))
    return v >= 0.7 && v <= 1.6 ? v : 1
  } catch {
    return 1
  }
}

export function saveLyricsScale(scale: number): void {
  try {
    localStorage.setItem(SCALE_KEY, String(Math.round(scale * 100) / 100))
  } catch {
    // Sin almacenamiento.
  }
}

export function getLyricsOffsetMs(trackKey: string): number {
  const map = readJson<Record<string, number>>(OFFSETS_KEY, {})
  const val = map[trackKey]
  return typeof val === 'number' && Number.isFinite(val) ? Math.max(-10_000, Math.min(10_000, Math.round(val))) : 0
}

export function setLyricsOffsetMs(trackKey: string, offsetMs: number): number {
  const clamped = Math.max(-10_000, Math.min(10_000, Math.round(offsetMs)))
  const map = readJson<Record<string, number>>(OFFSETS_KEY, {})
  if (clamped === 0) delete map[trackKey]
  else map[trackKey] = clamped
  writeJson(OFFSETS_KEY, map)
  return clamped
}

export function formatSyncOffset(offsetMs: number): string {
  if (offsetMs === 0) return '0.0s'
  const sign = offsetMs > 0 ? '+' : '-'
  const sec = Math.abs(offsetMs) / 1000
  return `${sign}${sec.toFixed(1)}s`
}

export function parseRawLyrics(rawText: string, source = 'Personalizada'): LyricsResult | null {
  const trimmed = rawText.trim()
  if (!trimmed) return null
  const synced: LyricLine[] = []
  for (const raw of trimmed.split(/\r?\n/)) {
    const stamps = [...raw.matchAll(/\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g)]
    if (!stamps.length) continue
    const text = raw.replace(/\[[^\]]*\]/g, '').replace(/\s+/g, ' ').trim()
    for (const m of stamps) {
      const time = Number(m[1]) * 60 + Number(m[2].replace(':', '.'))
      if (Number.isFinite(time)) synced.push({ time, text })
    }
  }
  if (synced.length >= 2) {
    synced.sort((a, b) => a.time - b.time)
    return { ok: true, synced, plain: null, source }
  }
  return { ok: true, synced: null, plain: trimmed, source }
}

export function lyricsToRawText(result: Extract<LyricsResult, { ok: true }> | null): string {
  if (!result) return ''
  if (result.synced?.length) {
    return result.synced
      .map((l) => {
        const m = Math.floor(Math.max(0, l.time) / 60)
        const s = Math.max(0, l.time) - m * 60
        const sec = s.toFixed(2).padStart(5, '0')
        return `[${String(m).padStart(2, '0')}:${sec}] ${l.text}`.trimEnd()
      })
      .join('\n')
  }
  return result.plain ?? ''
}

export function getCustomLyrics(trackKey: string): LyricsResult | null {
  const map = readJson<Record<string, string>>(CUSTOM_KEY, {})
  const raw = map[trackKey]
  return raw ? parseRawLyrics(raw, 'Editada') : null
}

export function setCustomLyrics(trackKey: string, rawText: string): LyricsResult | null {
  const map = readJson<Record<string, string>>(CUSTOM_KEY, {})
  const parsed = parseRawLyrics(rawText, 'Editada')
  if (!parsed) {
    delete map[trackKey]
  } else {
    map[trackKey] = rawText
  }
  writeJson(CUSTOM_KEY, map)
  return parsed
}

export function clearCustomLyrics(trackKey: string): void {
  const map = readJson<Record<string, string>>(CUSTOM_KEY, {})
  if (trackKey in map) {
    delete map[trackKey]
    writeJson(CUSTOM_KEY, map)
  }
  setLyricsOffsetMs(trackKey, 0)
}
