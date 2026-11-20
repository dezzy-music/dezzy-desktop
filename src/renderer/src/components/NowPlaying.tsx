import { useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type ReactNode, type WheelEvent as ReactWheelEvent } from 'react'
import { hiRes } from '../lib/art'
import type { LyricLine, LyricsResult, Track } from '@shared/music'
import { openArtistByName } from '../lib/open'
import { dominantColor } from '../lib/palette'
import { useLikes, useLiked } from '../store/likes'
import { audioTime, currentTrack, formatTime, usePlayer } from '../store/player'
import { useSettings, type Settings } from '../store/settings'
import { useUi } from '../store/ui'
import { Icon } from './Icon'
import { playerToolsMenu, trackMenu, useMenu } from './Menu'
import { ShareSheet } from './ShareSheet'
import { VideoPane } from './VideoPane'
import { Visualizer } from './Visualizer'
import { DevicesButton } from './DevicesPanel'
import { Range } from './Layout'

const SCALE_KEY = 'dezzy.lyrics.scale'

/** Idiomas de la traducción de la letra. */
const LANGS: [string, string][] = [
  ['es', 'Español'],
  ['en', 'Inglés'],
  ['pt', 'Portugués'],
  ['fr', 'Francés'],
  ['it', 'Italiano'],
  ['de', 'Alemán'],
  ['ja', 'Japonés'],
  ['ko', 'Coreano'],
]

function readScale(): number {
  try {
    const v = Number(localStorage.getItem(SCALE_KEY))
    return v >= 0.7 && v <= 1.6 ? v : 1
  } catch {
    return 1
  }
}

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
        {disableBlur || !track.thumbnail ? (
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
                  <img src={hiRes(track.thumbnail, 1080)} alt="" referrerPolicy="no-referrer" />
                ) : (
                  <Icon name="music_note" size={96} />
                )}
              </div>
            )}
          </div>
          {showLyrics && <Lyrics track={track} onLines={setLines} onShare={() => useUi.getState().openShare('lyrics', lines)} />}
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
                <span className="q">
                  {p.stream.codec} • {p.stream.kbps} kbps
                </span>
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

/** Visualizador y «Compartir», que se pueden abrir desde Reproduciendo o desde el menú «Más» de arriba. */
export function PlayerOverlays() {
  const track = usePlayer(currentTrack)
  const share = useUi((s) => s.share)
  const visualizer = useUi((s) => s.visualizer)
  const tint = useTint(share || visualizer ? track?.thumbnail : undefined) ?? '#3a2a2b'
  if (!track) return null
  return (
    <>
      {share && <ShareSheet track={track} tint={tint} lines={share.lines} initial={share.kind} onClose={() => useUi.getState().closeShare()} />}
      {visualizer && <Visualizer track={track} tint={tint} onClose={() => useUi.getState().setVisualizer(false)} />}
    </>
  )
}

