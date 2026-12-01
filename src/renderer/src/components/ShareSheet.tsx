import { useEffect, useMemo, useRef, useState } from 'react'
import type { LyricLine, Track } from '@shared/music'
import { safeArtUrl } from '../lib/art'
import { Icon } from './Icon'

export type ShareKind = 'song' | 'lyrics' | 'canvas'
export type ShareLayout = 'spotify' | 'apple' | 'glass' | 'minimal' | 'cover' | 'polaroid' | 'dezzy' | 'song' | 'canvas'
export type ShareTextMode = 'original' | 'translated' | 'both'
export type ShareBgMode = 'art' | 'dark' | 'light' | 'gradient'

const LAYOUTS: { id: ShareLayout; label: string }[] = [
  { id: 'spotify', label: 'Spotify' },
  { id: 'apple', label: 'Apple Stories' },
  { id: 'glass', label: 'Glass Card' },
  { id: 'minimal', label: 'Minimal' },
  { id: 'cover', label: 'Cover Focus' },
  { id: 'polaroid', label: 'Polaroid' },
  { id: 'dezzy', label: 'Dezzy Style' },
  { id: 'song', label: 'Canción' },
  { id: 'canvas', label: 'Canvas' },
]

const FONTS: { id: string; label: string; family: string }[] = [
  { id: 'poppins', label: 'Poppins', family: 'Poppins, Roboto, sans-serif' },
  { id: 'roboto-flex', label: 'Roboto Flex', family: '"Roboto Flex", Roboto, sans-serif' },
  { id: 'roboto', label: 'Roboto', family: 'Roboto, sans-serif' },
  { id: 'system', label: 'Sistema', family: 'system-ui, sans-serif' },
]

const SWATCHES = ['#8F3E37', '#1DB954', '#1E3264', '#503750', '#22201C', '#EED294', '#DBB240', '#B67A18', '#000000']

const W = 1080
const H = 1350

function loadImage(src: string | null | undefined): Promise<HTMLImageElement | null> {
  const safe = safeArtUrl(src, 1080)
  if (!safe) return Promise.resolve(null)
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.referrerPolicy = 'no-referrer'
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = safe
  })
}

function isLightHex(hex: string): boolean {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())?.[1]
  if (!m) return false
  const n = parseInt(m, 16)
  const r = ((n >> 16) & 255) / 255
  const g = ((n >> 8) & 255) / 255
  const b = (n & 255) / 255
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.55
}

function wrap(ctx: CanvasRenderingContext2D, text: string, max: number): string[] {
  const out: string[] = []
  for (const para of text.split('\n')) {
    if (!para.trim()) {
      out.push('')
      continue
    }
    let line = ''
    for (const word of para.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word
      if (ctx.measureText(next).width > max && line) {
        out.push(line)
        line = word
      } else line = next
    }
    if (line) out.push(line)
  }
  return out
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
}

function drawCoverFit(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number) {
  const ir = img.width / img.height
  const tr = w / h
  let sx = 0
  let sy = 0
  let sw = img.width
  let sh = img.height
  if (ir > tr) {
    sw = img.height * tr
    sx = (img.width - sw) / 2
  } else {
    sh = img.width / tr
    sy = (img.height - sh) / 2
  }
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h)
}

function drawBlurredBackdrop(ctx: CanvasRenderingContext2D, img: HTMLImageElement | null, tint: string, blurPx = 70) {
  ctx.fillStyle = tint
  ctx.fillRect(0, 0, W, H)
  if (img) {
    ctx.save()
    ctx.filter = `blur(${blurPx}px) saturate(1.45)`
    drawCoverFit(ctx, img, -140, -140, W + 280, H + 280)
    ctx.restore()
  }
}

