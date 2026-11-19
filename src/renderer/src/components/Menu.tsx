import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import type { Track } from '@shared/music'
import { openArtistByName } from '../lib/open'
import { usePlayer } from '../store/player'
import { useUi } from '../store/ui'
import { Icon } from './Icon'

export interface MenuItem {
  label: string
  icon: string
  onClick(): void
  disabled?: boolean
}

interface MenuState {
  x: number
  y: number
  items: MenuItem[]
}

/** Menú contextual flotante; se cierra con clic fuera, Esc, scroll o al elegir. */
export function useMenu(): { open(e: ReactMouseEvent, items: MenuItem[]): void; node: ReactNode } {
  const [state, setState] = useState<MenuState | null>(null)
  return {
    open(e, items) {
      e.preventDefault()
      e.stopPropagation()
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
      // Con el botón ⋮ (clic normal) el menú sale bajo el botón; con clic derecho, en el puntero.
      const fromButton = e.type === 'click'
      setState({ x: fromButton ? r.right : e.clientX, y: fromButton ? r.bottom + 4 : e.clientY, items })
    },
    node: state ? <FloatingMenu {...state} onClose={() => setState(null)} /> : null,
  }
}

function FloatingMenu({ x, y, items, onClose }: MenuState & { onClose(): void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: x, top: y })

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const { width, height } = el.getBoundingClientRect()
    setPos({
      left: Math.max(8, Math.min(x, window.innerWidth - width - 8)),
      top: Math.max(8, Math.min(y, window.innerHeight - height - 8)),
    })
    el.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
  }, [x, y])

  useEffect(() => {
    const close = (e: Event) => {
      if (e instanceof MouseEvent && ref.current?.contains(e.target as Node)) return
      onClose()
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('mousedown', close, true)
    window.addEventListener('wheel', close, true)
    window.addEventListener('blur', close)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', close, true)
      window.removeEventListener('wheel', close, true)
      window.removeEventListener('blur', close)
      window.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  return (
    <div ref={ref} className="ctx-menu" role="menu" style={pos}>
      {items.map((item) => (
        <button
          key={item.label}
          role="menuitem"
          disabled={item.disabled}
          onClick={() => {
            onClose()
            item.onClick()
          }}
        >
          <Icon name={item.icon} size={20} />
          {item.label}
        </button>
      ))}
    </div>
  )
}

/** Acciones de una canción, las mismas en toda la app. */
export function trackMenu(track: Track, extra: MenuItem[] = []): MenuItem[] {
  const p = usePlayer.getState()
  return [
    { label: 'Reproducir a continuación', icon: 'playlist_play', onClick: () => p.playNext(track) },
    { label: 'Añadir a la cola', icon: 'queue_music', onClick: () => p.addToQueue(track) },
    { label: 'Iniciar radio', icon: 'radio', onClick: () => p.playRadio(track), disabled: !track.videoId },
    { label: 'Ir al artista', icon: 'person', onClick: () => openArtistByName(track.artists), disabled: !track.artists },
    { label: 'Añadir a playlist…', icon: 'playlist_add', onClick: () => useUi.getState().openPlaylistDialog([track]), disabled: !track.videoId },
    {
      label: 'Descargar',
      icon: 'download',
      onClick: () => {
        void window.dezzy.downloads.add([track])
        useUi.getState().showToast(`«${track.title}» a descargas`)
      },
      disabled: !track.videoId,
    },
    ...extra,
  ]
}
