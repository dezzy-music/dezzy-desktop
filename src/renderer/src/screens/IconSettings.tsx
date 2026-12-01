import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { AppIcon, useIconStyle } from '../components/AppIcon'
import { Icon } from '../components/Icon'
import { ICON_PALETTES, SHAPE_LABEL, hexToHsl, hslToHex, paletteIndex, type IconShape, type IconStyle } from '../lib/appIcon'
import { useSettings } from '../store/settings'

const SHAPES: IconShape[] = ['d', 'star']

function apply(s: IconStyle): void {
  const set = useSettings.getState().set
  set('iconShape', s.shape)
  set('iconBg', s.bg.toUpperCase())
  set('iconFg', s.fg.toUpperCase())
  set('iconAc', s.ac.toUpperCase())
  set('iconFinish', s.finish)
}

/**
 * Ajustes › Apariencia › Icono (boceto B «Galería»): las 22 combinaciones de forma y paleta y,
 * debajo, «Colores propios» con barras de tono y de luz. Cambia al momento la ventana, la barra
 * de tareas, la bandeja, el mini reproductor y los accesos directos de Windows.
 */
export function IconSettings() {
  const style = useIconStyle()
  const [open, setOpen] = useState(paletteIndex(style) < 0)
  const pal = paletteIndex(style)
  const isD = style.shape === 'd'

  return (
    <div className="set-row column icon-set">
      <div className="icon-head">
        <AppIcon size={64} corner={0.24} />
        <div className="set-text">
          <b>Icono de la app</b>
          <small>
            {SHAPE_LABEL[style.shape]} · {pal >= 0 ? ICON_PALETTES[pal].name : 'Personalizado'}. Ventana, barra de tareas, bandeja y menú Inicio.
          </small>
        </div>
        <button className="icon-btn" onClick={() => apply({ shape: 'd', ...ICON_PALETTES[0], finish: ICON_PALETTES[0].finish ?? 'solid' })} title="Volver al icono original" aria-label="Restablecer el icono">
          <Icon name="restart_alt" />
        </button>
      </div>

      <div className="icon-gal" role="radiogroup" aria-label="Icono de la app">
        {SHAPES.flatMap((shape) =>
          ICON_PALETTES.map((p) => {
            const cell: IconStyle = { shape, bg: p.bg, fg: p.fg, ac: p.ac, finish: p.finish ?? 'solid' }
            const on = style.shape === shape && pal >= 0 && ICON_PALETTES[pal] === p
            return (
              <button key={shape + p.name} role="radio" aria-checked={on} aria-label={`${SHAPE_LABEL[shape]}, ${p.name}`} title={`${SHAPE_LABEL[shape]} · ${p.name}`} className={`icon-cell${on ? ' on' : ''}`} onClick={() => apply(cell)}>
                <AppIcon size={34} corner={0.5} style={cell} />
              </button>
            )
          }),
        )}
      </div>

      <div className="icon-custom">
        <button className="icon-custom-head" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon name="palette" size={18} />
          <b>Colores propios</b>
          <Icon name={open ? 'expand_less' : 'expand_more'} />
        </button>
        {open && (
          <div className="icon-bars">
            <ColorBars label="Fondo" value={style.bg} onChange={(bg) => apply({ ...style, bg, finish: 'solid' })} />
            <ColorBars label={isD ? 'Letra' : 'Estrella'} value={style.fg} onChange={(fg) => apply({ ...style, fg, finish: 'solid' })} />
            <ColorBars label={isD ? 'Play' : 'Centro'} value={style.ac} onChange={(ac) => apply({ ...style, ac, finish: 'solid' })} />
          </div>
        )}
      </div>
    </div>
  )
}

function ColorBars({ label, value, onChange }: { label: string; value: string; onChange: (hex: string) => void }) {
  const [h, s, l] = hexToHsl(value)
  return (
    <div className="icon-color">
      <div className="icon-color-top">
        <label className="icon-swatch" style={{ background: value }} title={`Elegir ${label.toLowerCase()}`}>
          <input type="color" value={value.toLowerCase()} onChange={(e) => onChange(e.target.value.toUpperCase())} aria-label={`Color de ${label.toLowerCase()}`} />
        </label>
        <span>{label}</span>
        <code>{value.toUpperCase()}</code>
      </div>
      <Bar
        label={`Tono de ${label.toLowerCase()}`}
        background="linear-gradient(90deg,#f33,#ff3,#3f3,#3ff,#33f,#f3f,#f33)"
        value={h / 360}
        thumb={value}
        onChange={(f) => onChange(hslToHex(f * 360, s < 0.2 ? 0.75 : s, Math.min(0.9, Math.max(0.12, l))))}
      />
      <Bar
        label={`Luz de ${label.toLowerCase()}`}
        background={`linear-gradient(90deg,#000,${hslToHex(h, s, 0.5)},#fff)`}
        value={l}
        thumb={value}
        onChange={(f) => onChange(hslToHex(h, s, f))}
      />
    </div>
  )
}

function Bar({ label, background, value, thumb, onChange }: { label: string; background: string; value: number; thumb: string; onChange: (f: number) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const at = (e: ReactPointerEvent): void => {
    const r = ref.current?.getBoundingClientRect()
    if (r) onChange(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)))
  }
  return (
    <div
      ref={ref}
      className="icon-bar"
      style={{ background }}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value * 100)}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        at(e)
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) at(e)
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') onChange(Math.max(0, value - 0.02))
        else if (e.key === 'ArrowRight') onChange(Math.min(1, value + 0.02))
        else return
        e.preventDefault()
      }}
    >
      <i style={{ left: `${value * 100}%`, background: thumb }} />
    </div>
  )
}
