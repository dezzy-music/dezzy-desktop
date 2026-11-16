import { useEffect, useMemo, useRef, useState, type CSSProperties, type WheelEvent as ReactWheelEvent } from 'react'
import type { LyricLine, LyricsResult, Track } from '@shared/music'
import { openArtistByName } from '../lib/open'
import { dominantColor } from '../lib/palette'
import { audioTime, currentTrack, formatTime, usePlayer } from '../store/player'
import { useSettings } from '../store/settings'
import { useUi } from '../store/ui'
import { Icon } from './Icon'
import { trackMenu, useMenu } from './Menu'

const SCALE_KEY = 'dezzy.lyrics.scale'
const SOON = 'Pronto'

function readScale(): number {
  try {
    const v = Number(localStorage.getItem(SCALE_KEY))
    return v >= 0.7 && v <= 1.6 ? v : 1
  } catch {
    return 1
  }
}

/** Reproductor Dezzy a pantalla completa, versión horizontal de DezzyPlayer en Android. */
export function NowPlaying() {
  const p = usePlayer()
  const track = currentTrack(p)
  const close = () => useUi.getState().setNowPlaying(false)
  const disableBlur = useSettings((s) => s.disableBlur)
  const [showLyrics, setShowLyrics] = useState(true)
  const [tint, setTint] = useState<string | null>(null)
  const menu = useMenu()

  useEffect(() => {
    if (!track?.thumbnail) {
      setTint(null)
      return
    }
    let alive = true
    void dominantColor(track.thumbnail).then((c) => alive && setTint(c))
    return () => {
      alive = false
    }
  }, [track?.thumbnail])

  // Atajos de Reproduciendo: Espacio, ← →, L y Esc.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      const typing = el.tagName === 'INPUT' && (el as HTMLInputElement).type !== 'range'
      if (typing || e.ctrlKey || e.metaKey || e.altKey) return
      const s = usePlayer.getState()
      if (e.key === 'Escape') close()
      else if (e.key === ' ' && el.tagName !== 'BUTTON') {
        e.preventDefault()
        s.toggle()
      } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && el.tagName !== 'INPUT') {
        e.preventDefault()
        s.seek(audioTime() + (e.key === 'ArrowLeft' ? -10 : 10))
      } else if (e.key.toLowerCase() === 'l') setShowLyrics((v) => !v)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    if (!track) close()
  }, [track])

  if (!track) return null
  const playing = p.status === 'playing'
  const loading = p.status === 'loading'
  const duration = p.duration || track.duration || 0
  const style = { '--tint': tint ?? '#3a2a2b' } as CSSProperties

  return (
    <div className="np" role="dialog" aria-label="Reproduciendo" style={style}>
      <div className="dz">
        {disableBlur || !track.thumbnail ? (
          <div className="dz-flat" />
        ) : (
          <img className="dz-blur" src={track.thumbnail} alt="" referrerPolicy="no-referrer" />
        )}
        <div className="dz-vig" />

        <div className="dztop">
          <button className="dzib" aria-label="Cerrar Reproduciendo" title="Cerrar (Esc)" onClick={close}>
            <Icon name="keyboard_arrow_down" />
          </button>
          <div className="mid">
            <button className="dzib" aria-label="Compartir" title={SOON} disabled>
              <Icon name="share" />
            </button>
            <span className="svpill" role="group" aria-label="Canción o video">
              <button className="on" aria-pressed="true">
                <Icon name="music_note" size={18} />
                Canción
              </button>
              <button disabled title={SOON}>
                <Icon name="smart_display" size={18} />
                Video
              </button>
            </span>
            <button className="dzib" aria-label="Visualizador" title={SOON} disabled>
              <Icon name="auto_awesome" />
            </button>
          </div>
          <button className="dzib" aria-label="Mini reproductor" title={SOON} disabled>
            <Icon name="open_in_new" />
          </button>
        </div>

        <div className={`dzmain${showLyrics ? '' : ' solo'}`}>
          <div className="dzleft">
            <div className={`artcard${playing ? ' breathing' : ''}`}>
              {track.thumbnail ? (
                <img src={track.thumbnail} alt="" referrerPolicy="no-referrer" />
              ) : (
                <Icon name="music_note" size={96} />
              )}
            </div>
            <div className="dzti">
              <div className="t">
                <b title={track.title}>{track.title}</b>
                <button className="dzartist" onClick={() => openArtistByName(track.artists)} title="Ir al artista">
                  {track.artists}
                </button>
              </div>
              <button className="dzround" aria-label="Más opciones" onClick={(e) => menu.open(e, trackMenu(track))}>
                <Icon name="more_horiz" />
              </button>
              <button className="dzround" aria-label="Me gusta" title={SOON} disabled>
                <Icon name="favorite" />
              </button>
            </div>
            <Seek position={p.position} duration={duration} onSeek={p.seek} disabled={!duration} />
            <div className="dztimes">
              <span>{formatTime(p.position)}</span>
              {p.stream && (
                <span className="q">
                  {p.stream.codec} • {p.stream.kbps} kbps
                </span>
              )}
              <span>{formatTime(duration)}</span>
            </div>
            <div className="dztrans">
              <button
                className={`sm${p.original ? ' on' : ''}`}
                aria-label="Aleatorio"
                aria-pressed={Boolean(p.original)}
                onClick={p.toggleShuffle}
              >
                <Icon name="shuffle" />
              </button>
              <button className="bg1" aria-label="Anterior" onClick={p.prev}>
                <Icon name="fast_rewind" filled size={44} />
              </button>
              <button className="pp" aria-label={playing || loading ? 'Pausar' : 'Reproducir'} onClick={p.toggle}>
                {loading ? <span className="spinner big" aria-hidden="true" /> : <Icon name={playing ? 'pause' : 'play_arrow'} filled size={64} />}
              </button>
              <button
                className="bg1"
                aria-label="Siguiente"
                disabled={p.index >= p.queue.length - 1 && p.repeat !== 'all'}
                onClick={p.next}
              >
                <Icon name="fast_forward" filled size={44} />
              </button>
              <button
                className={`sm${p.repeat !== 'off' ? ' on' : ''}`}
                aria-label={p.repeat === 'one' ? 'Repetir una' : p.repeat === 'all' ? 'Repetir todo' : 'Repetir'}
                onClick={p.cycleRepeat}
              >
                <Icon name={p.repeat === 'one' ? 'repeat_one' : 'repeat'} />
              </button>
            </div>
            <div className="dzrow">
              <button
                className="dzround flat"
                aria-label="Cola"
                title="Cola"
                onClick={() => {
                  close()
                  useUi.getState().toggleQueue(true)
                }}
              >
                <Icon name="list" />
              </button>
              <SplitPill />
              <button
                className={`dzround${showLyrics ? ' act' : ''}`}
                aria-label={showLyrics ? 'Ocultar letra' : 'Mostrar letra'}
                aria-pressed={showLyrics}
                title="Letras (L)"
                onClick={() => setShowLyrics(!showLyrics)}
              >
                <Icon name="lyrics" filled={showLyrics} />
              </button>
            </div>
          </div>
          {showLyrics && <Lyrics track={track} />}
        </div>
      </div>
      {menu.node}
    </div>
  )
}

