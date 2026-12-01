import { useEffect, useRef, useState } from 'react'
import { videoUrl, type Track } from '@shared/music'
import { audioTime, usePlayer } from '../store/player'
import { useSettings } from '../store/settings'
import { Icon } from './Icon'
import { videoIdCache as found } from '../lib/canvas'

type State = { status: 'searching' } | { status: 'none' } | { status: 'ready'; id: string } | { status: 'error' }


/**
 * Videoclip de la canción. Es una pista de vídeo sin sonido que sigue al audio: el sonido sigue
 * siendo el de la canción (calidad, fundido y Dezzy Connect no cambian).
 */
export function VideoPane({ track, onNoVideo }: { track: Track; onNoVideo?(): void }) {
  const quality = useSettings((s) => s.videoQuality)
  const playing = usePlayer((s) => s.status === 'playing')
  const [state, setState] = useState<State>({ status: 'searching' })
  const video = useRef<HTMLVideoElement>(null)
  const key = track.videoId ?? `${track.title}|${track.artists}`
  // Reintentos: «Buscar de nuevo» y un segundo intento automático si el stream falla al cargar.
  const [attempt, setAttempt] = useState(0)
  const retried = useRef(false)

  useEffect(() => {
    let alive = true
    retried.current = false
    const cached = found.get(key)
    if (cached !== undefined) {
      setState(cached ? { status: 'ready', id: cached } : { status: 'none' })
      return
    }
    setState({ status: 'searching' })
    void window.dezzy.music
      .findVideo(track)
      .catch(() => null)
      .then((id) => {
        // Sólo se recuerda lo encontrado: un fallo de red no deja la canción «sin videoclip» para siempre.
        if (id) found.set(key, id)
        if (alive) setState(id ? { status: 'ready', id } : { status: 'none' })
      })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt])

  const retry = () => {
    found.delete(key)
    setAttempt((n) => n + 1)
  }

  useEffect(() => {
    if (state.status === 'none') onNoVideo?.()
  }, [state.status, onNoVideo])

  // Sigue al audio. Antes saltaba en cuanto se separaba 1 s; cada salto tarda en cargar, así que al
  // terminar ya iba detrás otra vez y volvía a saltar: el vídeo vivía atascado o en negro.
  // Ahora: mientras carga no se toca; los desfases de hasta 3 s se corrigen acelerando o frenando
  // (sin pedir nada nuevo) y sólo los grandes saltan, con la ventaja que de verdad tarda en cargar.
  useEffect(() => {
    const v = video.current
    if (!v || state.status !== 'ready') return
    let lastSeek = 0
    let seekAt = 0
    let seekCost = 1.2 // segundos que tarda en verse tras un salto; se ajusta con cada salto real
    const buffered = (t: number): boolean => {
      for (let i = 0; i < v.buffered.length; i++) if (t >= v.buffered.start(i) && t < v.buffered.end(i) - 0.5) return true
      return false
    }
    const id = window.setInterval(() => {
      if (playing && v.paused) void v.play().catch(() => undefined)
      if (!playing && !v.paused) v.pause()
      if (v.seeking || v.readyState < 3) return
      const now = performance.now()
      if (seekAt) {
        seekCost = Math.min(5, Math.max(0.3, (seekCost + (now - seekAt) / 1000) / 2))
        seekAt = 0
      }
      const a = audioTime()
      const drift = a - v.currentTime
      if (!playing) {
        v.playbackRate = 1
        if (Math.abs(drift) > 0.3) v.currentTime = a
        return
      }
      if (Math.abs(drift) > 3 && now - lastSeek > 2500) {
        v.playbackRate = 1
        const near = buffered(a + 0.2)
        if (!near) seekAt = now
        lastSeek = now
        v.currentTime = a + (near ? 0.2 : seekCost + 0.3)
      } else if (Math.abs(drift) > 0.25) {
        // Ajusta suavemente sin re-relojear cada frame si el desfase es perceptible.
        v.playbackRate = Math.min(1.12, Math.max(0.88, 1 + drift * 0.25))
      } else if (v.playbackRate !== 1) {
        v.playbackRate = 1
      }
    }, 250)
    return () => window.clearInterval(id)
  }, [state, playing])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (el.tagName === 'INPUT' || e.ctrlKey || e.altKey || e.metaKey) return
      if (e.key.toLowerCase() === 'f' && video.current) {
        e.preventDefault()
        if (document.fullscreenElement) void document.exitFullscreen()
        else void video.current.parentElement?.requestFullscreen()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <div className="vidcard">
      {state.status === 'ready' ? (
        <video
          ref={video}
          key={`${state.id}@${quality}#${attempt}`}
          src={videoUrl(state.id, quality)}
          muted
          playsInline
          preload="auto"
          onLoadedMetadata={(e) => (e.currentTarget.currentTime = audioTime())}
          onError={() => {
            if (retried.current) setState({ status: 'error' })
            else {
              retried.current = true
              setAttempt((n) => n + 1)
            }
          }}
          onDoubleClick={(e) => (document.fullscreenElement ? void document.exitFullscreen() : void e.currentTarget.parentElement?.requestFullscreen())}
        />
      ) : (
        <div className="vidmsg" role="status">
          {state.status === 'searching' && <span className="spinner" aria-hidden="true" />}
          {state.status !== 'searching' && <Icon name="videocam_off" size={36} />}
          <span>
            {state.status === 'searching'
              ? 'Buscando el videoclip…'
              : state.status === 'none'
                ? 'Esta canción no tiene videoclip'
                : 'No se pudo cargar el vídeo'}
          </span>
          {state.status !== 'searching' && (
            <button className="btn tonal" onClick={retry}>
              <Icon name="refresh" />
              Buscar de nuevo
            </button>
          )}
        </div>
      )}
      {state.status === 'ready' && <small className="vidhint">F o doble clic: pantalla completa</small>}
    </div>
  )
}
