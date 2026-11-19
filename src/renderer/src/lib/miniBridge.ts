import type { MiniState } from '@shared/accounts'
import type { LyricLine } from '@shared/music'
import { dominantColor } from './palette'
import { audioTime, currentTrack, usePlayer } from '../store/player'
import { likeKey, useLikes } from '../store/likes'

/**
 * Lado de la ventana principal del mini reproductor: le manda el estado (4 veces por segundo)
 * y ejecuta sus órdenes. El audio nunca sale de esta ventana.
 */
let timer = 0
let lyricsFor = ''
let lines: LyricLine[] | null = null
let tint: string | null = null

function lineIndex(t: number): number {
  if (!lines) return -1
  let ans = -1
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].time > t) break
    ans = i
  }
  return ans
}

function push(): void {
  const p = usePlayer.getState()
  const track = currentTrack(p)
  if (!track) return
  const key = likeKey(track)
  if (key !== lyricsFor) {
    lyricsFor = key
    lines = null
    tint = null
    void window.dezzy.music
      .lyrics(track)
      .catch(() => null)
      .then((r) => lyricsFor === key && (lines = r?.ok ? (r.synced ?? null) : null))
    if (track.thumbnail) void dominantColor(track.thumbnail).then((c) => lyricsFor === key && (tint = c))
  }
  const i = lineIndex(audioTime() + 0.2)
  const state: MiniState = {
    title: track.title,
    artists: track.artists,
    thumbnail: track.thumbnail,
    playing: p.status === 'playing',
    loading: p.status === 'loading',
    position: audioTime(),
    duration: p.duration || track.duration || 0,
    liked: useLikes.getState().keys.has(key),
    line: i >= 0 ? lines?.[i]?.text || '♪' : null,
    next: lines?.[i + 1]?.text ?? null,
    tint,
  }
  window.dezzy.mini.state(state)
}

let wired = false
function wire(): void {
  if (wired) return
  wired = true
  window.dezzy.mini.onCommand(({ command, arg }) => {
    const p = usePlayer.getState()
    if (command === 'toggle') p.toggle()
    else if (command === 'next') p.next()
    else if (command === 'prev') p.prev()
    else if (command === 'seek' && arg !== null) p.seek(arg)
    else if (command === 'like') {
      const track = currentTrack(p)
      if (track) useLikes.getState().toggle(track)
    }
    push()
  })
  window.dezzy.mini.onClosed(() => {
    window.clearInterval(timer)
    timer = 0
  })
}

/** Abre el mini reproductor (la ventana grande se oculta hasta que vuelvas). */
export function openMini(): void {
  if (!currentTrack(usePlayer.getState())) return
  wire()
  window.dezzy.mini.open()
  if (!timer) timer = window.setInterval(push, 250)
  push()
}
