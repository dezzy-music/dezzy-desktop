import { useEffect, useState, type ReactNode } from 'react'
import { Icon } from '../components/Icon'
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
  ['dots', 'Puntos'],
]

const ANIMS: [Settings['lyricsAnim'], string][] = [
  ['focus', 'Foco de luz'],
  ['fade', 'Desvanecer'],
  ['slide', 'Deslizar'],
  ['none', 'Sin animación'],
]

export function AppearancePanel() {
  const s = useSettings()
  const [allPalettes, setAllPalettes] = useState(false)
  const shown = allPalettes ? PALETTES : PALETTES.slice(0, 10)

  return (
    <div className="appearance">
      <div className="set-col">
        <h2>Apariencia</h2>
        <p className="hint">Los cambios se aplican al momento y sólo en este ordenador.</p>

        <h3 className="set-group">Tema</h3>
        <Row title="Tema oscuro" sub="El escritorio de Dezzy nace oscuro; «Seguir sistema» usa el de Windows.">
          <Segmented k="theme" label="Tema oscuro" options={[['system', 'Seguir sistema'], ['dark', 'Encendido'], ['light', 'Apagado']]} />
        </Row>
        <Switch k="pureBlack" title="Negro puro" sub="Fondos negros, ideal para pantallas OLED" disabled={s.theme === 'light'} />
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

        <h3 className="set-group">Reproductor</h3>
        <div className="set-row column">
          <div className="set-text">
            <b>Estilo de control deslizante del reproductor</b>
          </div>
          <div className="slider-picks" role="radiogroup" aria-label="Estilo de control deslizante">
            {SLIDERS.map(([v, label]) => (
              <button key={v} role="radio" aria-checked={s.slider === v} className={`slider-pick${s.slider === v ? ' on' : ''}`} onClick={() => s.set('slider', v)}>
                <span className={`mini-seek ${v}`} />
                {label}
              </button>
            ))}
          </div>
        </div>
        <Switch k="disableBlur" title="Canvas de Canciones" sub="Vídeo corto de fondo en Reproduciendo, si la canción lo tiene" soon />
        <Switch k="disableBlur" title="Canvas de Artistas" sub="Cabecera en movimiento en la página del artista" soon />
        <Switch k="disableBlur" title="Desactivar efectos de desenfoque" sub="Ayuda en ordenadores con gráficos modestos" />

        <h3 className="set-group">Letras</h3>
        <Row title="Posición del texto de las letras">
          <Segmented k="lyricsAlign" label="Posición del texto" options={[['left', 'Izquierda'], ['center', 'Centro'], ['right', 'Derecha']]} />
        </Row>
        <Row title="Estilo de animación de letras" sub="Cómo entra la línea que suena">
          <select className="select" value={s.lyricsAnim} onChange={(e) => s.set('lyricsAnim', e.target.value as Settings['lyricsAnim'])}>
            {ANIMS.map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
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
          <div className={`mini-seek ${s.slider} big`} />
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
      <Switch k="normalize" title="Fundido entre canciones" sub="Una entra mientras la otra se apaga" soon />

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
