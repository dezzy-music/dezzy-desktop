import { useEffect, useRef, useState } from 'react'
import type { Track } from '@shared/music'
import { getAnalyser, usePlayer } from '../store/player'
import { Icon } from './Icon'

type Mode = 'sphere' | 'galaxy' | 'tunnel'
const MODES: [Mode, string][] = [
  ['sphere', 'Esfera'],
  ['galaxy', 'Galaxia'],
  ['tunnel', 'Túnel'],
]
const MODE_KEY = 'dezzy.visualizer.mode'

function readMode(): Mode {
  try {
    const v = localStorage.getItem(MODE_KEY)
    return v === 'galaxy' || v === 'tunnel' ? v : 'sphere'
  } catch {
    return 'sphere'
  }
}

type RGB = [number, number, number]

function hexToRgb(hex: string): RGB {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return [230, 80, 110]
  const n = parseInt(m[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/** Gira el tono del color (grados) y lo aclara un poco para que brille sobre negro. */
function shiftHue([r, g, b]: RGB, deg: number, lift: number): RGB {
  const max = Math.max(r, g, b) / 255
  const min = Math.min(r, g, b) / 255
  let h = 0
  const l = (max + min) / 2
  const d = max - min
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1))
  if (d) {
    const rr = r / 255
    const gg = g / 255
    const bb = b / 255
    if (max === rr) h = ((gg - bb) / d) % 6
    else if (max === gg) h = (bb - rr) / d + 2
    else h = (rr - gg) / d + 4
    h *= 60
  }
  h = (h + deg + 360) % 360
  const L = Math.min(0.8, Math.max(0.55, l + lift))
  const S = Math.max(0.65, s)
  const c = (1 - Math.abs(2 * L - 1)) * S
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m0 = L - c / 2
  const [a, b2, c2] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x]
  return [Math.round((a + m0) * 255), Math.round((b2 + m0) * 255), Math.round((c2 + m0) * 255)]
}

const mix = (a: RGB, b: RGB, t: number): string => a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(',')

interface SpherePt {
  x: number
  y: number
  z: number
  ph: number
  spike: boolean
}
interface GalaxyPt {
  rr: number
  a: number
  h: number
  s: number
}
interface TunnelPt {
  a: number
  z: number
  r: number
}

