import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import type { DownloadsState } from '@shared/sections'
import type { BackgroundResult, DisplaySyncInfo } from '@shared/desktop'
import { Icon } from '../components/Icon'
import { DspControlsSection } from '../components/CodecMatrixModal'
import GlassSurface from '../components/GlassSurface'
import GlassIcons from '../components/GlassIcons'
import { IconSettings } from './IconSettings'
import { SeekPreview } from '../components/NowPlaying'
import { formatBytes } from '../components/Section'
import { VisualizerCarousel } from '../components/VisualizerPreview'
import { PALETTES } from '../lib/palette'
import { useSettings, type Settings } from '../store/settings'

const SOON = 'Pronto'

function Row({ title, sub, children, disabled }: { title: string; sub?: string; children: ReactNode; disabled?: boolean }) {
  return (
    <div className={`set-row${disabled ? ' disabled' : ''}`}>
      <div className="set-text">
        <b>{title}</b>
        {sub && <small>{sub}</small>}
      </div>
      {children}
    </div>
  )
}

function Switch({ k, title, sub, disabled, soon }: { k: BoolKey; title: string; sub?: string; disabled?: boolean; soon?: boolean }) {
  const value = useSettings((s) => s[k])
  const set = useSettings((s) => s.set)
  const off = disabled || soon
  return (
    <label className={`set-row toggle${off ? ' disabled' : ''}`} title={soon ? SOON : undefined}>
      <span className="set-text">
        <b>
          {title}
          {soon && <span className="soon">Pronto</span>}
        </b>
        {sub && <small>{sub}</small>}
      </span>
      <input
        type="checkbox"
        role="switch"
        className="switch"
        checked={soon ? false : value}
        disabled={off}
        onChange={(e) => set(k, e.target.checked)}
      />
    </label>
  )
}

type BoolKey = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings]

function Segmented<K extends keyof Settings>({ k, options, label }: { k: K; options: [Settings[K], string][]; label: string }) {
  const value = useSettings((s) => s[k])
  const set = useSettings((s) => s.set)
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={String(v)} role="radio" aria-checked={v === value} className={v === value ? 'on' : undefined} onClick={() => set(k, v)}>
          {v === value && <Icon name="check" size={16} />}
          {text}
        </button>
      ))}
    </div>
  )
}

const SLIDERS: [Settings['slider'], string][] = [
  ['standard', 'Estándar'],
  ['wavy', 'Ondulado'],
  ['thick', 'Grueso'],
  ['circular', 'Circular'],
  ['simple', 'Simple'],
  ['neon', 'Neón'],
  ['capsule', 'Cápsula'],
  ['double', 'Doble línea'],
  ['dots', 'Puntos'],
  ['waveform', 'Forma de onda'],
  ['star', 'Estrella fugaz'],
  ['aurora', 'Aurora'],
]

/** Reinicia Dezzy para que la barra de tareas y los accesos tomen el icono nuevo. */
function RelaunchRow() {
  const [busy, setBusy] = useState(false)
  return (
    <div className="set-row">
      <div className="set-text">
        <b>Reiniciar aplicación</b>
        <small>Windows guarda el icono de la barra de tareas al abrir Dezzy; reinicia para ver el que elegiste.</small>
      </div>
      <button
        className="btn tonal"
        disabled={busy}
        onClick={() => {
          setBusy(true)
          Promise.resolve()
            .then(() => window.dezzy.desktop.relaunch())
            .catch(() => setBusy(false))
        }}
      >
        <Icon name="restart_alt" />
        {busy ? 'Reiniciando…' : 'Reiniciar'}
      </button>
    </div>
  )
}

const ANIMS: [Settings['lyricsAnim'], string][] = [
  ['focus', 'Foco de luz'],
  ['fade', 'Desvanecer'],
  ['slide', 'Deslizar'],
  ['none', 'Sin animación'],
]

