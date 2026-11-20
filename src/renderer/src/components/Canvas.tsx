import { useEffect, useRef, useState } from 'react'
import { videoUrl, type Track } from '@shared/music'
import { findVideoId, videoKey } from '../lib/canvas'
import { usePlayer } from '../store/player'
import { useSettings } from '../store/settings'

/** Segundos del trozo que se repite. */
const LOOP = 8

/**
 * Canvas: un trozo corto del videoclip, sin sonido, que se repite mientras suena la canción.
 * Empieza hacia el 35 % (suele ser el estribillo). Sin videoclip o con Canvas apagado no pinta nada.
 */
export function CanvasVideo({
  track,
  quality,
  className,
  onReady,
  always = false,
  setting = 'canvas',
}: {
  track: Track
  quality: number
  className?: string
  onReady?(ready: boolean): void
  /** Se mueve aunque no suene nada (cabecera del artista). */
  always?: boolean
  /** Ajuste que lo enciende. */
  setting?: 'canvas' | 'artistCanvas'
}) {
  const enabled = useSettings((s) => s[setting])
  const playerPlaying = usePlayer((s) => s.status === 'playing')
  const playing = always || playerPlaying
  const [id, setId] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  const video = useRef<HTMLVideoElement>(null)
  const start = useRef(0)
  const key = videoKey(track)

  useEffect(() => {
    setId(null)
    setReady(false)
    if (!enabled) return
    let alive = true
    void findVideoId(track).then((v) => alive && setId(v))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled])

  useEffect(() => {
    onReady?.(ready)
  }, [ready, onReady])

  useEffect(() => {
    const v = video.current
    if (!v || !ready) return
    if (playing && !document.hidden) void v.play().catch(() => undefined)
    else v.pause()
  }, [playing, ready])

  if (!enabled || !id) return null
  return (
    <video
      ref={video}
      key={`${id}@${quality}`}
      className={`canvas-video${ready ? ' on' : ''}${className ? ` ${className}` : ''}`}
      src={videoUrl(id, quality)}
      muted
      playsInline
      preload="auto"
      aria-hidden
      onLoadedMetadata={(e) => {
        const d = e.currentTarget.duration
        start.current = Number.isFinite(d) && d > LOOP * 3 ? Math.floor(d * 0.35) : 0
        e.currentTarget.currentTime = start.current
      }}
      onCanPlay={() => setReady(true)}
      onTimeUpdate={(e) => {
        const v = e.currentTarget
        if (v.currentTime > start.current + LOOP || v.ended) v.currentTime = start.current
      }}
      onEnded={(e) => {
        e.currentTarget.currentTime = start.current
        if (playing) void e.currentTarget.play().catch(() => undefined)
      }}
      onError={() => setReady(false)}
    />
  )
}
