import { useEffect, useRef, useState } from 'react'
import type { LyricLine, Track } from '@shared/music'
import { Icon } from './Icon'

export type ShareKind = 'song' | 'lyrics' | 'canvas'

const KINDS: [ShareKind, string][] = [
  ['song', 'Canción'],
  ['lyrics', 'Letra'],
  ['canvas', 'Canvas'],
]

const W = 1080
const H = 1350

function loadImage(src: string | null): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null)
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.referrerPolicy = 'no-referrer'
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    // Las miniaturas pequeñas se piden grandes para que la tarjeta salga nítida.
    img.src = src.replace(/=w\d+-h\d+/, '=w1080-h1080').replace(/\/(default|mqdefault|hqdefault)\.jpg/, '/maxresdefault.jpg')
  })
}

/** Corta un texto en líneas que caben en `max` píxeles. */
function wrap(ctx: CanvasRenderingContext2D, text: string, max: number): string[] {
  const out: string[] = []
  let line = ''
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word
    if (ctx.measureText(next).width > max && line) {
      out.push(line)
      line = word
    } else line = next
  }
  if (line) out.push(line)
  return out
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
}

function brand(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = 'rgb(255 255 255 / 0.8)'
  ctx.font = '700 34px "Roboto Flex", Roboto, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillText('Dezzy', 80, H - 80)
}

async function draw(canvas: HTMLCanvasElement, kind: ShareKind, track: Track, tint: string, lines: string[]) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  canvas.width = W
  canvas.height = H
  const img = await loadImage(track.thumbnail)
  ctx.fillStyle = tint
  ctx.fillRect(0, 0, W, H)

  if (kind === 'song') {
    if (img) {
      ctx.save()
      ctx.filter = 'blur(70px) saturate(1.4)'
      ctx.drawImage(img, -200, -200, W + 400, H + 400)
      ctx.restore()
    }
    ctx.fillStyle = 'rgb(0 0 0 / 0.35)'
    ctx.fillRect(0, 0, W, H)
    const size = 760
    const x = (W - size) / 2
    ctx.save()
    ctx.shadowColor = 'rgb(0 0 0 / 0.5)'
    ctx.shadowBlur = 60
    ctx.shadowOffsetY = 24
    roundRect(ctx, x, 150, size, size, 36)
    ctx.fillStyle = tint
    ctx.fill()
    ctx.restore()
    if (img) {
      ctx.save()
      roundRect(ctx, x, 150, size, size, 36)
      ctx.clip()
      ctx.drawImage(img, x, 150, size, size)
      ctx.restore()
    }
    ctx.fillStyle = '#fff'
    ctx.textAlign = 'left'
    ctx.font = '800 64px "Roboto Flex", Roboto, sans-serif'
    const title = wrap(ctx, track.title, size).slice(0, 2)
    title.forEach((t, i) => ctx.fillText(t, x, 1000 + i * 72))
    ctx.fillStyle = 'rgb(255 255 255 / 0.75)'
    ctx.font = '500 40px Roboto, sans-serif'
    ctx.fillText(wrap(ctx, track.artists, size)[0] ?? '', x, 1000 + title.length * 72 + 10)
  } else if (kind === 'lyrics') {
    const g = ctx.createLinearGradient(0, 0, W, H)
    g.addColorStop(0, tint)
    g.addColorStop(1, '#120c0d')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, W, H)
    if (img) {
      ctx.save()
      roundRect(ctx, 80, 80, 120, 120, 18)
      ctx.clip()
      ctx.drawImage(img, 80, 80, 120, 120)
      ctx.restore()
    }
    ctx.textAlign = 'left'
    ctx.fillStyle = '#fff'
    ctx.font = '700 38px "Roboto Flex", Roboto, sans-serif'
    ctx.fillText(wrap(ctx, track.title, 760)[0] ?? '', 230, 132)
    ctx.fillStyle = 'rgb(255 255 255 / 0.7)'
    ctx.font = '500 30px Roboto, sans-serif'
    ctx.fillText(wrap(ctx, track.artists, 760)[0] ?? '', 230, 178)
    ctx.fillStyle = '#fff'
    ctx.font = '800 66px "Roboto Flex", Roboto, sans-serif'
    const body = (lines.length ? lines : ['♪']).flatMap((l) => wrap(ctx, l, W - 160)).slice(0, 11)
    const top = Math.max(300, (H - body.length * 84) / 2)
    body.forEach((t, i) => ctx.fillText(t, 80, top + i * 84))
  } else {
    // Canvas: tipografía cinética congelada, el título repetido en capas.
    const g = ctx.createRadialGradient(W * 0.3, H * 0.3, 50, W / 2, H / 2, H)
    g.addColorStop(0, tint)
    g.addColorStop(1, '#0b0708')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, W, H)
    const word = (track.title.split(/[\s(]/)[0] || track.title).toUpperCase()
    ctx.textAlign = 'center'
    for (let i = 0; i < 9; i++) {
      ctx.save()
      ctx.translate(W / 2, 140 + i * 150)
      ctx.rotate(((i % 2 ? 1 : -1) * Math.PI) / 60)
      ctx.font = `900 ${150 + (i % 3) * 30}px "Roboto Flex", Roboto, sans-serif`
      ctx.fillStyle = i === 4 ? '#fff' : `rgb(255 255 255 / ${0.05 + (4 - Math.abs(4 - i)) * 0.04})`
      ctx.fillText(word, 0, 0)
      ctx.restore()
    }
    ctx.textAlign = 'left'
    ctx.fillStyle = 'rgb(255 255 255 / 0.85)'
    ctx.font = '500 40px Roboto, sans-serif'
    ctx.fillText(wrap(ctx, track.artists, W - 160)[0] ?? '', 80, H - 150)
  }
  brand(ctx)
}

function toBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
}

/** Compartir: tarjetas de imagen (canción, letra o canvas) para copiar o guardar como PNG. */
export function ShareSheet({
  track,
  tint,
  lines,
  initial = 'song',
  onClose,
}: {
  track: Track
  tint: string
  lines: LyricLine[] | null
  initial?: ShareKind
  onClose(): void
}) {
  const [kind, setKind] = useState<ShareKind>(initial)
  const [msg, setMsg] = useState<string | null>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  // Para la tarjeta de letra: la línea que suena y las siguientes.
  const [lyricText] = useState(() => {
    if (!lines?.length) return []
    const t = document.querySelector('.ly.now')?.getAttribute('data-i')
    const start = Math.max(0, Number(t ?? 0))
    return lines.slice(start, start + 4).map((l) => l.text).filter(Boolean)
  })

  useEffect(() => {
    if (canvas.current) void draw(canvas.current, kind, track, tint, lyricText)
  }, [kind, track, tint, lyricText])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  async function copy() {
    const blob = canvas.current && (await toBlob(canvas.current))
    if (!blob) return setMsg('No se pudo crear la imagen')
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
      setMsg('Imagen copiada')
    } catch {
      setMsg('No se pudo copiar; prueba a guardarla')
    }
  }

  async function save() {
    const blob = canvas.current && (await toBlob(canvas.current))
    if (!blob) return setMsg('No se pudo crear la imagen')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `${track.title} - ${kind === 'song' ? 'Dezzy' : kind === 'lyrics' ? 'letra' : 'canvas'}.png`.replace(/[\\/:*?"<>|]/g, '')
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
    setMsg('Guardando…')
  }

  return (
    <div className="sharebg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sharesheet share-a" role="dialog" aria-label="Compartir">
        <canvas ref={canvas} className="sharecard" aria-label={`Vista previa de la tarjeta: ${kind}`} />
        <div className="share-side">
        <header>
          <b>Compartir</b>
          <button className="dzib" aria-label="Cerrar" onClick={onClose}>
            <Icon name="close" />
          </button>
        </header>
        <span className="share-tabs" role="tablist" aria-label="Tipo de tarjeta">
          {KINDS.map(([k, label]) => (
            <button
              key={k}
              role="tab"
              aria-selected={kind === k}
              className={kind === k ? 'on' : undefined}
              disabled={k === 'lyrics' && !lyricText.length}
              title={k === 'lyrics' && !lyricText.length ? 'Esta canción no tiene letra sincronizada' : undefined}
              onClick={() => (setKind(k), setMsg(null))}
            >
              {label}
            </button>
          ))}
        </span>
        <p className="share-hint">La tarjeta toma el color de la portada. Pégala en un chat o guárdala.</p>
        <div className="shareact">
          <button onClick={copy}>
            <Icon name="content_copy" size={20} /> Copiar imagen
          </button>
          <button onClick={save}>
            <Icon name="download" size={20} /> Guardar PNG
          </button>
        </div>
        <small className="sharemsg" role="status">
          {msg ?? ' '}
        </small>
        </div>
      </div>
    </div>
  )
}
