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

  // Sigue al audio: play/pausa; si se separa mucho salta (con algo de ventaja para la carga) y si
  // se separa poco ajusta la velocidad. Nunca vuelve a saltar mientras el vídeo aún está buscando.
  useEffect(() => {
    const v = video.current
    if (!v || state.status !== 'ready') return
    const id = window.setInterval(() => {
      if (playing && v.paused) void v.play().catch(() => undefined)
      if (!playing && !v.paused) v.pause()
      if (v.seeking || v.readyState < 1) return
      const drift = audioTime() - v.currentTime
      if (Math.abs(drift) > 1) {
        v.playbackRate = 1
        v.currentTime = audioTime() + (playing ? 0.3 : 0)
      } else if (Math.abs(drift) > 0.08 && playing) v.playbackRate = drift > 0 ? 1.1 : 0.9
      else v.playbackRate = 1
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