function RangeRow({ k, title, sub, min, max, unit }: { k: 'dzBlur' | 'dzOpacity'; title: string; sub: string; min: number; max: number; unit: string }) {
  const value = useSettings((s) => s[k])
  const set = useSettings((s) => s.set)
  // «Desactivar efectos de desenfoque» manda sobre este control: se dice y se puede deshacer aquí.
  const blurOff = useSettings((s) => s.disableBlur) && k === 'dzBlur'
  return (
    <Row title={title} sub={blurOff ? 'Está desactivado en «Desactivar efectos de desenfoque»' : sub}>
      {blurOff ? (
        <button type="button" className="btn tonal" onClick={() => set('disableBlur', false)}>
          Activar desenfoque
        </button>
      ) : (
      <span className="set-range">
        <input
          type="range"
          className="range"
          min={min}
          max={max}
          step={1}
          value={value}
          aria-label={title}
          aria-valuetext={`${value} ${unit}`}
          style={{ '--pct': `${((value - min) / (max - min)) * 100}%` } as CSSProperties}
          onChange={(e) => set(k, Number(e.target.value))}
        />
        <small>
          {value} {unit}
        </small>
      </span>
      )}
    </Row>
  )
}

const PINTEREST_RE = /^(?:https?:\/\/)?(?:pin\.it|(?:[a-z0-9-]+\.)?pinterest\.[a-z.]{2,6}|[a-z0-9]+\.pinimg\.com)(?:[/?#]|$)/i

/** Logo de Pinterest: aparece al reconocer un enlace de pin. */
function PinterestMark() {
  return (
    <svg className="dz-pin-mark" viewBox="0 0 24 24" role="img" aria-label="Enlace de Pinterest">
      <path d="M12.017 0C5.396 0 .029 5.367.029 11.987c0 5.079 3.158 9.417 7.618 11.162-.105-.949-.199-2.403.041-3.439.219-.937 1.406-5.957 1.406-5.957s-.359-.72-.359-1.781c0-1.663.967-2.911 2.168-2.911 1.024 0 1.518.769 1.518 1.688 0 1.029-.653 2.567-.992 3.992-.285 1.193.6 2.165 1.775 2.165 2.128 0 3.768-2.245 3.768-5.487 0-2.861-2.063-4.869-5.008-4.869-3.41 0-5.409 2.562-5.409 5.199 0 1.033.394 2.143.889 2.741.099.12.112.225.085.345-.09.375-.293 1.199-.334 1.363-.053.225-.172.271-.401.165-1.495-.69-2.433-2.878-2.433-4.646 0-3.776 2.748-7.252 7.92-7.252 4.158 0 7.392 2.967 7.392 6.923 0 4.135-2.607 7.462-6.233 7.462-1.214 0-2.354-.629-2.758-1.379l-.749 2.848c-.269 1.045-1.004 2.352-1.498 3.146 1.123.345 2.306.535 3.55.535 6.607 0 11.985-5.365 11.985-11.987C23.97 5.39 18.592.026 11.985.026L12.017 0z" />
    </svg>
  )
}

/** Fondo y cristal de Dezzy Style. El archivo se copia a la carpeta de Dezzy. */
function DezzyStyleRows() {
  const s = useSettings()
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // Sólo para enseñar el logo: quien decide si el enlace vale es el proceso principal.
  const pin = PINTEREST_RE.test(url.trim())

  async function run(task: Promise<BackgroundResult | null>): Promise<void> {
    setBusy(true)
    setError('')
    try {
      const r = await task
      if (!r) return
      if (!r.ok) {
        setError(r.error)
        return
      }
      s.set('dzBg', r.url)
      s.set('dzBgKind', r.kind)
      s.set('dzBgName', r.name)
      setUrl('')
    } catch {
      setError('No se pudo poner ese fondo.')
    } finally {
      setBusy(false)
    }
  }

  async function clear(): Promise<void> {
    await window.dezzy.appearance.clearBackground()
    s.set('dzBg', '')
    s.set('dzBgName', '')
  }

  return (
    <div className="dz-settings">
      <div className="set-row">
        <div className="dz-bg-current">
          <span className="dz-thumb">
            {s.dzBg && s.dzBgKind === 'video' && <video src={s.dzBg} muted autoPlay loop playsInline />}
            {s.dzBg && s.dzBgKind === 'image' && <img src={s.dzBg} alt="" />}
          </span>
          <div className="set-text">
            <b>Fondo</b>
            <small>{s.dzBg ? `${s.dzBgKind === 'video' ? 'Video' : 'Imagen'}: ${s.dzBgName}` : 'Sin fondo: se usa el degradado de Dezzy'}</small>
          </div>
        </div>
        <div className="dz-bg-actions">
          <button className="btn tonal" disabled={busy} onClick={() => void run(window.dezzy.appearance.pickBackground('image'))}>
            <Icon name="image" />
            Imagen del PC
          </button>
          <button className="btn tonal" disabled={busy} onClick={() => void run(window.dezzy.appearance.pickBackground('video'))}>
            <Icon name="movie" />
            Video del PC
          </button>
          {s.dzBg && (
            <button className="btn text" disabled={busy} onClick={() => void clear()}>
              Quitar
            </button>
          )}
        </div>
      </div>
      <form
        className="set-row dz-url-row"
        onSubmit={(e) => {
          e.preventDefault()
          if (url.trim()) void run(window.dezzy.appearance.backgroundFromUrl(url.trim()))
        }}
      >
        <div className="set-text">
          <b>Desde una URL o un pin</b>
          <small>Imagen, video o enlace de Pinterest</small>
        </div>
        <span className="dz-url">
          {pin && <PinterestMark />}
          <input
            value={url}
            onChange={(e) => {
              setUrl(e.target.value)
              setError('')
            }}
            placeholder="https://… o pin.it/…"
            aria-label="URL o enlace de Pinterest del fondo"
            spellCheck={false}
            disabled={busy}
          />
          <button className="btn tonal" type="submit" disabled={busy || !url.trim()} aria-live="polite">
            {busy && <span className="spinner small" aria-hidden="true" />}
            {busy ? (pin ? 'Bajando del pin…' : 'Bajando…') : 'Usar'}
          </button>
        </span>
      </form>
      {error && (
        <small className="set-note dz-error" role="alert">
          {error}
        </small>
      )}
      <Row title="Cristal" sub="Color de los paneles">
        <Segmented k="dzGlass" label="Cristal" options={[['dark', 'Oscuro'], ['light', 'Claro']]} />
      </Row>
      <RangeRow k="dzBlur" title="Desenfoque" sub="Cuánto se emborrona el fondo detrás de los paneles" min={0} max={60} unit="px" />
      <RangeRow k="dzOpacity" title="Opacidad" sub="Menos opacidad deja ver más el fondo" min={5} max={90} unit="%" />
    </div>
  )
}

const THEMES: [Settings['theme'], string][] = [
  ['dark', 'Oscuro'],
  ['light', 'Claro'],
  ['system', 'Como Windows'],
  ['dezzy', 'Dezzy Style'],
]

const INTERFACE_THEMES: { id: Settings['interfaceTheme']; title: string; badge: string; sub: string }[] = [
  { id: 'normal', title: 'Normal', badge: 'Material 3', sub: 'Estándar limpio y adaptable' },
  { id: 'apple', title: 'Liquid Glass', badge: 'Apple iOS 26', sub: 'Cristal moldeado y especular' },
  { id: 'nothing', title: 'Nothing OS', badge: 'Glyph OLED', sub: 'Matriz de puntos y contraste duro' },
]

const GLASS_INTENSITIES: [Settings['glassIntensity'], string][] = [
  ['subtle', 'Sutil'],
  ['pure', 'Puro'],
  ['intense', 'Intenso'],
]

export function AppearancePanel() {
  const s = useSettings()
  const [allPalettes, setAllPalettes] = useState(false)
  const [displaySync, setDisplaySync] = useState<DisplaySyncInfo | null>(null)
  const shown = allPalettes ? PALETTES : PALETTES.slice(0, 10)

  useEffect(() => {
    if (s.interfaceTheme !== 'apple') return
    let alive = true
    void window.dezzy?.desktop
      ?.displaySync?.()
      .then((info) => {
        if (alive && info) setDisplaySync(info)
      })
      .catch(() => undefined)
    const off = window.dezzy?.desktop?.onDisplaySync?.((info) => {
      if (alive && info) setDisplaySync(info)
    })
    return () => {
      alive = false
      off?.()
    }
  }, [s.interfaceTheme])

  return (
    <div className="appearance">
      <div className="set-col">
        <h2>Apariencia</h2>
        <p className="hint">Los cambios se aplican al momento y sólo en este ordenador.</p>

        <h3 className="set-group">Estilo de interfaz</h3>
        <div className="set-row column">
          <div className="set-text">
            <b>Estilo visual global</b>
            <small>Cambia entre Material 3, Apple Liquid Glass o Nothing OS Glyph OLED tal como en Dezzy Android.</small>
          </div>
          <div className="iface-picks" role="radiogroup" aria-label="Estilo de interfaz">
            {INTERFACE_THEMES.map((item) => {
              const selected = s.interfaceTheme === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={`iface-pick${selected ? ' on' : ''}`}
                  onClick={() => s.set('interfaceTheme', item.id)}
                >
                  <span className={`iface-mini ${item.id}`} aria-hidden="true">
                    <span className="iface-mini-bar" />
                    <span className="iface-mini-card" />
                  </span>
                  <span className="iface-pick-head">
                    <span className="iface-pick-title">{item.title}</span>
                    {selected && <Icon name="check_circle" filled size={16} />}
                  </span>
                  <span className="iface-pick-sub">{item.badge} · {item.sub}</span>
                </button>
              )
            })}
          </div>
        </div>
        {s.interfaceTheme === 'apple' && (
          <div className="set-row column">
            <div className="set-text">
              <b>Intensidad del cristal</b>
              <small>Controla la densidad óptica, el desenfoque y el brillo especular en Liquid Glass.</small>
            </div>
            <div className="glass-intensity-pills" role="radiogroup" aria-label="Intensidad del cristal">
              {GLASS_INTENSITIES.map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  role="radio"
                  aria-checked={s.glassIntensity === val}
                  className={`glass-intensity-pill${s.glassIntensity === val ? ' on' : ''}`}
                  onClick={() => s.set('glassIntensity', val)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="lg-preview-stage">
              <GlassSurface
                width={320}
                height={68}
                borderRadius={34}
                blur={s.glassIntensity === 'intense' ? 16 : s.glassIntensity === 'subtle' ? 9 : 12}
                displace={s.glassIntensity === 'intense' ? 0.85 : s.glassIntensity === 'subtle' ? 0.25 : 0.5}
                distortionScale={s.glassIntensity === 'intense' ? -240 : s.glassIntensity === 'subtle' ? -110 : -180}
                backgroundOpacity={s.glassIntensity === 'intense' ? 0.16 : s.glassIntensity === 'subtle' ? 0.06 : 0.1}
                saturation={s.glassIntensity === 'intense' ? 1.7 : s.glassIntensity === 'subtle' ? 1.25 : 1.45}
                refraction={!s.disableBlur}
              >
                <span className="lg-preview-label">Liquid Glass · {GLASS_INTENSITIES.find(([v]) => v === s.glassIntensity)?.[1] ?? 'Puro'}</span>
              </GlassSurface>
              <GlassIcons
                items={[
                  { icon: <Icon name="play_arrow" filled />, color: 'pink', label: 'Reproducir' },
                  { icon: <Icon name="library_music" filled />, color: 'blue', label: 'Biblioteca' },
                  { icon: <Icon name="auto_awesome" filled />, color: 'purple', label: 'DJ Dezzy' },
                  { icon: <Icon name="tune" filled />, color: 'teal', label: 'Herramientas' },
                ]}
                size={56}
                gap={34}
                columns={4}
                roundness={0.6}
                refraction={s.disableBlur ? 0 : s.glassIntensity === 'subtle' ? 0.45 : s.glassIntensity === 'intense' ? 1.05 : 0.8}
                bevel={0.6}
                dispersion={s.disableBlur ? 0 : s.glassIntensity === 'intense' ? 0.2 : 0}
                frost={0.2}
                shine={0.85}
                tint="#dfdfdf"
                tintOpacity={0.2}
                iconColor="#ffffff"
                plate="tilt"
                tilt={30}
                spread={0.5}
                hover="press"
                parallax={1}
                labels="hover"
                intro
                theme={s.theme === 'light' ? 'light' : 'dark'}
              />
            </div>
            {displaySync && (
              <div className="lg-sync-badge">
                <Icon name="speed" size={14} />
                <span>
                  {displaySync.hardwareAccelerated
                    ? `GPU Hardware (${displaySync.compositorMode})`
                    : 'Renderizado estándar'}{' '}
                  · {Math.round(displaySync.refreshRateHz)} Hz · VSync
                </span>
              </div>
            )}
          </div>
        )}

        <h3 className="set-group">Tema</h3>
        <div className="set-row column">
          <div className="set-text">
            <b>Tema</b>
            <small>«Como Windows» sigue al sistema. Dezzy Style pone tu imagen o video detrás de paneles de cristal.</small>
          </div>
          <div className="theme-picks" role="radiogroup" aria-label="Tema">
            {THEMES.map(([v, label]) => (
              <button key={v} role="radio" aria-checked={s.theme === v} className={`theme-pick${s.theme === v ? ' on' : ''}`} onClick={() => s.set('theme', v)}>
                <span className={`theme-mini ${v}`} aria-hidden="true">
                  {v === 'dezzy' && s.dzBg && s.dzBgKind === 'image' && <img src={s.dzBg} alt="" />}
                  <i />
                  <i />
                  <i />
                </span>
                <span className="theme-pick-label">
                  {s.theme === v && <Icon name="check_circle" filled size={16} />}
                  {label}
                </span>
              </button>
            ))}
          </div>
        </div>
        {s.theme === 'dezzy' && <DezzyStyleRows />}
        <Switch k="pureBlack" title="Negro puro" sub="Fondos negros, ideal para pantallas OLED" disabled={s.theme === 'light' || s.theme === 'dezzy'} />
        <Switch k="dynamicColor" title="Activar el tema dinámico" sub="Los colores de la app siguen a la portada de lo que suena" />
        <div className="set-row column">
          <div className="set-text">
            <b>Paleta de color</b>
            <small>Elige los colores del tema de tu aplicación. Se usa cuando no suena nada o con el tema dinámico apagado.</small>
          </div>
          <div className="swatches" role="radiogroup" aria-label="Paleta de color">
            {shown.map(([name, seed]) => (
              <button
                key={name}
                role="radio"
                aria-checked={s.palette === name}
                aria-label={name}
                title={name}
                className={`swatch${s.palette === name ? ' on' : ''}`}
                style={{ background: seed }}
                onClick={() => s.set('palette', name)}
              >
                {s.palette === name && <Icon name="check" size={18} />}
              </button>
            ))}
            <button className="swatch more" aria-label={allPalettes ? 'Ver menos paletas' : 'Ver todas las paletas'} title={allPalettes ? 'Ver menos' : 'Todas las paletas'} onClick={() => setAllPalettes(!allPalettes)}>
              <Icon name={allPalettes ? 'remove' : 'add'} size={20} />
            </button>
          </div>
        </div>
        <Switch k="randomPalette" title="Tema aleatorio al inicio" sub="Cada vez que abres Dezzy, una paleta distinta" />

        <h3 className="set-group">Icono</h3>
        <IconSettings />
        <RelaunchRow />

        <h3 className="set-group">Reproductor</h3>
        <div className="set-row column">
          <div className="set-text">
            <b>Estilo de control deslizante del reproductor</b>
          </div>
          <div className="slider-picks" role="radiogroup" aria-label="Estilo de control deslizante">
            {SLIDERS.map(([v, label]) => (
              <button key={v} role="radio" aria-checked={s.slider === v} className={`slider-pick${s.slider === v ? ' on' : ''}`} onClick={() => s.set('slider', v)}>
                <SeekPreview style={v} />
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="set-row column">
          <div className="set-text">
            <b>Visualizador</b>
            <small>Elige cómo reacciona el visualizador ✨ a tu música (mismos estilos de Dezzy para Android).</small>
          </div>
          <VisualizerCarousel selected={s.vizMode} onSelect={(v) => s.set('vizMode', v)} />
        </div>
        <Switch k="canvas" title="Canvas de Canciones" sub="Vídeo corto de la canción en el panel derecho y en Reproduciendo, si lo tiene" />
        <Switch k="artistCanvas" title="Canvas de Artistas" sub="Cabecera en movimiento en la página del artista" />
        <Switch k="disableBlur" title="Desactivar efectos de desenfoque" sub="Ayuda en ordenadores con gráficos modestos" />

        <h3 className="set-group">Letras</h3>
        <Row title="Posición del texto de las letras">
          <Segmented k="lyricsAlign" label="Posición del texto" options={[['left', 'Izquierda'], ['center', 'Centro'], ['right', 'Derecha']]} />
        </Row>
        <Row title="Estilo de animación de letras" sub="Cómo entra la línea que suena">
          <Segmented k="lyricsAnim" label="Estilo de animación de letras" options={ANIMS} />
        </Row>
      </div>

      <aside className="theme-preview" aria-label="Vista previa del tema">
        <small className="tp-label">Vista previa del tema</small>
        <div className="tp-card">
          <div className="tp-top">
            <span className="tp-cover" />
            <div>
              <b>Si Antes Te Hubiera Conocido</b>
              <small>Karol G</small>
            </div>
          </div>
          <div className="tp-chips">
            <span className="chip on">Todo</span>
            <span className="chip">Relax</span>
            <span className="chip">Fiesta</span>
          </div>
          <div className="tp-btns">
            <span className="btn filled">
              <Icon name="play_arrow" filled />
              Reproducir
            </span>
            <span className="btn tonal">
              <Icon name="shuffle" />
              Mezclar
            </span>
          </div>
          <SeekPreview style={s.slider} big />
          <div className="tp-lyrics" style={{ textAlign: s.lyricsAlign }}>
            <p>no estaría así de perdido</p>
            <p className="now">ahora todo tiene sentido</p>
            <p>cuando bailas junto a mí</p>
          </div>
        </div>
        <small className="tp-foot">
          Paleta: {s.palette} · tema dinámico {s.dynamicColor ? 'encendido' : 'apagado'}
        </small>
      </aside>
    </div>
  )
}

const QUALITIES: [Settings['quality'], string, string][] = [
  ['auto', 'Automática', 'Se ajusta a tu conexión'],
  ['high', 'Alta', 'Hasta 256 kbps'],
  ['low', 'Baja', 'Ahorra datos'],
  ['max', 'Máxima', 'Lossless si hay'],
]

const HISTORY: [number, string][] = [
  [0, 'Sin límite'],
  [7, '7 días'],
  [30, '30 días'],
  [90, '90 días'],
  [365, '1 año'],
]

export function PlayerPanel() {
  const s = useSettings()
  const [outputs, setOutputs] = useState<MediaDeviceInfo[]>([])
  const [clearing, setClearing] = useState<'idle' | 'confirm' | 'done'>('idle')

  useEffect(() => {
    const load = () =>
      navigator.mediaDevices
        ?.enumerateDevices()
        .then((list) => setOutputs(list.filter((d) => d.kind === 'audiooutput' && d.deviceId !== 'default' && d.deviceId !== 'communications')))
        .catch(() => setOutputs([]))
    void load()
    navigator.mediaDevices?.addEventListener('devicechange', load)
    return () => navigator.mediaDevices?.removeEventListener('devicechange', load)
  }, [])

  return (
    <div className="set-col">
      <h2>Reproductor y audio</h2>
      <p className="hint">Se aplica desde la siguiente canción.</p>

      <h3 className="set-group">Audio</h3>
      <div className="set-row column">
        <div className="set-text">
          <b>Calidad de audio</b>
          <small>Al reproducir en streaming. Las descargas usan siempre la mejor disponible.</small>
        </div>
        <div className="quality-picks" role="radiogroup" aria-label="Calidad de audio">
          {QUALITIES.map(([v, label, sub]) => (
            <button key={v} role="radio" aria-checked={s.quality === v} className={`quality-pick${s.quality === v ? ' on' : ''}`} onClick={() => s.set('quality', v)}>
              <b>{label}</b>
              <small>{sub}</small>
            </button>
          ))}
        </div>
        {s.quality === 'max' && <small className="set-note">Hasta que el lossless de Dezzy esté disponible, «Máxima» usa el mejor formato del catálogo.</small>}
      </div>
      <Row title="Salida de audio" sub="Altavoces, auriculares o cualquier salida de Windows">
        <select className="select" value={s.sinkId} onChange={(e) => s.set('sinkId', e.target.value)}>
          <option value="">Predeterminado del sistema</option>
          {outputs.map((d, i) => (
            <option key={d.deviceId} value={d.deviceId}>
              {d.label || `Salida ${i + 1}`}
            </option>
          ))}
        </select>
      </Row>
      <Switch k="normalize" title="Normalizar volumen" sub="Todas las canciones suenan a un volumen parecido" />
      <Switch k="skipSilence" title="Saltar silencio" sub="Se salta los silencios largos al principio y al final" />
      <Row
        title="Fundido entre canciones"
        sub={s.crossfade ? `La canción se apaga en los últimos ${s.crossfade} s y la siguiente entra suave` : 'Desactivado'}
      >
        <span className="set-range">
          <input
            type="range"
            className="range"
            min={0}
            max={12}
            step={1}
            value={s.crossfade}
            aria-label="Segundos de fundido"
            aria-valuetext={s.crossfade ? `${s.crossfade} segundos` : 'Desactivado'}
            style={{ '--pct': `${(s.crossfade / 12) * 100}%` } as CSSProperties}
            onChange={(e) => s.set('crossfade', Number(e.target.value))}
          />
          <small>{s.crossfade ? `${s.crossfade} s` : 'No'}</small>
        </span>
      </Row>
      <small className="set-note">Con Dezzy Connect sonando en ambos dispositivos no hay fundido, para no romper la sincronía.</small>
      <Row title="Calidad del videoclip" sub="Más calidad gasta más datos">
        <select className="select" value={s.videoQuality} onChange={(e) => s.set('videoQuality', Number(e.target.value))}>
          {[360, 480, 720, 1080].map((h) => (
            <option key={h} value={h}>
              {h}p
            </option>
          ))}
        </select>
      </Row>

      <h3 className="set-group">Motor DSP y ecualizador</h3>
      <DspControlsSection />

      <h3 className="set-group">Cola</h3>
      <Switch k="persistentQueue" title="Cola persistente" sub="Recupera la cola y la posición al volver a abrir Dezzy" />
      <Switch k="autoSkip" title="Saltar al siguiente si hay error" sub="Si una canción no carga, pasa a la siguiente sin parar" />

      <h3 className="set-group">Historial</h3>
      <Row title="Duración del historial" sub="Cuánto tiempo guardamos lo que escuchas en este ordenador">
        <select className="select" value={s.historyDays} onChange={(e) => s.set('historyDays', Number(e.target.value))}>
          {HISTORY.map(([v, label]) => (
            <option key={v} value={v}>
              {label}
            </option>
          ))}
        </select>
      </Row>
      <Row title="Borrar historial de reproducción" sub="Sólo en este ordenador; el del móvil no se toca">
        {clearing === 'confirm' ? (
          <span className="set-confirm">
            <button className="btn text" onClick={() => setClearing('idle')}>
              Cancelar
            </button>
            <button
              className="btn outlined danger"
              onClick={() => void window.dezzy.history.clear().then(() => setClearing('done'))}
            >
              Borrar todo
            </button>
          </span>
        ) : (
          <button className="btn outlined" disabled={clearing === 'done'} onClick={() => setClearing('confirm')}>
            {clearing === 'done' ? 'Borrado' : 'Borrar'}
          </button>
        )}
      </Row>
    </div>
  )
}

const LIMITS: [number, string][] = [
  [0, 'Sin límite'],
  [5, '5 GB'],
  [10, '10 GB'],
  [20, '20 GB'],
  [40, '40 GB'],
  [100, '100 GB'],
]

export function DownloadsPanel() {
  const [state, setState] = useState<DownloadsState | null>(null)
  useEffect(() => {
    void window.dezzy.downloads.get().then(setState)
    return window.dezzy.downloads.onChange(setState)
  }, [])
  const prefs = state?.prefs

  return (
    <div className="set-col">
      <h2>Descargas</h2>
      <p className="hint">Las canciones descargadas suenan sin conexión y no gastan datos.</p>

      <Row title="Carpeta" sub={prefs?.folder ?? '…'}>
        <span style={{ display: 'flex', gap: 8 }}>
          <button className="btn outlined" onClick={() => void window.dezzy.downloads.openFolder()}>
            <Icon name="folder_open" /> Abrir
          </button>
          <button className="btn tonal" onClick={() => void window.dezzy.downloads.chooseFolder().then(setState)}>
            Cambiar…
          </button>
        </span>
      </Row>
      <small className="set-note">Lo ya descargado se queda en su carpeta; lo nuevo se guarda en la que elijas.</small>

      <Row title="Límite de espacio" sub={`Ahora ocupan ${formatBytes(state?.totalBytes ?? 0)}`}>
        <select
          className="select"
          aria-label="Límite de espacio"
          value={prefs?.limitGB ?? 0}
          onChange={(e) => void window.dezzy.downloads.setPrefs({ limitGB: Number(e.target.value) }).then(setState)}
        >
          {LIMITS.map(([v, label]) => (
            <option key={v} value={v}>
              {label}
            </option>
          ))}
        </select>
      </Row>

      <Row title="Descargas a la vez" sub="Más a la vez termina antes, pero usa más red">
        <span className="segmented" role="radiogroup" aria-label="Descargas a la vez">
          {[1, 2, 3, 4].map((n) => (
            <button
              key={n}
              role="radio"
              aria-checked={prefs?.concurrency === n}
              className={prefs?.concurrency === n ? 'on' : undefined}
              onClick={() => void window.dezzy.downloads.setPrefs({ concurrency: n }).then(setState)}
            >
              {n}
            </button>
          ))}
        </span>
      </Row>

      <h3 className="set-group">Calidad</h3>
      <Row title="Calidad normal" sub="La mejor que da el catálogo para cada canción (Opus o AAC)">
        <span className="badge">Automática</span>
      </Row>
      <Row title="Preferir lossless" sub="FLAC real cuando esté disponible. Llegará con el resolver de Dezzy." disabled>
        <span className="badge">Pronto</span>
      </Row>
    </div>
  )
}