/** Lo que se ve de la barra de progreso: los mismos estilos que la app de Android. */
function SeekArt({ style }: { style: Settings['slider'] }) {
  return (
    <>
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
      <SeekArt style={style} />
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
      <SeekArt style={style} />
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

export function Lyrics({ track, onLines, onShare }: { track: Track; onLines(lines: LyricLine[] | null): void; onShare(): void }) {
  const lang = useSettings((s) => s.translateLang)
  const setSetting = useSettings((s) => s.set)
  const [langOpen, setLangOpen] = useState(false)
  const [translated, setTranslated] = useState<{ key: string; lines: string[] } | 'loading' | 'error' | null>(null)
  const langRef = useRef<HTMLSpanElement>(null)
  const align = useSettings((s) => s.lyricsAlign)
  const anim = useSettings((s) => s.lyricsAnim)
  const position = usePlayer((s) => s.position)
  const seek = usePlayer((s) => s.seek)
  const [state, setState] = useState<LyricsState>({ status: 'loading' })
  const [scale, setScale] = useState(readScale)
  const box = useRef<HTMLDivElement>(null)
  const userScroll = useRef(0)
  const key = track.videoId ?? `${track.title}|${track.artists}`

  useEffect(() => {
    let alive = true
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
  const active = synced ? activeLine(synced, position + 0.2) : -1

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
  const langName = LANGS.find(([c]) => c === lang)?.[1]
  const trLine = (i: number, text: string): ReactNode =>
    tr?.[i] && tr[i].toLowerCase() !== text.toLowerCase() ? <small className="ly-tr">{tr[i]}</small> : null

  // La línea activa se centra, salvo si el usuario acaba de hacer scroll (3 s).
  useEffect(() => {
    if (active < 0 || Date.now() - userScroll.current < 3000) return
    const el = box.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)
    const c = box.current
    if (!el || !c) return
    c.scrollTo({ top: el.offsetTop - c.clientHeight * 0.4, behavior: anim === 'none' ? 'auto' : 'smooth' })
  }, [active, anim])

  function onWheel(e: ReactWheelEvent) {
    if (e.ctrlKey) {
      const next = Math.min(1.6, Math.max(0.7, scale + (e.deltaY < 0 ? 0.1 : -0.1)))
      setScale(next)
      try {
        localStorage.setItem(SCALE_KEY, String(next))
      } catch {
        // Sin almacenamiento: el tamaño vuelve al normal la próxima vez.
      }
      return
    }
    userScroll.current = Date.now()
  }

  return (
    <div className="dzlyr" style={{ '--ly-scale': scale, textAlign: align } as CSSProperties} data-anim={anim}>
      <div className="lh" style={{ justifyContent: align === 'center' ? 'center' : align === 'right' ? 'flex-end' : undefined }}>
        <span className={`chip${synced ? ' on' : ''}`}>
          <Icon name="graphic_eq" size={16} />
          {synced ? 'Sincronizada' : 'Sin sincronizar'}
        </span>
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
              {LANGS.map(([code, name]) => (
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
        <button className="chip" disabled={!synced} title={synced ? undefined : 'Hace falta letra sincronizada'} onClick={onShare}>
          <Icon name="ios_share" size={16} />
          Compartir letra
        </button>
        <small>Ctrl + rueda: tamaño</small>
      </div>
      <div className="lybox scroll" ref={box} onWheel={onWheel} onPointerDown={() => (userScroll.current = Date.now())}>
        {state.status === 'loading' && <p className="ly-msg">Buscando la letra…</p>}
        {state.status === 'done' && !result && <p className="ly-msg">No hay letra para esta canción.</p>}
        {synced &&
          synced.map((line, i) => {
            const cls = i === active ? 'now' : i < active ? 'past' : Math.abs(i - active) === 1 ? 'near' : ''
            const end = synced[i + 1]?.time ?? line.time + 6
            return i === active && line.text ? (
              <ActiveLine key={i} index={i} line={line} end={end} translation={trLine(i, line.text)} onClick={() => seek(line.time)} />
            ) : (
              <p key={i} data-i={i} className={`ly ${cls}${line.text ? '' : ' gap'}`} onClick={() => seek(line.time)}>
                {line.text || '♪'}
                {line.text ? trLine(i, line.text) : null}
              </p>
            )
          })}
        {plainLines.map((text, i) => (
          <p key={i} className="ly plain">
            {text || ' '}
            {text ? trLine(i, text) : null}
          </p>
        ))}
        {result && <small className="ly-src">Letra: {result.source}</small>}
      </div>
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
  translation,
  onClick,
}: {
  index: number
  line: LyricLine
  end: number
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
      const p = Math.min(1, Math.max(0, (audioTime() - line.time) / dur))
      const els = ref.current?.querySelectorAll<HTMLElement>('.w')
      els?.forEach((el, i) => {
        const [a, b] = spans[i]
        el.style.setProperty('--fill', `${Math.min(100, Math.max(0, ((p - a) / (b - a)) * 100))}%`)
      })
      if (p < 1) raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [line.time, end, spans, words.length])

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
