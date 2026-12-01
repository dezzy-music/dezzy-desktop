import { useEffect, useRef } from 'react'
import { useSettings } from '../store/settings'

const BAKED_W = 240
const BAKED_H = 150

function parseRgbCss(raw: string, fallback: [number, number, number]): [number, number, number] {
  const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(raw)
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])]
  const hslM = /hsla?\(\s*([\d.]+)[,\s]+([\d.]+)%[,\s]+([\d.]+)%/i.exec(raw)
  if (hslM) {
    const h = ((Number(hslM[1]) % 360) + 360) % 360
    const s = Math.min(1, Math.max(0, Number(hslM[2]) / 100))
    const l = Math.min(1, Math.max(0, Number(hslM[3]) / 100))
    const c = (1 - Math.abs(2 * l - 1)) * s
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
    const n = l - c / 2
    const [r1, g1, b1] =
      h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x]
    return [Math.round((r1 + n) * 255), Math.round((g1 + n) * 255), Math.round((b1 + n) * 255)]
  }
  const hex = /^#?([0-9a-f]{6})$/i.exec(raw.trim())?.[1]
  if (hex) {
    return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)]
  }
  return fallback
}

function rgbaStr([r, g, b]: [number, number, number], a: number): string {
  return `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${Math.max(0, Math.min(1, a)).toFixed(3)})`
}

/**
 * Hornea la malla ambiental luminosa una sola vez por paleta/tema en un canvas 240x150
 * (patrón Liquid Glass Pro v2 de Android): cero loops rAF continuos y cero re-invalidación
 * por frame de los `backdrop-filter` del compositor Chromium.
 */
function bakeAmbientMesh(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx) return

  const root = document.documentElement
  const isLight = root.dataset.theme === 'light'
  const pureBlack = root.dataset.pureblack === 'true'
  const cs = getComputedStyle(root)

  const primary = parseRgbCss(cs.getPropertyValue('--primary'), isLight ? [0, 122, 255] : [100, 210, 255])
  const tertiary = parseRgbCss(cs.getPropertyValue('--tertiary'), isLight ? [52, 199, 89] : [48, 209, 88])
  const baseHex = pureBlack ? '#030408' : isLight ? '#E9EFF8' : '#060911'
  const alphaScale = pureBlack ? 0.55 : isLight ? 0.85 : 1.0

  if (canvas.width !== BAKED_W || canvas.height !== BAKED_H) {
    canvas.width = BAKED_W
    canvas.height = BAKED_H
  }

  ctx.fillStyle = baseHex
  ctx.fillRect(0, 0, BAKED_W, BAKED_H)

  const maxDim = Math.max(BAKED_W, BAKED_H)
  const bloom = (cx: number, cy: number, r: number, stops: [number, string][]) => {
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r)
    for (const [offset, color] of stops) g.addColorStop(offset, color)
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(cx, cy, r, 0, Math.PI * 2)
    ctx.fill()
  }

  // Orbe superior izquierdo (primary + cyan Apple)
  bloom(BAKED_W * 0.18, BAKED_H * 0.14, maxDim * 0.52, [
    [0, rgbaStr(primary, (isLight ? 0.32 : 0.30) * alphaScale)],
    [0.52, rgbaStr([36, 168, 255], (isLight ? 0.18 : 0.15) * alphaScale)],
    [1, 'rgba(0,0,0,0)'],
  ])

  // Orbe derecho (cobalto / azul iOS)
  bloom(BAKED_W * 0.88, BAKED_H * 0.28, maxDim * 0.46, [
    [0, rgbaStr(isLight ? [90, 200, 250] : [79, 124, 255], (isLight ? 0.26 : 0.26) * alphaScale)],
    [1, 'rgba(0,0,0,0)'],
  ])

  // Orbe inferior (tertiary + esmeralda)
  bloom(BAKED_W * 0.66, BAKED_H * 0.82, maxDim * 0.54, [
    [0, rgbaStr(tertiary, (isLight ? 0.24 : 0.22) * alphaScale)],
    [0.55, rgbaStr([40, 214, 141], (isLight ? 0.14 : 0.12) * alphaScale)],
    [1, 'rgba(0,0,0,0)'],
  ])
}

/** Fondo ambiental Liquid Glass pre-horneado: renderiza en 1 pasada GPU sin re-invalidar backdrops. */
function LiquidGlassAmbientBackdrop() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const theme = useSettings((s) => s.theme)
  const pureBlack = useSettings((s) => s.pureBlack)
  const palette = useSettings((s) => s.palette)
  const dynamicColor = useSettings((s) => s.dynamicColor)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    let raf = 0
    const scheduleBake = () => {
      if (raf) return
      raf = window.requestAnimationFrame(() => {
        raf = 0
        bakeAmbientMesh(canvas)
      })
    }

    scheduleBake()
    const observer = new MutationObserver(scheduleBake)
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['style', 'data-theme', 'data-interface', 'data-pureblack'],
    })

    return () => {
      observer.disconnect()
      if (raf) window.cancelAnimationFrame(raf)
    }
  }, [theme, pureBlack, palette, dynamicColor])

  return (
    <div className="lg-backdrop" aria-hidden="true">
      <canvas ref={canvasRef} className="lg-backdrop-canvas" />
    </div>
  )
}

/** Fondo ambiental: Dezzy Style (foto/video), Liquid Glass (Apple) o matriz de puntos (Nothing OS). */
export function DezzyBackdrop() {
  const on = useSettings((s) => s.theme === 'dezzy')
  const iface = useSettings((s) => s.interfaceTheme ?? 'normal')
  const bg = useSettings((s) => s.dzBg)
  const kind = useSettings((s) => s.dzBgKind)
  const video = useRef<HTMLVideoElement>(null)

  // El video se para con la ventana minimizada u oculta: no gasta batería para nadie.
  useEffect(() => {
    const sync = (): void => {
      const v = video.current
      if (!v) return
      if (document.hidden) v.pause()
      else void v.play().catch(() => undefined)
    }
    document.addEventListener('visibilitychange', sync)
    return () => document.removeEventListener('visibilitychange', sync)
  }, [])

  if (on) {
    return (
      <div className="dz-backdrop" aria-hidden>
        {bg && kind === 'video' && <video ref={video} key={bg} src={bg} muted loop autoPlay playsInline />}
        {bg && kind === 'image' && (
          <img
            key={bg}
            src={bg}
            alt=""
            draggable={false}
            onError={(e) => (e.currentTarget.style.visibility = 'hidden')}
          />
        )}
        <div className="dz-backdrop-shade" />
      </div>
    )
  }

  if (iface === 'apple') return <LiquidGlassAmbientBackdrop />
  if (iface === 'nothing') return <div className="nothing-backdrop" aria-hidden />
  return null
}
