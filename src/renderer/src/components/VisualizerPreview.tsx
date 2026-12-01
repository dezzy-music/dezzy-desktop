import { useEffect, useRef } from 'react'
import {
  createVisualizerStates,
  drawVisualizer,
  FakeSpectrum,
  VISUALIZER_STYLES,
  visualizerPaletteOf,
  type VisualizerStyleId,
} from '../lib/visualizerEngine'
import { Icon } from './Icon'

/**
 * Vista previa animada de un visualizador (mismo motor que la pantalla completa y Android).
 * Usa un espectro sintético con bombo a ~120 bpm, igual que `VisualizerPreview.kt`.
 */
export function VisualizerPreview({ style, tint }: { style: VisualizerStyleId; tint?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const c = ref.current
    const ctx = c?.getContext('2d')
    if (!c || !ctx) return

    const spectrum = new FakeSpectrum()
    const states = createVisualizerStates()
    const start = performance.now()
    let raf = 0

    // Precalienta algunas filas en Cordillera para que la preview no nazca vacía.
    if (style === 'cordillera') {
      for (let i = 20; i >= 1; i--) {
        const pt = -i * 0.07
        spectrum.step(pt)
        states.ridge.rows.push(spectrum.bands.slice())
      }
    }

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
      spectrum.step(t)
      const cssPrimary = tint || getComputedStyle(c).getPropertyValue('--primary').trim() || '#1BA9C9'
      const pal = visualizerPaletteOf(cssPrimary)
      drawVisualizer(style, ctx, w, h, t, spectrum.bands, spectrum.loudness, pal, states)
      raf = requestAnimationFrame(frame)
    }

    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [style, tint])

  return <canvas ref={ref} aria-hidden="true" />
}

/** Selector tipo carrusel/cuadrícula con vistas previas animadas, igual que en Android. */
export function VisualizerCarousel({
  selected,
  onSelect,
  tint,
}: {
  selected: VisualizerStyleId
  onSelect(style: VisualizerStyleId): void
  tint?: string
}) {
  return (
    <div className="viz-picks" role="radiogroup" aria-label="Estilo de visualizador">
      {VISUALIZER_STYLES.map((style) => {
        const on = style.id === selected
        return (
          <button
            key={style.id}
            type="button"
            role="radio"
            aria-checked={on}
            title={style.description}
            className={`viz-pick${on ? ' on' : ''}`}
            onClick={() => onSelect(style.id)}
          >
            <span className="viz-pick-frame">
              <VisualizerPreview style={style.id} tint={tint} />
            </span>
            <span className="viz-pick-label">
              {on && <Icon name="check_circle" filled size={16} />}
              {style.label}
            </span>
          </button>
        )
      })}
    </div>
  )
}