/** Visualizador ✨: esfera, galaxia o túnel de partículas al ritmo de la canción. F11 pantalla completa, Esc sale. */
export function Visualizer({ track, tint, onClose }: { track: Track; tint: string; onClose(): void }) {
  const [mode, setMode] = useState<Mode>(readMode)
  const [chrome, setChrome] = useState(true)
  const canvas = useRef<HTMLCanvasElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const playing = usePlayer((s) => s.status === 'playing')

  useEffect(() => {
    try {
      localStorage.setItem(MODE_KEY, mode)
    } catch {
      // Sin almacenamiento: vuelve a Esfera.
    }
  }, [mode])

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
    const freq = new Uint8Array(analyser?.frequencyBinCount ?? 512)
    const base = hexToRgb(tint)
    // Colores sacados de la portada: el suyo, uno vecino y uno claro para el núcleo.
    const PAL: [RGB, RGB, RGB] = [shiftHue(base, 0, 0.15), shiftHue(base, 40, 0.2), shiftHue(base, -25, 0.35)]

    const sphere: SpherePt[] = []
    const galaxy: GalaxyPt[] = []
    const tunnel: TunnelPt[] = []
    if (mode === 'sphere') {
      const N = 1800
      for (let i = 0; i < N; i++) {
        const y = 1 - (i / (N - 1)) * 2
        const r = Math.sqrt(1 - y * y)
        const th = i * 2.39996
        sphere.push({ x: Math.cos(th) * r, y, z: Math.sin(th) * r, ph: Math.random() * 6.28, spike: i % 9 === 0 })
      }
    } else if (mode === 'galaxy') {
      for (let i = 0; i < 2600; i++) {
        const rr = Math.pow(Math.random(), 0.7)
        const arm = i % 3
        galaxy.push({ rr, a: arm * 2.094 + rr * 5.2 + (Math.random() - 0.5) * 0.5, h: (Math.random() - 0.5) * 0.08 * (1 - rr), s: Math.random() })
      }
    } else {
      for (let i = 0; i < 1600; i++) tunnel.push({ a: Math.random() * 6.28, z: Math.random(), r: 0.8 + Math.random() * 0.6 })
    }

    // Portada en el centro del túnel.
    const cover = new Image()
    cover.referrerPolicy = 'no-referrer'
    if (track.thumbnail) cover.src = track.thumbnail

    const rings: number[] = []
    let W = 0
    let H = 0
    let raf = 0
    let last = performance.now()
    let smoothBass = 0
    let avgBass = 0
    let smoothHi = 0
    let lastBeat = 0

    const frame = (now: number) => {
      const d = Math.min(2, window.devicePixelRatio || 1)
      const w = Math.max(1, Math.round(c.clientWidth * d))
      const h = Math.max(1, Math.round(c.clientHeight * d))
      if (w !== W || h !== H) {
        W = c.width = w
        H = c.height = h
      }
      const t = now / 1000
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now

      // Graves (bins 1-11) y agudos del analizador; sin analizador, un pulso suave a 118 bpm.
      let bass: number
      let hi: number
      if (analyser) {
        analyser.getByteFrequencyData(freq)
        let b = 0
        for (let i = 1; i < 12; i++) b += freq[i]
        b /= 11 * 255
        let x = 0
        for (let i = 80; i < 160; i++) x += freq[i]
        x /= 80 * 255
        smoothBass += (b - smoothBass) * 0.3
        smoothHi += (x - smoothHi) * 0.25
        avgBass += (b - avgBass) * 0.02
        bass = Math.min(1, smoothBass * 1.25)
        hi = Math.min(1, smoothHi * 2.2)
        // Golpe: los graves saltan por encima de su media.
        if (b > 0.35 && b > avgBass * 1.25 && now - lastBeat > 260) {
          lastBeat = now
          rings.push(0)
        }
      } else {
        const beatPos = (t * 118) / 60
        bass = Math.exp(-(beatPos % 1) * 6)
        hi = 0.5 + 0.5 * Math.sin(t * 11)
        if (now - lastBeat > 508) {
          lastBeat = now
          rings.push(0)
        }
      }

      const k = W / 1200
      ctx.globalCompositeOperation = 'source-over'
      ctx.fillStyle = mode === 'sphere' ? 'rgba(9,6,8,.55)' : 'rgba(9,6,8,.28)'
      ctx.fillRect(0, 0, W, H)
      const cx = W / 2
      const cy = H * 0.47
      const S = Math.min(W, H)
      // Halo del color de la portada, respirando con los graves.
      const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, S * (0.6 + bass * 0.2))
      glow.addColorStop(0, `rgba(${base.join(',')},${0.05 + bass * 0.06})`)
      glow.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = glow
      ctx.fillRect(0, 0, W, H)
      ctx.globalCompositeOperation = 'lighter'

      if (mode === 'sphere') {
        const ry = t * 0.35
        const rx = 0.35 + Math.sin(t * 0.2) * 0.15
        const cyy = Math.cos(ry)
        const syy = Math.sin(ry)
        const cxx = Math.cos(rx)
        const sxx = Math.sin(rx)
        for (const p of sphere) {
          let m = 1 + 0.22 * bass + 0.04 * hi * Math.sin(p.ph * 5 + t * 6)
          if (p.spike) m += 0.55 * bass
          const x = p.x * m
          const y = p.y * m
          const z = p.z * m
          const x1 = x * cyy + z * syy
          const z1 = -x * syy + z * cyy
          const y1 = y * cxx - z1 * sxx
          const z2 = y * sxx + z1 * cxx
          const sc = ((S * 0.34) / (z2 + 2.6)) * 2.6
          const depth = (z2 + 1.5) / 3
          ctx.fillStyle = `rgba(${mix(PAL[0], PAL[1], (p.y + 1) / 2)},${0.25 + 0.6 * (1 - depth)})`
          const s = (p.spike ? 2.6 : 1.6) * (1.4 - depth) * k
          ctx.fillRect(cx + x1 * sc, cy + y1 * sc, s, s)
        }
      } else if (mode === 'galaxy') {
        const ct = Math.cos(1.05)
        const st = Math.sin(1.05)
        for (const p of galaxy) {
          const a = p.a + t * 0.35 * (1.2 - p.rr * 0.6)
          const r = p.rr * (1 + 0.18 * bass * (1 - p.rr * 0.5))
          const x = Math.cos(a) * r
          const z = Math.sin(a) * r
          const y = p.h
          const y1 = y * ct - z * st
          const z1 = y * st + z * ct
          const sc = ((S * 0.62) / (z1 + 2.4)) * 2.4
          ctx.fillStyle = `rgba(${mix(PAL[2], PAL[p.s > 0.5 ? 0 : 1], Math.min(1, p.rr * 1.6))},${p.rr < 0.18 ? 0.5 + 0.5 * bass : 0.55})`
          const s = (1.2 + (p.rr < 0.15 ? 1.6 * bass : 0) + (p.s > 0.92 ? hi : 0)) * k
          ctx.fillRect(cx + x * sc, cy + y1 * sc, s, s)
        }
      } else {
        const speed = 0.18 + bass * 1.1
        for (const p of tunnel) {
          p.z -= speed * dt
          if (p.z < 0.03) {
            p.z = 1
            p.a = Math.random() * 6.28
          }
          const R = p.r * (1 + 0.06 * Math.sin(p.a * 6 + t * 2))
          const sc = (S * 0.09) / p.z
          ctx.fillStyle = `rgba(${mix(PAL[1], PAL[0], p.z)},${Math.min(1, (1 - p.z) * 1.2)})`
          const s = (1 - p.z) * 3.2 * k + 0.6
          ctx.fillRect(cx + Math.cos(p.a + t * 0.2) * R * sc, cy + Math.sin(p.a + t * 0.2) * R * sc, s, s)
        }
        for (let i = rings.length - 1; i >= 0; i--) {
          rings[i] += dt * 0.9
          const r = rings[i]
          if (r > 1) {
            rings.splice(i, 1)
            continue
          }
          ctx.strokeStyle = `rgba(${PAL[2].join(',')},${(1 - r) * 0.5})`
          ctx.lineWidth = 2 * k
          ctx.beginPath()
          ctx.arc(cx, cy, S * (0.12 + r * 0.5), 0, 6.28)
          ctx.stroke()
        }
        ctx.globalCompositeOperation = 'source-over'
        const cs = S * (0.17 + 0.02 * bass)
        ctx.save()
        ctx.shadowColor = `rgba(${PAL[0].join(',')},.6)`
        ctx.shadowBlur = 40 * bass * k + 10
        ctx.beginPath()
        ctx.roundRect(cx - cs, cy - cs, cs * 2, cs * 2, cs * 0.12)
        if (cover.complete && cover.naturalWidth) {
          ctx.fillStyle = '#000'
          ctx.fill()
          ctx.shadowColor = 'transparent'
          ctx.clip()
          ctx.drawImage(cover, cx - cs, cy - cs, cs * 2, cs * 2)
        } else {
          const g = ctx.createLinearGradient(cx - cs, cy - cs, cx + cs, cy + cs)
          g.addColorStop(0, `rgb(${PAL[2].join(',')})`)
          g.addColorStop(1, `rgb(${PAL[0].join(',')})`)
          ctx.fillStyle = g
          ctx.fill()
        }
        ctx.restore()
      }
      if (mode !== 'tunnel') rings.length = 0
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [mode, tint, track])

  return (
    <div ref={root} className={`viz${chrome ? '' : ' calm'}`} role="dialog" aria-label="Visualizador">
      <canvas ref={canvas} aria-hidden="true" />
      <div className="viztop">
        <span className="svpill" role="tablist" aria-label="Modo del visualizador">
          {MODES.map(([m, label]) => (
            <button key={m} role="tab" aria-selected={mode === m} className={mode === m ? 'on' : undefined} onClick={() => setMode(m)}>
              {label}
            </button>
          ))}
        </span>
        <span className="vizhint">F11 pantalla completa · Esc salir</span>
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
