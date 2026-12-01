import { useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type ReactNode, type WheelEvent as ReactWheelEvent } from 'react'
import { hiRes, safeArtUrl } from '../lib/art'
import {
  clearCustomLyrics,
  getCustomLyrics,
  getLyricsOffsetMs,
  lyricsToRawText,
  readLyricsScale,
  saveLyricsScale,
  setCustomLyrics,
  setLyricsOffsetMs,
} from '../lib/lyricsStudio'
import { romanizeLine } from '../lib/romanize'
import type { LyricLine, LyricsResult, Track } from '@shared/music'
import { openArtistByName } from '../lib/open'
import { dominantColor } from '../lib/palette'
import { useLikes, useLiked } from '../store/likes'
import { audioTime, currentTrack, formatTime, usePlayer } from '../store/player'
import { useSettings, type Settings } from '../store/settings'
import { useUi } from '../store/ui'
import { Icon } from './Icon'
import { CodecMatrixModal } from './CodecMatrixModal'
import { EditLyricsDialog, LYRIC_LANGS, LyricsStudioPanel, SearchLyricsDialog } from './LyricsStudioBar'
import { playerToolsMenu, trackMenu, useMenu } from './Menu'
import { ShareSheet } from './ShareSheet'
import { VideoPane } from './VideoPane'
import { Visualizer } from './Visualizer'
import { DevicesButton } from './DevicesPanel'
import { Range } from './Layout'