function drawBrandMark(ctx: CanvasRenderingContext2D, x: number, y: number, fg: string, bg: string) {
  ctx.save()
  ctx.fillStyle = fg
  ctx.beginPath()
  ctx.arc(x + 20, y - 12, 20, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = bg
  ctx.font = '900 22px Poppins, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText('D', x + 20, y - 4)
  ctx.fillStyle = fg
  ctx.textAlign = 'left'
  ctx.font = '800 30px Poppins, sans-serif'
  ctx.fillText('Dezzy', x + 52, y - 2)
  ctx.restore()
}

function fitTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxHeight: number,
  startSize: number,
  weight: number,
  family: string,
): { size: number; lines: string[]; lineHeight: number } {
  let size = startSize
  while (size >= 26) {
    ctx.font = `${weight} ${size}px ${family}`
    const lines = wrap(ctx, text, maxWidth)
    const lh = size * 1.28
    if (lines.length * lh <= maxHeight) return { size, lines, lineHeight: lh }
    size -= 4
  }
  ctx.font = `${weight} 26px ${family}`
  return { size: 26, lines: wrap(ctx, text, maxWidth).slice(0, Math.floor(maxHeight / 34)), lineHeight: 34 }
}

interface DrawOpts {
  layout: ShareLayout
  track: Track
  tint: string
  lyricText: string
  fontFamily: string
  sizeMult: number
  align: 'left' | 'center' | 'right'
  showTitle: boolean
  showArtist: boolean
  showCover: boolean
  showBrand: boolean
  accentColor: string
  bgMode: ShareBgMode
  gradient: boolean
}

function drawHeaderRow(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | null,
  opts: DrawOpts,
  x: number,
  y: number,
  maxW: number,
  titleColor: string,
  subColor: string,
  coverSize = 112,
  coverRadius = 18,
) {
  const hasCover = opts.showCover && img
  const tx = hasCover ? x + coverSize + 28 : x
  const tw = hasCover ? maxW - coverSize - 28 : maxW
  if (hasCover && img) {
    ctx.save()
    roundRect(ctx, x, y, coverSize, coverSize, coverRadius)
    ctx.clip()
    drawCoverFit(ctx, img, x, y, coverSize, coverSize)
    ctx.restore()
  }
  ctx.textAlign = 'left'
  if (opts.showTitle) {
    ctx.fillStyle = titleColor
    ctx.font = `800 38px ${opts.fontFamily}`
    ctx.fillText(wrap(ctx, opts.track.title, tw)[0] ?? '', tx, y + coverSize * 0.44)
  }
  if (opts.showArtist) {
    ctx.fillStyle = subColor
    ctx.font = `600 29px ${opts.fontFamily}`
    ctx.fillText(wrap(ctx, opts.track.artists, tw)[0] ?? '', tx, y + coverSize * 0.80)
  }
}

function drawAlignedLyricBlock(
  ctx: CanvasRenderingContext2D,
  lines: string[],
  lineHeight: number,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  align: 'left' | 'center' | 'right',
  color: string,
) {
  ctx.fillStyle = color
  ctx.textAlign = align
  const x = align === 'center' ? boxX + boxW / 2 : align === 'right' ? boxX + boxW : boxX
  const totalH = lines.length * lineHeight
  let y = boxY + Math.max(0, (boxH - totalH) / 2) + lineHeight * 0.72
  for (const line of lines) {
    ctx.fillText(line, x, y)
    y += lineHeight
  }
}

