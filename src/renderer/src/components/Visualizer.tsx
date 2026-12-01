import { useEffect, useRef, useState } from 'react'
import type { Track } from '@shared/music'
import {
  createVisualizerStates,
  drawVisualizer,
  FakeSpectrum,
  LiveSpectrum,
  VISUALIZER_STYLES,
  visualizerPaletteOf,
  type VisualizerStyleId,
} from '../lib/visualizerEngine'
import { useConnect } from '../store/connect'
import { audioLoaded, getAnalyser, usePlayer } from '../store/player'
import { useSettings } from '../store/settings'
import { Icon } from './Icon'

/**
 * Visualizador ✨ de pantalla completa: mismos 4 estilos de Android (Esfera, Cordillera, Túnel y
 * Espejo) alimentados con la FFT real de Web Audio. F11 pantalla completa, ←/→ cambia de estilo, Esc sale.
 */
export function Visualizer({ track, tint, onClose }: { track: Track; tint: string; onClose(): void }) {
  const mode = useSettings((st) => st.vizMode)
  const setSetting = useSettings((st) => st.set)
  const [chrome, setChrome] = useState(true)
  const canvas = useRef<HTMLCanvasElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const playing = usePlayer((s) => s.status === 'playing')
  const remoteRole = useConnect((s) => s.role === 'remote')
  const playingRef = useRef(playing)
  playingRef.current = playing
  const remoteRef = useRef(remoteRole)
  remoteRef.current = remoteRole

  // Los controles se esconden tras 2,5 s sin mover el ratón.
  useEffect(() => {
    let id = window.setTimeout(() => setChrome(false), 2500)
    const onMove = () => {
      setChrome(true)
      window.clearTimeout(id)
      id = window.setTimeout(() => setChrome(false), 2500)
    }
    window.addEventListener('mousemove', onMove)
    return () => {
      window.clearTimeout(id)
      window.removeEventListener('mousemove', onMove)
    }
  }, [])

  useEffect(() => {
    const cycle = (delta: number) => {
      const cur = useSettings.getState().vizMode
      const idx = VISUALIZER_STYLES.findIndex((s) => s.id === cur)
      const next = VISUALIZER_STYLES[(Math.max(0, idx) + delta + VISUALIZER_STYLES.length) % VISUALIZER_STYLES.length]
      useSettings.getState().set('vizMode', next.id)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        if (document.fullscreenElement) void document.exitFullscreen()
        else onClose()
      } else if (e.key === 'F11') {
        e.preventDefault()
        e.stopPropagation()
        if (document.fullscreenElement) void document.exitFullscreen()
        else void root.current?.requestFullscreen()
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        cycle(1)
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        cycle(-1)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  useEffect(() => {
    const c = canvas.current
    const ctx = c?.getContext('2d')
    if (!c || !ctx) return

    const analyser = getAnalyser()
    const live = new LiveSpectrum()
    const fake = new FakeSpectrum()
    const states = createVisualizerStates()
    const pal = visualizerPaletteOf(tint)
    const start = performance.now()
    let raf = 0

    const frame = (now: number) => {
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      const w = Math.max(1, c.clientWidth)
      const h = Math.max(1, c.clientHeight)
      const pw = Math.round(w * dpr)
      const ph = Math.round(h * dpr)
      if (c.width !== pw || c.height !== ph) {
        c.width = pw
        c.height = ph
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

      const t = (now - start) / 1000
      const hasLocalAudio = Boolean(analyser && audioLoaded() && !remoteRef.current)
      let bands: Float32Array
      let loudness: number
      if (hasLocalAudio) {
        live.update(analyser, playingRef.current)
        bands = live.bands
        loudness = live.loudness
      } else if (playingRef.current) {
        // Modo mando remoto o sin grafo Web Audio: ritmo sintético mientras suena allí.
        fake.step(t)
        bands = fake.bands
        loudness = fake.loudness
      } else {
        live.update(null, false)
        bands = live.bands
        loudness = live.loudness
      }

      drawVisualizer(mode, ctx, w, h, t, bands, loudness, pal, states)
      raf = requestAnimationFrame(frame)
    }

    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [mode, tint, track])

  return (
    <div ref={root} className={`viz${chrome ? '' : ' calm'}`} role="dialog" aria-label="Visualizador">
      <canvas ref={canvas} aria-hidden="true" />
      <div className="viztop">
        <span className="vizstyles" role="radiogroup" aria-label="Estilo de visualizador">
          {VISUALIZER_STYLES.map((s) => (
            <button
              key={s.id}
              type="button"
              role="radio"
              aria-checked={mode === s.id}
              className={mode === s.id ? 'on' : undefined}
              onClick={() => setSetting('vizMode', s.id as VisualizerStyleId)}
            >
              {s.label}
            </button>
          ))}
        </span>
        <span className="vizhint">←/→ estilo · F11 pantalla completa · Esc salir</span>
        <button className="dzib" aria-label="Cerrar visualizador" onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>
      <div className="vizbot">
        <b>{track.title}</b>
        <span>{track.artists}</span>
        <button className="dzround" aria-label={playing ? 'Pausar' : 'Reproducir'} onClick={() => usePlayer.getState().toggle()}>
          <Icon name={playing ? 'pause' : 'play_arrow'} filled />
        </button>
      </div>
    </div>
  )
}