/** Reproduciendo a pantalla completa (boceto B): toda la ventana, como la pantalla completa de Spotify. */
export function NowPlaying() {
  const p = usePlayer()
  const track = currentTrack(p)
  const close = () => useUi.getState().setNowPlaying(false)
  const disableBlur = useSettings((s) => s.disableBlur)
  const overlay = useUi((s) => s.share !== null || s.visualizer)
  const [showLyrics, setShowLyrics] = useState(true)
  const tint = useTint(track?.thumbnail)
  const [mode, setMode] = useState<'song' | 'video'>('song')
  const [lines, setLines] = useState<LyricLine[] | null>(null)
  const liked = useLiked(track)
  const menu = useMenu()

  // Atajos propios de Reproduciendo: L, V, Z y Esc. Espacio, flechas, M… son los de Ajustes › Atajos.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      const typing = el.tagName === 'INPUT' && (el as HTMLInputElement).type !== 'range'
      if (typing || e.ctrlKey || e.metaKey || e.altKey || overlay) return
      if (e.key === 'Escape') close()
      else if (e.key.toLowerCase() === 'l') setShowLyrics((v) => !v)
      else if (e.key.toLowerCase() === 'v') setMode((m) => (m === 'song' ? 'video' : 'song'))
      else if (e.key === 'F11' || e.key.toLowerCase() === 'z') {
        e.preventDefault()
        useUi.getState().setVisualizer(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [overlay])

  useEffect(() => {
    if (!track) close()
  }, [track])

  if (!track) return null
  const playing = p.status === 'playing'
  const loading = p.status === 'loading'
  const duration = p.duration || track.duration || 0
  const level = p.muted ? 0 : p.volume
  const volumeIcon = level === 0 ? 'volume_off' : level < 0.5 ? 'volume_down' : 'volume_up'
  const style = { '--tint': tint ?? '#3a2a2b' } as CSSProperties

  // «⋯»: las acciones de la canción y, al final, lo propio de Dezzy.
  const more = (e: ReactMouseEvent) =>
    menu.open(
      e,
      trackMenu(track, [
        { label: showLyrics ? 'Ocultar letra' : 'Mostrar letra', icon: 'mic', onClick: () => setShowLyrics(!showLyrics) },
        ...playerToolsMenu({ fullscreen: false }),
      ]),
    )

  return (
    <div className="np np-b" role="dialog" aria-label="Reproduciendo" style={style}>
      <div className="dz">
        {disableBlur || mode === 'video' || !track.thumbnail ? (
          <div className="dz-flat" />
        ) : (
          <img className="dz-blur" src={hiRes(track.thumbnail, 226)} alt="" referrerPolicy="no-referrer" />
        )}
        <div className="dz-vig" />

        <div className="dztop">
          <span className="dztop-side" />
          <span className="svpill" role="group" aria-label="Canción o video">
            <button className={mode === 'song' ? 'on' : undefined} aria-pressed={mode === 'song'} onClick={() => setMode('song')}>
              <Icon name="music_note" size={18} />
              Canción
            </button>
            <button className={mode === 'video' ? 'on' : undefined} aria-pressed={mode === 'video'} title="Videoclip (V)" onClick={() => setMode('video')}>
              <Icon name="smart_display" size={18} />
              Video
            </button>
          </span>
          <span className="dztop-side end">
            <button className="dzib" aria-label="Más opciones" title="Más opciones" onClick={more}>
              <Icon name="more_horiz" />
            </button>
          </span>
        </div>

        <div className={`dzmain${showLyrics ? '' : ' solo'}${mode === 'video' ? ' video' : ''}`}>
          <div className="dzleft">
            {mode === 'video' ? (
              <VideoPane track={track} />
            ) : (
              <div className="artcard">
                {track.thumbnail ? (
                  <img src={safeArtUrl(track.thumbnail, 1080) ?? hiRes(track.thumbnail, 1080)} alt="" referrerPolicy="no-referrer" />
                ) : (
                  <Icon name="music_note" size={96} />
                )}
              </div>
            )}
          </div>
          {showLyrics && (
            <Lyrics
              track={track}
              onLines={setLines}
              onShare={(selectedLines, translatedLines) =>
                useUi.getState().openShare('lyrics', lines, selectedLines, translatedLines)
              }
            />
          )}
        </div>

        <div className="dzbottom">
          <div className="dzti">
            <div className="t">
              <b title={track.title}>{track.title}</b>
              <button className="dzartist" onClick={() => (close(), openArtistByName(track.artists))} title="Ir al artista">
                {track.artists}
              </button>
            </div>
            <button
              className={`dzlike${liked ? ' on' : ''}`}
              aria-label={liked ? 'Quitar me gusta' : 'Me gusta'}
              aria-pressed={liked}
              onClick={() => useLikes.getState().toggle(track)}
            >
              <Icon name="favorite" filled={liked} />
            </button>
          </div>
          <div className="dzseek">
            <span>{formatTime(p.position)}</span>
            <Seek position={p.position} duration={duration} onSeek={p.seek} disabled={!duration} />
            <span>{formatTime(duration)}</span>
          </div>
          <div className="dzctl">
            <span className="dzq">
              {p.stream && (
                <button
                  type="button"
                  className="q q-btn"
                  title="Matrix de Códec y Ecualizador DSP"
                  onClick={() => useUi.getState().setCodecMatrix(true)}
                >
                  {p.stream.codec} • {p.stream.kbps} kbps
                </button>
              )}
            </span>
            <div className="dztrans">
              <button className={`sm${p.original ? ' on' : ''}`} aria-label="Aleatorio" aria-pressed={Boolean(p.original)} onClick={p.toggleShuffle}>
                <Icon name="shuffle" />
              </button>
              <button className="bg1" aria-label="Anterior" onClick={p.prev}>
                <Icon name="skip_previous" filled size={36} />
              </button>
              <button className="pp" aria-label={playing || loading ? 'Pausar' : 'Reproducir'} onClick={p.toggle}>
                {loading ? <span className="spinner" aria-hidden="true" /> : <Icon name={playing ? 'pause' : 'play_arrow'} filled size={38} />}
              </button>
              <button className="bg1" aria-label="Siguiente" disabled={p.index >= p.queue.length - 1 && p.repeat !== 'all'} onClick={p.next}>
                <Icon name="skip_next" filled size={36} />
              </button>
              <button
                className={`sm${p.repeat !== 'off' ? ' on' : ''}`}
                aria-label={p.repeat === 'one' ? 'Repetir una' : p.repeat === 'all' ? 'Repetir todo' : 'Repetir'}
                onClick={p.cycleRepeat}
              >
                <Icon name={p.repeat === 'one' ? 'repeat_one' : 'repeat'} />
              </button>
            </div>
            <div className="dzend">
              <DevicesButton />
              <button aria-label={p.muted ? 'Activar sonido' : 'Silenciar'} title="Volumen" onClick={p.toggleMute}>
                <Icon name={volumeIcon} size={22} />
              </button>
              <Range className="volume" value={level} max={1} label="Volumen" valueText={`${Math.round(level * 100)} %`} onChange={p.setVolume} />
              <button aria-label="Salir de pantalla completa" title="Salir (Esc)" onClick={close}>
                <Icon name="close_fullscreen" size={22} />
              </button>
            </div>
          </div>
        </div>
      </div>
      {menu.node}
    </div>
  )
}

/** Color dominante de la carátula. */
function useTint(thumbnail: string | null | undefined): string | null {
  const [tint, setTint] = useState<string | null>(null)
  useEffect(() => {
    if (!thumbnail) {
      setTint(null)
      return
    }
    let alive = true
    void dominantColor(thumbnail).then((c) => alive && setTint(c))
    return () => {
      alive = false
    }
  }, [thumbnail])
  return tint
}

/** Visualizador, Matrix de Códec/DSP y «Compartir», accesibles desde Reproduciendo o la barra inferior. */
export function PlayerOverlays() {
  const track = usePlayer(currentTrack)
  const share = useUi((s) => s.share)
  const visualizer = useUi((s) => s.visualizer)
  const tint = useTint(share || visualizer ? track?.thumbnail : undefined) ?? '#3a2a2b'
  return (
    <>
      <CodecMatrixModal />
      {track && share && (
        <ShareSheet
          track={track}
          tint={tint}
          lines={share.lines}
          selectedLines={share.selectedLines}
          translatedLines={share.translatedLines}
          initial={share.kind}
          onClose={() => useUi.getState().closeShare()}
        />
      )}
      {track && visualizer && (
        <Visualizer track={track} tint={tint} onClose={() => useUi.getState().setVisualizer(false)} />
      )}
    </>
  )
}

/** Lo que se ve de la barra de progreso: los mismos estilos que la app de Android. */
function SeekArt({ style, pct, moving }: { style: Settings['slider']; pct: number; moving: boolean }) {
  return (
    <>
      {style === 'aurora' && <AuroraTrack pct={pct} moving={moving} />}
      <div className="seek-rest" />
      <div className="seek-fill">
        {(style === 'wavy' || style === 'circular') && (
          <svg viewBox="0 0 2000 16" preserveAspectRatio="xMinYMid slice" aria-hidden="true">
            <path d={style === 'wavy' ? WAVE : WAVE_SOFT} />
          </svg>
        )}
      </div>
      <div className="seek-thumb" />
    </>
  )
}

/** Muestra fija de un estilo (Apariencia y vista previa del tema). */
export function SeekPreview({ style, big }: { style: Settings['slider']; big?: boolean }) {
  return (
    <span className={`seek2 seek-preview moving${big ? ' big' : ''}`} data-style={style} style={{ '--pct': '45%' } as CSSProperties} aria-hidden="true">
      <SeekArt style={style} pct={45} moving />
    </span>
  )
}

/** Barra de progreso con el estilo elegido en Apariencia. */
export function Seek({
  position,
  duration,
  onSeek,
  disabled,
  live,
}: {
  position: number
  duration: number
  onSeek(s: number): void
  disabled?: boolean
  /** Busca mientras se arrastra (la barra de abajo). */
  live?: boolean
}) {
  const style = useSettings((s) => s.slider)
  const playing = usePlayer((s) => s.status === 'playing')
  const [scrub, setScrub] = useState<number | null>(null)
  const value = scrub ?? position
  const pct = duration > 0 ? Math.min(100, (value / duration) * 100) : 0
  const commit = () => {
    if (scrub !== null) onSeek(scrub)
    setScrub(null)
  }
  return (
    <div className={`seek2${playing ? ' moving' : ''}`} data-style={style} style={{ '--pct': `${pct}%` } as CSSProperties}>
      <SeekArt style={style} pct={pct} moving={playing} />
      <input
        type="range"
        min={0}
        max={duration || 1}
        step="any"
        value={Math.min(value, duration || 1)}
        disabled={disabled}
        aria-label="Posición"
        aria-valuetext={`${formatTime(value)} de ${formatTime(duration)}`}
        onChange={(e) => (live ? onSeek(Number(e.target.value)) : setScrub(Number(e.target.value)))}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
      />
    </div>
  )
}

const WAVE = (() => {
  let d = 'M0 8'
  for (let x = 0; x < 2000; x += 20) d += ` Q${x + 5} 2 ${x + 10} 8 T${x + 20} 8`
  return d
})()

/** «#rrggbb», «rgb(…)» o «color(srgb …)» → HSL (h en grados, s y l de 0 a 1). */
function cssToHsl(c: string): [number, number, number] {
  const n = (c.match(/[\d.]+/g) ?? ['255', '255', '255']).slice(0, 3).map(Number)
  const [r, g, b] = c.startsWith('color(') ? n : n.map((v) => v / 255)
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h * 60, s, l]
}