async function draw(canvas: HTMLCanvasElement, opts: DrawOpts) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  canvas.width = W
  canvas.height = H
  const img = await loadImage(opts.track.thumbnail)
  const bodyText = opts.lyricText.trim() || '♪'

  if (opts.layout === 'song') {
    drawBlurredBackdrop(ctx, img, opts.tint, 70)
    ctx.fillStyle = 'rgb(0 0 0 / 0.36)'
    ctx.fillRect(0, 0, W, H)
    const size = 760
    const x = (W - size) / 2
    if (opts.showCover) {
      ctx.save()
      ctx.shadowColor = 'rgb(0 0 0 / 0.5)'
      ctx.shadowBlur = 60
      ctx.shadowOffsetY = 24
      roundRect(ctx, x, 140, size, size, 36)
      ctx.fillStyle = opts.tint
      ctx.fill()
      ctx.restore()
      if (img) {
        ctx.save()
        roundRect(ctx, x, 140, size, size, 36)
        ctx.clip()
        drawCoverFit(ctx, img, x, 140, size, size)
        ctx.restore()
      }
    }
    ctx.textAlign = 'left'
    if (opts.showTitle) {
      ctx.fillStyle = '#fff'
      ctx.font = `800 62px ${opts.fontFamily}`
      const t = wrap(ctx, opts.track.title, size).slice(0, 2)
      t.forEach((line, i) => ctx.fillText(line, x, 995 + i * 70))
      if (opts.showArtist) {
        ctx.fillStyle = 'rgb(255 255 255 / 0.78)'
        ctx.font = `500 38px ${opts.fontFamily}`
        ctx.fillText(wrap(ctx, opts.track.artists, size)[0] ?? '', x, 995 + t.length * 70 + 12)
      }
    } else if (opts.showArtist) {
      ctx.fillStyle = 'rgb(255 255 255 / 0.78)'
      ctx.font = `600 42px ${opts.fontFamily}`
      ctx.fillText(wrap(ctx, opts.track.artists, size)[0] ?? '', x, 1020)
    }
    if (opts.showBrand) drawBrandMark(ctx, x, H - 72, '#ffffff', opts.tint)
    return
  }

  if (opts.layout === 'canvas') {
    const g = ctx.createRadialGradient(W * 0.3, H * 0.3, 50, W / 2, H / 2, H)
    g.addColorStop(0, opts.tint)
    g.addColorStop(1, '#0b0708')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, W, H)
    const word = (opts.track.title.split(/[\s(]/)[0] || opts.track.title).toUpperCase()
    ctx.textAlign = 'center'
    for (let i = 0; i < 9; i++) {
      ctx.save()
      ctx.translate(W / 2, 140 + i * 150)
      ctx.rotate(((i % 2 ? 1 : -1) * Math.PI) / 60)
      ctx.font = `900 ${150 + (i % 3) * 30}px ${opts.fontFamily}`
      ctx.fillStyle = i === 4 ? '#fff' : `rgb(255 255 255 / ${0.05 + (4 - Math.abs(4 - i)) * 0.04})`
      ctx.fillText(word, 0, 0)
      ctx.restore()
    }
    if (opts.showArtist) {
      ctx.textAlign = 'left'
      ctx.fillStyle = 'rgb(255 255 255 / 0.85)'
      ctx.font = `500 40px ${opts.fontFamily}`
      ctx.fillText(wrap(ctx, opts.track.artists, W - 160)[0] ?? '', 80, H - 150)
    }
    if (opts.showBrand) drawBrandMark(ctx, 80, H - 72, '#ffffff', '#0b0708')
    return
  }

  if (opts.layout === 'spotify') {
    const bg = opts.accentColor
    const light = isLightHex(bg)
    const fg = light ? '#121212' : '#FFFFFF'
    const sub = light ? 'rgba(18,18,18,0.78)' : 'rgba(255,255,255,0.78)'
    if (opts.gradient) {
      const g = ctx.createLinearGradient(0, 0, 0, H)
      g.addColorStop(0, bg)
      g.addColorStop(1, '#0D0D0F')
      ctx.fillStyle = g
    } else {
      ctx.fillStyle = bg
    }
    ctx.fillRect(0, 0, W, H)

    drawHeaderRow(ctx, img, opts, 84, 88, W - 168, opts.gradient ? '#FFFFFF' : fg, opts.gradient ? 'rgba(255,255,255,0.78)' : sub, 124, 14)

    const fit = fitTextLines(ctx, bodyText, W - 168, 810, Math.round(74 * opts.sizeMult), 900, opts.fontFamily)
    ctx.font = `900 ${fit.size}px ${opts.fontFamily}`
    drawAlignedLyricBlock(ctx, fit.lines, fit.lineHeight, 84, 250, W - 168, 860, opts.align === 'center' ? 'left' : opts.align, opts.gradient ? '#FFFFFF' : fg)

    if (opts.showBrand) {
      const barColor = opts.gradient ? '#FFFFFF' : fg
      drawBrandMark(ctx, 84, H - 78, barColor, bg)
      const bars = [18, 38, 26, 50, 32, 44, 20, 34, 18]
      ctx.fillStyle = barColor
      bars.forEach((h, i) => {
        roundRect(ctx, W - 84 - (bars.length - i) * 14, H - 84 - h / 2, 7, h, 4)
        ctx.fill()
      })
    }
    return
  }

  if (opts.layout === 'apple') {
    drawBlurredBackdrop(ctx, img, opts.tint, 80)
    const g = ctx.createLinearGradient(0, 0, 0, H)
    g.addColorStop(0, 'rgba(35,20,30,0.45)')
    g.addColorStop(0.55, 'rgba(18,14,22,0.74)')
    g.addColorStop(1, 'rgba(8,7,12,0.90)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, W, H)

    // Tarjeta interior cristal líquido flotante
    const pad = 64
    const cw = W - pad * 2
    const ch = H - pad * 2
    ctx.save()
    ctx.shadowColor = 'rgba(0,0,0,0.48)'
    ctx.shadowBlur = 48
    ctx.shadowOffsetY = 18
    roundRect(ctx, pad, pad, cw, ch, 52)
    ctx.fillStyle = 'rgba(28, 22, 26, 0.72)'
    ctx.fill()
    ctx.restore()

    // Bisel superior y brillo Fresnel
    ctx.save()
    roundRect(ctx, pad, pad, cw, ch, 52)
    ctx.clip()
    const sheen = ctx.createLinearGradient(pad, pad, pad, pad + ch * 0.42)
    sheen.addColorStop(0, 'rgba(255,255,255,0.16)')
    sheen.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = sheen
    ctx.fillRect(pad, pad, cw, ch * 0.42)
    ctx.restore()

    ctx.strokeStyle = 'rgba(255,255,255,0.24)'
    ctx.lineWidth = 2.5
    roundRect(ctx, pad + 1, pad + 1, cw - 2, ch - 2, 52)
    ctx.stroke()

    const ix = pad + 56
    const iw = cw - 112
    drawHeaderRow(ctx, img, opts, ix, pad + 56, iw, '#FFFFFF', 'rgba(255,255,255,0.70)', 130, 26)

    const fit = fitTextLines(ctx, bodyText, iw, 740, Math.round(68 * opts.sizeMult), 800, opts.fontFamily)
    ctx.font = `800 ${fit.size}px ${opts.fontFamily}`
    drawAlignedLyricBlock(ctx, fit.lines, fit.lineHeight, ix, pad + 220, iw, 790, opts.align === 'center' ? 'left' : opts.align, '#FFFFFF')

    if (opts.showBrand) {
      ctx.fillStyle = 'rgba(255,255,255,0.14)'
      ctx.fillRect(ix, pad + ch - 134, iw, 2)

      roundRect(ctx, ix, pad + ch - 104, 178, 56, 28)
      ctx.fillStyle = 'rgba(255,255,255,0.14)'
      ctx.fill()
      ctx.strokeStyle = 'rgba(255,255,255,0.20)'
      ctx.lineWidth = 2
      ctx.stroke()
      drawBrandMark(ctx, ix + 16, pad + ch - 64, '#FFFFFF', '#1c161a')

      ctx.fillStyle = 'rgba(255,255,255,0.58)'
      ctx.textAlign = 'right'
      ctx.font = `700 24px ${opts.fontFamily}`
      ctx.fillText('LETRAS', ix + iw, pad + ch - 68)
    }
    return
  }

  if (opts.layout === 'polaroid') {
    ctx.fillStyle = '#F3EDE0'
    ctx.fillRect(0, 0, W, H)
    ctx.strokeStyle = 'rgba(130, 150, 185, 0.22)'
    ctx.lineWidth = 2
    for (let y = 90; y < H; y += 54) {
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.lineTo(W, y)
      ctx.stroke()
    }
    ctx.save()
    ctx.translate(W / 2, H / 2 - 20)
    ctx.rotate(-0.025)
    ctx.shadowColor = 'rgba(0,0,0,0.22)'
    ctx.shadowBlur = 42
    ctx.shadowOffsetY = 18
    roundRect(ctx, -430, -520, 860, 1020, 16)
    ctx.fillStyle = '#FFFFFF'
    ctx.fill()
    ctx.restore()

    ctx.save()
    ctx.translate(W / 2, H / 2 - 20)
    ctx.rotate(-0.025)
    if (opts.showCover && img) {
      ctx.save()
      roundRect(ctx, -385, -475, 770, 560, 8)
      ctx.clip()
      drawCoverFit(ctx, img, -385, -475, 770, 560)
      ctx.restore()
    }
    const fit = fitTextLines(ctx, bodyText, 760, 260, Math.round(44 * opts.sizeMult), 700, opts.fontFamily)
    ctx.font = `700 ${fit.size}px ${opts.fontFamily}`
    drawAlignedLyricBlock(ctx, fit.lines, fit.lineHeight, -380, 115, 760, 270, opts.align, '#1E1D1A')
    if (opts.showTitle || opts.showArtist) {
      ctx.fillStyle = '#6A655D'
      ctx.textAlign = 'left'
      ctx.font = `600 26px ${opts.fontFamily}`
      const meta = [opts.showTitle ? opts.track.title : '', opts.showArtist ? opts.track.artists : ''].filter(Boolean).join(' · ')
      ctx.fillText(wrap(ctx, meta, 760)[0] ?? '', -380, 445)
    }
    ctx.restore()
    if (opts.showBrand) drawBrandMark(ctx, 84, H - 56, '#2A2723', '#F3EDE0')
    return
  }

  if (opts.layout === 'cover') {
    drawBlurredBackdrop(ctx, img, opts.tint, 75)
    ctx.fillStyle = 'rgba(10, 10, 14, 0.52)'
    ctx.fillRect(0, 0, W, H)
    if (opts.showCover) {
      ctx.save()
      ctx.shadowColor = 'rgba(0,0,0,0.45)'
      ctx.shadowBlur = 46
      roundRect(ctx, 210, 110, 660, 660, 32)
      ctx.fillStyle = opts.tint
      ctx.fill()
      ctx.restore()
      if (img) {
        ctx.save()
        roundRect(ctx, 210, 110, 660, 660, 32)
        ctx.clip()
        drawCoverFit(ctx, img, 210, 110, 660, 660)
        ctx.restore()
      }
    }
    const fit = fitTextLines(ctx, bodyText, W - 180, 330, Math.round(52 * opts.sizeMult), 700, opts.fontFamily)
    ctx.font = `700 ${fit.size}px ${opts.fontFamily}`
    drawAlignedLyricBlock(ctx, fit.lines, fit.lineHeight, 90, 810, W - 180, 340, opts.align, '#FFFFFF')
    if (opts.showTitle || opts.showArtist) {
      ctx.fillStyle = 'rgba(255,255,255,0.72)'
      ctx.textAlign = 'center'
      ctx.font = `600 28px ${opts.fontFamily}`
      const meta = [opts.showTitle ? opts.track.title : '', opts.showArtist ? opts.track.artists : ''].filter(Boolean).join(' · ')
      ctx.fillText(wrap(ctx, meta, W - 160)[0] ?? '', W / 2, H - 140)
    }
    if (opts.showBrand) drawBrandMark(ctx, 84, H - 64, '#FFFFFF', '#121014')
    return
  }

  if (opts.layout === 'dezzy') {
    const bg = opts.accentColor
    const light = isLightHex(bg)
    const fg = light && !opts.gradient ? '#161513' : '#FFFFFF'
    const sub = light && !opts.gradient ? 'rgba(22,21,19,0.7)' : 'rgba(255,255,255,0.74)'
    if (opts.gradient) {
      const g = ctx.createLinearGradient(0, 0, 0, H)
      g.addColorStop(0, bg)
      g.addColorStop(1, '#0A090B')
      ctx.fillStyle = g
    } else {
      ctx.fillStyle = bg
    }
    ctx.fillRect(0, 0, W, H)
    drawHeaderRow(ctx, img, opts, 84, 88, W - 168, fg, sub, 118, 22)
    const fit = fitTextLines(ctx, bodyText, W - 168, 840, Math.round(66 * opts.sizeMult), 800, opts.fontFamily)
    ctx.font = `800 ${fit.size}px ${opts.fontFamily}`
    drawAlignedLyricBlock(ctx, fit.lines, fit.lineHeight, 84, 240, W - 168, 880, opts.align, fg)
    if (opts.showBrand) drawBrandMark(ctx, 84, H - 72, fg, bg)
    return
  }

  if (opts.layout === 'minimal') {
    const isLight = opts.bgMode === 'light'
    if (opts.bgMode === 'art') {
      drawBlurredBackdrop(ctx, img, opts.tint, 75)
      ctx.fillStyle = 'rgba(0,0,0,0.48)'
      ctx.fillRect(0, 0, W, H)
    } else if (opts.bgMode === 'gradient') {
      const g = ctx.createLinearGradient(0, 0, W, H)
      g.addColorStop(0, opts.tint)
      g.addColorStop(1, '#100E13')
      ctx.fillStyle = g
      ctx.fillRect(0, 0, W, H)
    } else {
      ctx.fillStyle = isLight ? '#F5F4F0' : '#111215'
      ctx.fillRect(0, 0, W, H)
    }
    const fg = isLight ? '#141518' : '#FFFFFF'
    const sub = isLight ? 'rgba(20,21,24,0.68)' : 'rgba(255,255,255,0.72)'
    drawHeaderRow(ctx, img, opts, 84, 88, W - 168, fg, sub, 116, 20)
    const fit = fitTextLines(ctx, bodyText, W - 168, 840, Math.round(64 * opts.sizeMult), 700, opts.fontFamily)
    ctx.font = `700 ${fit.size}px ${opts.fontFamily}`
    drawAlignedLyricBlock(ctx, fit.lines, fit.lineHeight, 84, 240, W - 168, 880, opts.align, fg)
    if (opts.showBrand) drawBrandMark(ctx, 84, H - 72, fg, isLight ? '#F5F4F0' : '#111215')
    return
  }

  // Por defecto: Glass Card
  drawBlurredBackdrop(ctx, img, opts.tint, 65)
  ctx.fillStyle = 'rgba(8, 10, 16, 0.38)'
  ctx.fillRect(0, 0, W, H)
  const pad = 74
  roundRect(ctx, pad, 100, W - pad * 2, H - 200, 44)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.11)'
  ctx.fill()
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)'
  ctx.lineWidth = 2.5
  ctx.stroke()

  drawHeaderRow(ctx, img, opts, pad + 54, 154, W - pad * 2 - 108, '#FFFFFF', 'rgba(255,255,255,0.76)', 120, 22)
  const fit = fitTextLines(ctx, bodyText, W - pad * 2 - 108, 720, Math.round(62 * opts.sizeMult), 800, opts.fontFamily)
  ctx.font = `800 ${fit.size}px ${opts.fontFamily}`
  drawAlignedLyricBlock(ctx, fit.lines, fit.lineHeight, pad + 54, 300, W - pad * 2 - 108, 760, opts.align, '#FFFFFF')
  if (opts.showBrand) drawBrandMark(ctx, pad + 54, H - 144, '#FFFFFF', '#161821')
}

function toBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
}

function buildShareText(orig: string[], trans: string[] | null | undefined, mode: ShareTextMode): string {
  if (!trans?.length || mode === 'original') return orig.join('\n')
  if (mode === 'translated') return trans.filter(Boolean).join('\n') || orig.join('\n')
  return orig
    .map((o, i) => {
      const t = trans[i]?.trim()
      return t && t.toLowerCase() !== o.trim().toLowerCase() ? `${o}\n${t}` : o
    })
    .join('\n')
}

/** Compartir: carrusel de tarjetas (Spotify, Apple Stories, Glass, Polaroid…) con texto e imagen exportables. */
export function ShareSheet({
  track,
  tint,
  lines,
  selectedLines,
  translatedLines,
  initial = 'song',
  onClose,
}: {
  track: Track
  tint: string
  lines: LyricLine[] | null
  selectedLines?: string[]
  translatedLines?: string[] | null
  initial?: ShareKind
  onClose(): void
}) {
  const [layout, setLayout] = useState<ShareLayout>(initial === 'lyrics' ? 'spotify' : initial === 'canvas' ? 'canvas' : 'song')
  const [textMode, setTextMode] = useState<ShareTextMode>('original')
  const [fontId, setFontId] = useState('poppins')
  const [sizeMult, setSizeMult] = useState(1)
  const [align, setAlign] = useState<'left' | 'center' | 'right'>('left')
  const [showTitle, setShowTitle] = useState(true)
  const [showArtist, setShowArtist] = useState(true)
  const [showCover, setShowCover] = useState(true)
  const [showBrand, setShowBrand] = useState(true)
  const [accentColor, setAccentColor] = useState(tint || '#8F3E37')
  const [bgMode, setBgMode] = useState<ShareBgMode>('art')
  const [gradient, setGradient] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const canvas = useRef<HTMLCanvasElement>(null)

  const [origLines] = useState<string[]>(() => {
    if (selectedLines?.length) return selectedLines
    if (!lines?.length) return []
    const t = document.querySelector('.ly.now')?.getAttribute('data-i')
    const start = Math.max(0, Number(t ?? 0))
    return lines.slice(start, start + 4).map((l) => l.text).filter(Boolean)
  })

  const hasTranslation = Boolean(translatedLines?.some((t) => Boolean(t?.trim())))
  const lyricText = useMemo(() => buildShareText(origLines, translatedLines, textMode), [origLines, translatedLines, textMode])
  const fontFamily = FONTS.find((f) => f.id === fontId)?.family ?? FONTS[0].family

  useEffect(() => {
    setAccentColor(tint || '#8F3E37')
  }, [tint])

  useEffect(() => {
    if (!canvas.current) return
    void draw(canvas.current, {
      layout,
      track,
      tint,
      lyricText,
      fontFamily,
      sizeMult,
      align,
      showTitle,
      showArtist,
      showCover,
      showBrand,
      accentColor,
      bgMode,
      gradient,
    })
  }, [layout, track, tint, lyricText, fontFamily, sizeMult, align, showTitle, showArtist, showCover, showBrand, accentColor, bgMode, gradient])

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
      setMsg('Imagen copiada al portapapeles')
    } catch {
      setMsg('No se pudo copiar al portapapeles')
    }
  }

  async function save() {
    const blob = canvas.current && (await toBlob(canvas.current))
    if (!blob) return setMsg('No se pudo crear la imagen')
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${track.title.replace(/[\\/:*?"<>|]/g, '')}-${layout}.png`
    a.click()
    URL.revokeObjectURL(url)
    setMsg('Imagen guardada')
  }

  return (
    <div className="sharebg" onClick={onClose}>
      <div className="sharesheet sharesheet-wide" role="dialog" aria-label="Compartir tarjeta" onClick={(e) => e.stopPropagation()}>
        <header>
          <b>Compartir tarjeta</b>
          <button className="dzib" aria-label="Cerrar" onClick={onClose}>
            <Icon name="close" />
          </button>
        </header>

        <div className="share-carousel" role="tablist" aria-label="Diseño de tarjeta">
          {LAYOUTS.map((l) => (
            <button
              key={l.id}
              type="button"
              role="tab"
              aria-selected={layout === l.id}
              className={`chip${layout === l.id ? ' on' : ''}`}
              onClick={() => setLayout(l.id)}
            >
              {l.label}
            </button>
          ))}
        </div>

        <div className="share-body">
          <div className="share-stage">
            <canvas ref={canvas} className="sharecard" />
          </div>

          <div className="share-controls scroll">
            {hasTranslation && (
              <div className="share-group">
                <small>Texto de la tarjeta</small>
                <div className="share-row-pills">
                  {(
                    [
                      ['original', 'Original'],
                      ['translated', 'Traducción'],
                      ['both', 'Ambas'],
                    ] as const
                  ).map(([m, label]) => (
                    <button key={m} type="button" className={`chip${textMode === m ? ' on' : ''}`} onClick={() => setTextMode(m)}>
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="share-group">
              <small>Tipografía y tamaño</small>
              <div className="share-row-pills">
                {FONTS.map((f) => (
                  <button key={f.id} type="button" className={`chip${fontId === f.id ? ' on' : ''}`} onClick={() => setFontId(f.id)}>
                    {f.label}
                  </button>
                ))}
              </div>
              <div className="share-row-pills">
                <button type="button" className="chip" onClick={() => setSizeMult((v) => Math.max(0.7, Math.round((v - 0.1) * 10) / 10))}>
                  A-
                </button>
                <button type="button" className="chip on" onClick={() => setSizeMult(1)}>
                  {Math.round(sizeMult * 100)}%
                </button>
                <button type="button" className="chip" onClick={() => setSizeMult((v) => Math.min(1.4, Math.round((v + 0.1) * 10) / 10))}>
                  A+
                </button>
                {(
                  [
                    ['left', 'Izq'],
                    ['center', 'Centro'],
                    ['right', 'Der'],
                  ] as const
                ).map(([a, label]) => (
                  <button key={a} type="button" className={`chip${align === a ? ' on' : ''}`} onClick={() => setAlign(a)}>
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {(layout === 'spotify' || layout === 'dezzy') && (
              <div className="share-group">
                <small>Color de tarjeta</small>
                <div className="share-swatches">
                  {[tint, ...SWATCHES.filter((c) => c !== tint)].map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      className={`share-swatch${accentColor.toLowerCase() === hex.toLowerCase() ? ' on' : ''}`}
                      style={{ background: hex }}
                      aria-label={`Color ${hex}`}
                      onClick={() => setAccentColor(hex)}
                    />
                  ))}
                  <button type="button" className={`chip${gradient ? ' on' : ''}`} onClick={() => setGradient((v) => !v)}>
                    Degradado
                  </button>
                </div>
              </div>
            )}

            {layout === 'minimal' && (
              <div className="share-group">
                <small>Fondo Minimal</small>
                <div className="share-row-pills">
                  {(
                    [
                      ['art', 'Portada'],
                      ['dark', 'Oscuro'],
                      ['light', 'Claro'],
                      ['gradient', 'Degradado'],
                    ] as const
                  ).map(([b, label]) => (
                    <button key={b} type="button" className={`chip${bgMode === b ? ' on' : ''}`} onClick={() => setBgMode(b)}>
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="share-group">
              <small>Elementos visibles</small>
              <div className="share-row-pills">
                <button type="button" className={`chip${showTitle ? ' on' : ''}`} onClick={() => setShowTitle((v) => !v)}>
                  Título
                </button>
                <button type="button" className={`chip${showArtist ? ' on' : ''}`} onClick={() => setShowArtist((v) => !v)}>
                  Artista
                </button>
                <button type="button" className={`chip${showCover ? ' on' : ''}`} onClick={() => setShowCover((v) => !v)}>
                  Portada
                </button>
                <button type="button" className={`chip${showBrand ? ' on' : ''}`} onClick={() => setShowBrand((v) => !v)}>
                  Marca Dezzy
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="shareact">
          <button className="btn tonal" onClick={copy}>
            <Icon name="content_copy" size={18} />
            Copiar imagen
          </button>
          <button className="btn filled" onClick={save}>
            <Icon name="download" size={18} />
            Guardar PNG
          </button>
        </div>
        <span className="sharemsg" role="status">
          {msg ?? ''}
        </span>
      </div>
    </div>
  )
}
