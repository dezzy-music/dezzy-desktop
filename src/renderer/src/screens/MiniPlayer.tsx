import { useEffect, useState, type CSSProperties } from 'react'
import { hiRes } from '../lib/art'
import type { MiniState } from '@shared/accounts'
import { Icon } from '../components/Icon'

// Sin importar el reproductor: esta ventana no debe crear su propio audio.
function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds || 0))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

function syncMiniTheme(): void {
  try {
    const raw = JSON.parse(localStorage.getItem('dezzy.settings') ?? '{}') as {
      interfaceTheme?: string
      theme?: string
      disableBlur?: boolean
      glassIntensity?: string
      pureBlack?: boolean
    }
    const root = document.documentElement
    root.dataset.interface = raw.interfaceTheme ?? 'normal'
    root.dataset.glassIntensity = raw.glassIntensity ?? 'pure'
    root.dataset.noblur = String(Boolean(raw.disableBlur))
    root.dataset.pureblack = String(Boolean(raw.pureBlack))
    const dark =
      raw.theme === 'light'
        ? false
        : raw.theme === 'system'
          ? window.matchMedia('(prefers-color-scheme: dark)').matches
          : true
    root.dataset.theme = dark ? 'dark' : 'light'
  } catch {
    // Sin almacenamiento: se mantiene el aspecto por defecto.
  }
}

/** Mini reproductor: barra (340×88) o tarjeta con la letra; doble clic cambia de tamaño. */
export function MiniPlayer() {
  const [s, setS] = useState<MiniState | null>(null)
  const [card, setCard] = useState(false)
  const cmd = window.dezzy.mini.command

  useEffect(() => {
    document.documentElement.classList.add('mini-root')
    syncMiniTheme()
    const onStorage = (e: StorageEvent) => {
      if (!e.key || e.key === 'dezzy.settings') syncMiniTheme()
    }
    window.addEventListener('storage', onStorage)
    const off = window.dezzy.mini.onState(setS)
    cmd('ready')
    return () => {
      window.removeEventListener('storage', onStorage)
      off()
    }
  }, [cmd])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === ' ') {
        e.preventDefault()
        cmd('toggle')
      } else if (e.key === 'Escape' || e.key.toLowerCase() === 'm') cmd('expand')
      else if (e.key === 'ArrowRight') cmd('next')
      else if (e.key === 'ArrowLeft') cmd('prev')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [cmd])

  const resize = () => {
    const next = !card
    setCard(next)
    cmd('size', next ? 'card' : 'bar')
  }

  const pct = s && s.duration ? Math.min(100, (s.position / s.duration) * 100) : 0
  const style = { '--tint': s?.tint ?? '#3a2a2b', '--pct': `${pct}%` } as CSSProperties

  return (
    <div className={`mini${card ? ' card' : ''}`} style={style} onDoubleClick={(e) => !(e.target as HTMLElement).closest('button') && resize()}>
      {s?.thumbnail && <img className="mini-bg" src={s.thumbnail} alt="" referrerPolicy="no-referrer" />}
      <div className="mini-drag" />
      {card && (
        <div className="mini-lyr" aria-live="polite">
          {s?.line ? (
            <>
              <b>{s.line}</b>
              {s.next && <span>{s.next}</span>}
            </>
          ) : (
            <span>{s ? 'Sin letra sincronizada' : ''}</span>
          )}
        </div>
      )}
      <div className="mini-row">
        <div className="mini-art">{s?.thumbnail ? <img src={hiRes(s.thumbnail, 544)} alt="" referrerPolicy="no-referrer" /> : <Icon name="music_note" />}</div>
        <div className="mini-ti">
          <b title={s?.title}>{s?.title ?? 'Dezzy'}</b>
          <span>{s?.artists ?? ''}</span>
        </div>
        <div className="mini-ctl">
          <button aria-label="Anterior" onClick={() => cmd('prev')}>
            <Icon name="skip_previous" filled />
          </button>
          <button className="pp" aria-label={s?.playing ? 'Pausar' : 'Reproducir'} onClick={() => cmd('toggle')}>
            {s?.loading ? <span className="spinner" aria-hidden="true" /> : <Icon name={s?.playing ? 'pause' : 'play_arrow'} filled />}
          </button>
          <button aria-label="Siguiente" onClick={() => cmd('next')}>
            <Icon name="skip_next" filled />
          </button>
        </div>
        <div className="mini-side">
          <button aria-label="Volver a Dezzy" title="Volver a la ventana grande (M)" onClick={() => cmd('expand')}>
            <Icon name="open_in_full" size={18} />
          </button>
          <button aria-label={s?.liked ? 'Quitar me gusta' : 'Me gusta'} className={s?.liked ? 'on' : undefined} onClick={() => cmd('like')}>
            <Icon name="favorite" filled={s?.liked} size={18} />
          </button>
        </div>
      </div>
      <div className="mini-prog" title={s ? `${formatTime(s.position)} / ${formatTime(s.duration)}` : undefined}>
        <input
          type="range"
          min={0}
          max={s?.duration || 1}
          step="any"
          value={s?.position ?? 0}
          aria-label="Posición"
          onChange={(e) => cmd('seek', Number(e.target.value))}
        />
      </div>
    </div>
  )
}