/**
 * Aurora, igual que en Android: tres cintas translúcidas cuyo matiz gira alrededor del acento
 * (−38°, 0°, +34°), con ondas y velocidades sembradas por canción, y un orbe con halo en la cabeza.
 */
function AuroraTrack({ pct, moving }: { pct: number; moving: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const pctRef = useRef(pct)
  pctRef.current = pct
  const key = usePlayer((s) => currentTrack(s)?.videoId ?? '')
  useEffect(() => {
    const c = ref.current
    const ctx = c?.getContext('2d')
    if (!c || !ctx) return
    let seed = 7
    for (const ch of key) seed = (seed * 31 + ch.charCodeAt(0)) | 0
    const rnd = () => {
      seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff
      return seed / 0x7fffffff
    }
    const ribbons = [-38, 0, 34].map((shift) => ({
      shift,
      amp: 0.55 + rnd() * 0.45,
      wl: 0.55 + rnd() * 0.75,
      speed: (rnd() < 0.5 ? 1 : -1) * (1 + rnd()),
      phase: rnd() * Math.PI * 2,
    }))
    const TAU = Math.PI * 2
    const t0 = performance.now()
    let raf = 0
    const frame = (now: number) => {
      const dpr = window.devicePixelRatio || 1
      const w = c.clientWidth
      const h = c.clientHeight
      if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
        c.width = Math.round(w * dpr)
        c.height = Math.round(h * dpr)
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, w, h)
      const css = getComputedStyle(c)
      const [hh, ss, ll] = cssToHsl(css.color)
      const time = moving ? ((now - t0) / 7000) % 1 : 0.18
      const pad = 6
      const cy = h / 2
      const span = w - pad * 2
      const head = pad + (span * Math.min(100, Math.max(0, pctRef.current))) / 100
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      // Línea base de «cielo nocturno».
      ctx.strokeStyle = css.getPropertyValue('--bg').trim() || 'rgb(255 255 255 / 0.12)'
      ctx.globalAlpha = 0.5
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(pad, cy)
      ctx.lineTo(w - pad, cy)
      ctx.stroke()
      ctx.globalAlpha = 1
      const travelled = head - pad
      if (travelled > 1) {
        const samples = Math.min(96, Math.max(2, Math.floor(travelled / 6)))
        for (const r of ribbons) {
          const color = (a: number) => `hsl(${hh + r.shift} ${Math.round(ss * 100)}% ${Math.round(ll * 100)}% / ${a})`
          ctx.beginPath()
          for (let i = 0; i <= samples; i++) {
            const f = i / samples
            const x = pad + travelled * f
            const taper = Math.pow(Math.sin(f * Math.PI), 0.7)
            const y = cy + taper * 5 * r.amp * Math.sin((TAU * f) / r.wl + r.phase + TAU * r.speed * time)
            if (i === 0) ctx.moveTo(x, y)
            else ctx.lineTo(x, y)
          }
          // Brillo suave debajo de la cinta nítida.
          ctx.save()
          ctx.filter = 'blur(6px)'
          ctx.strokeStyle = color(0.2)
          ctx.lineWidth = 2.6 * 2.4
          ctx.stroke()
          ctx.restore()
          ctx.strokeStyle = color(0.55)
          ctx.lineWidth = 2.6
          ctx.stroke()
        }
      }
      // Cabeza: orbe frío con halo.
      const halo = ctx.createRadialGradient(head, cy, 0, head, cy, 11)
      halo.addColorStop(0, `hsl(${hh} ${Math.round(ss * 100)}% ${Math.round(ll * 100)}% / 0.55)`)
      halo.addColorStop(1, `hsl(${hh} ${Math.round(ss * 100)}% ${Math.round(ll * 100)}% / 0)`)
      ctx.fillStyle = halo
      ctx.beginPath()
      ctx.arc(head, cy, 11, 0, TAU)
      ctx.fill()
      ctx.fillStyle = `hsl(${hh} ${Math.round(ss * 60)}% 94%)`
      ctx.beginPath()
      ctx.arc(head, cy, 3.6, 0, TAU)
      ctx.fill()
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [key, moving])
  return <canvas ref={ref} className="aurora" aria-hidden="true" />
}

const WAVE_SOFT = (() => {
  let d = 'M0 8'
  for (let x = 0; x < 2000; x += 24) d += ` Q${x + 6} 5 ${x + 12} 8 T${x + 24} 8`
  return d
})()

type LyricsState = { status: 'loading' } | { status: 'done'; result: LyricsResult }

/** Índice de la última línea que ya empezó. */
function activeLine(lines: LyricLine[], t: number): number {
  let lo = 0
  let hi = lines.length - 1
  let ans = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (lines[mid].time <= t) {
      ans = mid
      lo = mid + 1
    } else hi = mid - 1
  }
  return ans
}

export function Lyrics({
  track,
  onLines,
  onShare,
}: {
  track: Track
  onLines(lines: LyricLine[] | null): void
  onShare(selectedLines?: string[], translatedLines?: string[] | null): void
}) {
  const lang = useSettings((s) => s.translateLang)
  const setSetting = useSettings((s) => s.set)
  const [langOpen, setLangOpen] = useState(false)
  const [studioOpen, setStudioOpen] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [selectMode, setSelectMode] = useState(false)
  const [selectedIdx, setSelectedIdx] = useState<number[]>([])
  const [translated, setTranslated] = useState<{ key: string; lines: string[] } | 'loading' | 'error' | null>(null)
  const langRef = useRef<HTMLSpanElement>(null)
  const align = useSettings((s) => s.lyricsAlign)
  const anim = useSettings((s) => s.lyricsAnim)
  const lyricsBlur = useSettings((s) => s.lyricsBlur)
  const lyricsRomanize = useSettings((s) => s.lyricsRomanize)
  const position = usePlayer((s) => s.position)
  const seek = usePlayer((s) => s.seek)
  const [state, setState] = useState<LyricsState>({ status: 'loading' })
  const [scale, setScale] = useState(readLyricsScale)
  const key = track.videoId ?? `${track.title}|${track.artists}`
  const [offsetMs, setOffsetMs] = useState(() => getLyricsOffsetMs(key))
  const box = useRef<HTMLDivElement>(null)
  const userScroll = useRef(0)

  const loadTrackLyrics = (force = false) => {
    const custom = !force ? getCustomLyrics(key) : null
    if (custom) {
      setState({ status: 'done', result: custom })
      return
    }
    setState({ status: 'loading' })
    window.dezzy.music
      .lyrics(track, force ? { force: true } : undefined)
      .catch(() => null)
      .then((result) => setState({ status: 'done', result: result ?? { ok: false, message: 'Letras no encontradas' } }))
  }

  useEffect(() => {
    setOffsetMs(getLyricsOffsetMs(key))
    setSelectMode(false)
    setSelectedIdx([])
    let alive = true
    const custom = getCustomLyrics(key)
    if (custom) {
      setState({ status: 'done', result: custom })
      return () => {
        alive = false
      }
    }
    setState({ status: 'loading' })
    window.dezzy.music
      .lyrics(track)
      .catch(() => null)
      .then((result) => alive && setState({ status: 'done', result: result ?? { ok: false, message: 'Letras no encontradas' } }))
    return () => {
      alive = false
    }
    // La letra depende de la canción, no de cada cambio del objeto.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  const result = state.status === 'done' && state.result.ok ? state.result : null
  const synced = result?.synced ?? null
  const plainLines = useMemo(() => (result && !synced ? (result.plain ?? '').split(/\r?\n/) : []), [result, synced])
  const offsetSec = offsetMs / 1000
  const active = synced ? activeLine(synced, position + 0.2 + offsetSec) : -1

  useEffect(() => onLines(synced), [synced, onLines])

  useEffect(() => {
    if (!langOpen) return
    const onDown = (e: MouseEvent) => !langRef.current?.contains(e.target as Node) && setLangOpen(false)
    window.addEventListener('mousedown', onDown)
    return () => window.removeEventListener('mousedown', onDown)
  }, [langOpen])

  // Traducción: una petición por canción e idioma; va debajo de cada línea.
  const sourceLines = useMemo(() => (synced ? synced.map((l) => l.text) : plainLines), [synced, plainLines])
  const trKey = `${key}|${lang}`
  useEffect(() => {
    if (!lang || !sourceLines.length) {
      setTranslated(null)
      return
    }
    let alive = true
    setTranslated('loading')
    void window.dezzy.music
      .translate(sourceLines, lang)
      .catch(() => null)
      .then((out) => alive && setTranslated(out ? { key: trKey, lines: out } : 'error'))
    return () => {
      alive = false
    }
  }, [trKey, sourceLines, lang])
  const tr = translated && typeof translated === 'object' && translated.key === trKey ? translated.lines : null
  const langName = LYRIC_LANGS.find(([c]) => c === lang)?.[1]
  const extraLine = (i: number, text: string): ReactNode => {
    const rom = lyricsRomanize && text ? romanizeLine(text) : null
    const trText = tr?.[i] && tr[i].toLowerCase() !== text.toLowerCase() ? tr[i] : null
    if (!rom && !trText) return null
    return (
      <>
        {rom && <small className="ly-rom">{rom}</small>}
        {trText && <small className="ly-tr">{trText}</small>}
      </>
    )
  }

  // La línea activa se centra, salvo si el usuario acaba de hacer scroll (3 s).
  useEffect(() => {
    if (active < 0 || selectMode || Date.now() - userScroll.current < 3000) return
    const el = box.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)
    const c = box.current
    if (!el || !c) return
    c.scrollTo({ top: el.offsetTop - c.clientHeight * 0.4, behavior: anim === 'none' ? 'auto' : 'smooth' })
  }, [active, anim, selectMode])

  const updateScale = (next: number) => {
    const clamped = Math.min(1.6, Math.max(0.7, Math.round(next * 10) / 10))
    setScale(clamped)
    saveLyricsScale(clamped)
  }

  function onWheel(e: ReactWheelEvent) {
    if (e.ctrlKey) {
      updateScale(scale + (e.deltaY < 0 ? 0.1 : -0.1))
      return
    }
    userScroll.current = Date.now()
  }

  const toggleSelectLine = (idx: number, text: string) => {
    if (!text.trim()) return
    setSelectedIdx((prev) => {
      if (prev.includes(idx)) return prev.filter((i) => i !== idx)
      if (prev.length >= 6) {
        useUi.getState().showToast('Máximo 6 versos por tarjeta')
        return prev
      }
      return [...prev, idx].sort((a, b) => a - b)
    })
  }

  const shareLines = () => {
    if (selectMode && selectedIdx.length > 0) {
      const pickedOrig = selectedIdx.map((i) => sourceLines[i] ?? '').filter(Boolean)
      const pickedTrans = tr ? selectedIdx.map((i) => tr[i] ?? '') : null
      onShare(pickedOrig, pickedTrans)
      setSelectMode(false)
      setSelectedIdx([])
      return
    }
    const start = Math.max(0, active >= 0 ? active : 0)
    const fallbackOrig = sourceLines.slice(start, start + 4).filter(Boolean)
    const fallbackTrans = tr ? tr.slice(start, start + 4) : null
    onShare(fallbackOrig, fallbackTrans)
  }

  const copyAll = () => {
    const body = sourceLines.filter(Boolean).join('\n')
    if (!body) return
    void navigator.clipboard.writeText(body).then(() => useUi.getState().showToast('Letra copiada'))
  }

  return (
    <div
      className={`dzlyr${lyricsBlur ? '' : ' no-blur'}${selectMode ? ' selecting' : ''}`}
      style={{ '--ly-scale': scale, textAlign: align } as CSSProperties}
      data-anim={anim}
    >
      <div className="lh" style={{ justifyContent: align === 'center' ? 'center' : align === 'right' ? 'flex-end' : undefined }}>
        <span className={`chip${synced ? ' on' : ''}`}>
          <Icon name="graphic_eq" size={16} />
          {synced ? 'Sincronizada' : 'Sin sincronizar'}
        </span>
        <button
          type="button"
          className={`chip${studioOpen ? ' on' : ''}`}
          aria-expanded={studioOpen}
          onClick={() => setStudioOpen((v) => !v)}
        >
          <Icon name="tune" size={16} />
          Estudio
        </button>
        <span className="dzsplit-wrap" ref={langRef}>
          <button
            className={`chip${lang ? ' on' : ''}`}
            aria-haspopup="menu"
            aria-expanded={langOpen}
            disabled={!result}
            onClick={() => setLangOpen(!langOpen)}
          >
            <Icon name="translate" size={16} />
            {translated === 'loading' ? 'Traduciendo…' : translated === 'error' ? 'No se pudo traducir' : (langName ?? 'Traducir')}
          </button>
          {langOpen && (
            <div className="dzpop list lang" role="menu" aria-label="Traducir a">
              {LYRIC_LANGS.map(([code, name]) => (
                <button
                  key={code}
                  role="menuitemradio"
                  aria-checked={lang === code}
                  className={lang === code ? 'on' : undefined}
                  onClick={() => (setSetting('translateLang', code), setLangOpen(false))}
                >
                  {name}
                </button>
              ))}
              {lang && (
                <button role="menuitem" className="danger" onClick={() => (setSetting('translateLang', ''), setLangOpen(false))}>
                  Quitar traducción
                </button>
              )}
            </div>
          )}
        </span>
        <button
          type="button"
          className={`chip${selectMode ? ' on' : ''}`}
          disabled={!result || sourceLines.length === 0}
          onClick={() => {
            setSelectMode((v) => !v)
            setSelectedIdx([])
          }}
        >
          <Icon name="checklist" size={16} />
          {selectMode ? (selectedIdx.length ? `${selectedIdx.length} elegidos` : 'Cancelar') : 'Elegir versos'}
        </button>
        <button className="chip" disabled={!result || sourceLines.length === 0} onClick={shareLines}>
          <Icon name="ios_share" size={16} />
          {selectMode && selectedIdx.length > 0 ? `Compartir (${selectedIdx.length})` : 'Compartir letra'}
        </button>
      </div>

      {studioOpen && (
        <LyricsStudioPanel
          offsetMs={offsetMs}
          scale={scale}
          hasLyrics={Boolean(result && sourceLines.length > 0)}
          translateLang={lang}
          onOffsetChange={(nextMs) => setOffsetMs(setLyricsOffsetMs(key, nextMs))}
          onScaleChange={updateScale}
          onEdit={() => setEditOpen(true)}
          onRefetch={() => {
            clearCustomLyrics(key)
            void window.dezzy.music.clearLyricsCache(key)
            loadTrackLyrics(true)
            useUi.getState().showToast('Rebuscando letra…')
          }}
          onSearchManual={() => setSearchOpen(true)}
          onToggleTranslate={() => setLangOpen(true)}
          onCopy={copyAll}
          onClearCache={() => {
            clearCustomLyrics(key)
            setOffsetMs(0)
            void window.dezzy.music.clearLyricsCache(key)
            loadTrackLyrics(true)
            useUi.getState().showToast('Caché de letra limpiada')
          }}
        />
      )}

      <div className="lybox scroll" ref={box} onWheel={onWheel} onPointerDown={() => (userScroll.current = Date.now())}>
        {state.status === 'loading' && <p className="ly-msg">Buscando la letra…</p>}
        {state.status === 'done' && !result && <p className="ly-msg">No hay letra para esta canción.</p>}
        {synced &&
          synced.map((line, i) => {
            const cls = i === active ? 'now' : i < active ? 'past' : Math.abs(i - active) === 1 ? 'near' : ''
            const sel = selectedIdx.includes(i) ? ' sel' : ''
            const end = synced[i + 1]?.time ?? line.time + 6
            return i === active && line.text && !selectMode ? (
              <ActiveLine
                key={i}
                index={i}
                line={line}
                end={end}
                offsetSec={offsetSec}
                translation={extraLine(i, line.text)}
                onClick={() => seek(line.time)}
              />
            ) : (
              <p
                key={i}
                data-i={i}
                className={`ly ${cls}${sel}${line.text ? '' : ' gap'}`}
                onClick={() => (selectMode ? toggleSelectLine(i, line.text) : seek(line.time))}
              >
                {line.text || '♪'}
                {line.text ? extraLine(i, line.text) : null}
              </p>
            )
          })}
        {plainLines.map((text, i) => {
          const sel = selectedIdx.includes(i) ? ' sel' : ''
          return (
            <p
              key={i}
              className={`ly plain${sel}`}
              onClick={() => selectMode && toggleSelectLine(i, text)}
            >
              {text || ' '}
              {text ? extraLine(i, text) : null}
            </p>
          )
        })}
        {result && <small className="ly-src">Letra: {result.source}</small>}
      </div>

      {editOpen && (
        <EditLyricsDialog
          title={track.title}
          initialText={lyricsToRawText(result)}
          onClose={() => setEditOpen(false)}
          onSave={(rawText) => {
            const saved = setCustomLyrics(key, rawText)
            if (saved) {
              setState({ status: 'done', result: saved })
              useUi.getState().showToast('Letra guardada')
            } else {
              clearCustomLyrics(key)
              loadTrackLyrics(true)
            }
          }}
        />
      )}

      {searchOpen && (
        <SearchLyricsDialog
          track={track}
          onClose={() => setSearchOpen(false)}
          onPick={(picked) => {
            setCustomLyrics(key, lyricsToRawText(picked))
            setState({ status: 'done', result: picked })
            useUi.getState().showToast(`Letra aplicada (${picked.source})`)
          }}
        />
      )}
    </div>
  )
}

/**
 * Línea que suena, iluminada palabra a palabra. LRCLIB da tiempos por línea, así que el avance
 * de cada palabra se reparte por su longitud dentro de la duración de la línea.
 */
function ActiveLine({
  index,
  line,
  end,
  offsetSec = 0,
  translation,
  onClick,
}: {
  index: number
  line: LyricLine
  end: number
  offsetSec?: number
  translation?: ReactNode
  onClick(): void
}) {
  const ref = useRef<HTMLParagraphElement>(null)
  const words = useMemo(() => line.text.split(/\s+/), [line.text])
  const spans = useMemo(() => {
    const total = words.reduce((n, w) => n + w.length + 1, 0)
    let acc = 0
    return words.map((w) => {
      const start = acc / total
      acc += w.length + 1
      return [start, acc / total] as const
    })
  }, [words])

  useEffect(() => {
    // Las líneas largas con un instrumental detrás no deben tardar en llenarse.
    const dur = Math.max(0.6, Math.min(end - line.time, words.length * 0.6 + 1))
    let raf = 0
    const frame = () => {
      const p = Math.min(1, Math.max(0, (audioTime() + offsetSec - line.time) / dur))
      const els = ref.current?.querySelectorAll<HTMLElement>('.w')
      els?.forEach((el, i) => {
        const [a, b] = spans[i]
        el.style.setProperty('--fill', `${Math.min(100, Math.max(0, ((p - a) / (b - a)) * 100))}%`)
      })
      if (p < 1) raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [line.time, end, offsetSec, spans, words.length])

  return (
    <p ref={ref} data-i={index} className="ly now" onClick={onClick}>
      {words.map((w, i) => (
        <span key={i} className="w">
          {w}
          {i < words.length - 1 ? ' ' : ''}
        </span>
      ))}
      {translation}
    </p>
  )
}