/** Barra de progreso con el estilo elegido en Apariencia (Estándar, Ondulado, Grueso o Puntos). */
export function Seek({ position, duration, onSeek, disabled }: { position: number; duration: number; onSeek(s: number): void; disabled?: boolean }) {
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
      <div className="seek-rest" />
      <div className="seek-fill">
        {style === 'wavy' && (
          <svg viewBox="0 0 2000 16" preserveAspectRatio="xMinYMid slice" aria-hidden="true">
            <path d={WAVE} />
          </svg>
        )}
      </div>
      <div className="seek-thumb" />
      <input
        type="range"
        min={0}
        max={duration || 1}
        step="any"
        value={Math.min(value, duration || 1)}
        disabled={disabled}
        aria-label="Posición"
        aria-valuetext={`${formatTime(value)} de ${formatTime(duration)}`}
        onChange={(e) => setScrub(Number(e.target.value))}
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

/** Volumen | Temporizador, la píldora partida del móvil. */
function SplitPill() {
  const volume = usePlayer((s) => s.volume)
  const muted = usePlayer((s) => s.muted)
  const sleep = usePlayer((s) => s.sleep)
  const setVolume = usePlayer((s) => s.setVolume)
  const setSleep = usePlayer((s) => s.setSleep)
  const [open, setOpen] = useState<'volume' | 'sleep' | null>(null)
  const [, tick] = useState(0)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!sleep?.at) return
    const id = window.setInterval(() => tick((n) => n + 1), 15_000)
    return () => window.clearInterval(id)
  }, [sleep?.at])

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(null)
    window.addEventListener('mousedown', onDown)
    return () => window.removeEventListener('mousedown', onDown)
  }, [open])

  const level = muted ? 0 : volume
  const left = sleep?.at ? Math.max(1, Math.round((sleep.at - Date.now()) / 60_000)) : null
  const icon = level === 0 ? 'volume_off' : level < 0.5 ? 'volume_down' : 'volume_up'

  return (
    <div className="dzsplit-wrap" ref={ref}>
      <span className="dzsplit">
        <button
          aria-label={`Volumen, ${Math.round(level * 100)} %`}
          title="Volumen (también con la rueda)"
          onClick={() => setOpen(open === 'volume' ? null : 'volume')}
          onWheel={(e) => setVolume(volume + (e.deltaY < 0 ? 0.05 : -0.05))}
        >
          <Icon name={icon} size={20} />
        </button>
        <i />
        <button
          className={sleep ? 'act' : undefined}
          aria-label={sleep ? `Temporizador activo${left ? `, ${left} min` : ', al acabar la canción'}` : 'Temporizador'}
          title="Temporizador"
          onClick={() => setOpen(open === 'sleep' ? null : 'sleep')}
        >
          <Icon name="bedtime" size={20} filled={Boolean(sleep)} />
          {sleep && <small>{left ? `${left}′` : 'fin'}</small>}
        </button>
      </span>
      {open === 'volume' && (
        <div className="dzpop" role="dialog" aria-label="Volumen">
          <b>{Math.round(level * 100)} %</b>
          <input
            type="range"
            className="range"
            min={0}
            max={1}
            step={0.01}
            value={level}
            aria-label="Volumen"
            style={{ '--pct': `${level * 100}%` } as CSSProperties}
            onChange={(e) => setVolume(Number(e.target.value))}
            autoFocus
          />
        </div>
      )}
      {open === 'sleep' && (
        <div className="dzpop list" role="menu" aria-label="Temporizador">
          {[15, 30, 45, 60].map((m) => (
            <button key={m} role="menuitem" onClick={() => (setSleep(m), setOpen(null))}>
              {m} min
            </button>
          ))}
          <button role="menuitem" onClick={() => (setSleep('end'), setOpen(null))}>
            Al acabar la canción
          </button>
          {sleep && (
            <button role="menuitem" className="danger" onClick={() => (setSleep(null), setOpen(null))}>
              Desactivar
            </button>
          )}
        </div>
      )}
    </div>
  )
}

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

function Lyrics({ track }: { track: Track }) {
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
        <button className="chip" disabled title={SOON}>
          <Icon name="translate" size={16} />
          Traducir
        </button>
        <button className="chip" disabled title={SOON}>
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
              <ActiveLine key={i} index={i} line={line} end={end} onClick={() => seek(line.time)} />
            ) : (
              <p key={i} data-i={i} className={`ly ${cls}${line.text ? '' : ' gap'}`} onClick={() => seek(line.time)}>
                {line.text || '♪'}
              </p>
            )
          })}
        {plainLines.map((text, i) => (
          <p key={i} className="ly plain">
            {text || ' '}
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
function ActiveLine({ index, line, end, onClick }: { index: number; line: LyricLine; end: number; onClick(): void }) {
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
    </p>
  )
}
