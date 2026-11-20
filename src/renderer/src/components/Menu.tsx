import { createPortal } from 'react-dom'
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import type { Track } from '@shared/music'
import { openArtistByName } from '../lib/open'
import { useAccounts } from '../store/accounts'
import { openMini } from '../lib/miniBridge'
import { usePlayer, currentTrack } from '../store/player'
import { useUi } from '../store/ui'
import { Icon } from './Icon'

export interface MenuItem {
  label: string
  icon: string
  onClick(): void
  disabled?: boolean
  /** Raya fina encima de esta opción. */
  sep?: boolean
  /** Submenú que se abre a la derecha (p. ej. tus playlists). */
  sub?: () => Promise<MenuItem[]>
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
    // En el body: el cristal (backdrop-filter) de los paneles encerraría un position: fixed.
    node: state ? createPortal(<FloatingMenu {...state} onClose={() => setState(null)} />, document.body) : null,
  }
}

function FloatingMenu({ x, y, items, onClose }: MenuState & { onClose(): void }) {
  const ref = useRef<HTMLDivElement>(null)
  const subRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: x, top: y })
  const [sub, setSub] = useState<{ index: number; left: number; top: number; items: MenuItem[] | null } | null>(null)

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

  // El submenú se coloca a la derecha (o a la izquierda si no cabe) sin salirse de la ventana.
  useLayoutEffect(() => {
    const el = subRef.current
    if (!el || !sub) return
    const { width, height } = el.getBoundingClientRect()
    const menu = ref.current!.getBoundingClientRect()
    const left = sub.left + width > window.innerWidth - 8 ? Math.max(8, menu.left - width + 4) : sub.left
    const top = Math.max(8, Math.min(sub.top, window.innerHeight - height - 8))
    if (left !== sub.left || top !== sub.top) setSub({ ...sub, left, top })
  }, [sub])

  useEffect(() => {
    const close = (e: Event) => {
      if (e instanceof MouseEvent && (ref.current?.contains(e.target as Node) || subRef.current?.contains(e.target as Node))) return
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

  const openSub = (index: number, button: HTMLElement) => {
    const item = items[index]
    if (!item.sub) return setSub(null)
    if (sub?.index === index) return
    const r = button.getBoundingClientRect()
    setSub({ index, left: r.right - 4, top: r.top - 4, items: null })
    void item.sub().then((list) => setSub((cur) => (cur?.index === index ? { ...cur, items: list } : cur)))
  }

  const row = (item: MenuItem, i: number, onPick: () => void, onEnter?: (b: HTMLElement) => void) => (
    <div key={`${item.label}-${i}`} role="none">
      {item.sep && i > 0 && <div className="ctx-sep" role="separator" />}
      <button
        role="menuitem"
        disabled={item.disabled}
        aria-haspopup={item.sub ? 'menu' : undefined}
        aria-expanded={item.sub ? sub?.index === i : undefined}
        className={item.sub && sub?.index === i ? 'open' : undefined}
        onMouseEnter={(e) => onEnter?.(e.currentTarget)}
        onKeyDown={(e) => item.sub && e.key === 'ArrowRight' && onEnter?.(e.currentTarget)}
        onClick={onPick}
      >
        <Icon name={item.icon} size={20} />
        <span className="ctx-label">{item.label}</span>
        {item.sub && <Icon name="chevron_right" size={20} className="ctx-more" />}
      </button>
    </div>
  )

  return (
    <>
      <div ref={ref} className="ctx-menu" role="menu" style={pos}>
        {items.map((item, i) =>
          row(
            item,
            i,
            (() => {
              if (item.sub) return
              onClose()
              item.onClick()
            }),
            (b) => openSub(i, b),
          ),
        )}
      </div>
      {sub && (
        <div ref={subRef} className="ctx-menu ctx-sub" role="menu" style={{ left: sub.left, top: sub.top }}>
          {sub.items === null ? (
            <div className="ctx-loading">Cargando…</div>
          ) : (
            sub.items.map((item, i) =>
              row(item, i, () => {
                onClose()
                item.onClick()
              }),
            )
          )}
        </div>
      )}
    </>
  )
}

/** Tus playlists para el submenú «Añadir a playlist»: crear una nueva o añadir directamente. */
async function playlistSub(track: Track): Promise<MenuItem[]> {
  const ui = useUi.getState()
  const create: MenuItem = { label: 'Nueva playlist…', icon: 'add', onClick: () => ui.openPlaylistDialog([track], null, '', true) }
  if (!useAccounts.getState().accounts.youtube || !track.videoId) return [create]
  const mine = await window.dezzy.playlists.mine().catch(() => [])
  return [
    create,
    ...mine.map((p, i) => ({
      label: p.title,
      icon: 'queue_music',
      sep: i === 0,
      onClick: () =>
        void window.dezzy.playlists
          .add(p.id, [track.videoId!])
          .then((res) => ui.showToast(res.ok ? `Añadida a «${p.title}»` : res.message))
          .catch(() => ui.showToast('No se pudo añadir')),
    })),
  ]
}

/** Acciones de una canción, las mismas en toda la app. */
export function trackMenu(track: Track, extra: MenuItem[] = []): MenuItem[] {
  const p = usePlayer.getState()
  return [
    { label: 'Reproducir a continuación', icon: 'playlist_play', onClick: () => p.playNext(track) },
    { label: 'Añadir a la cola', icon: 'queue_music', onClick: () => p.addToQueue(track) },
    { label: 'Iniciar radio', icon: 'radio', onClick: () => p.playRadio(track), disabled: !track.videoId, sep: true },
    { label: 'Ir al artista', icon: 'person', onClick: () => openArtistByName(track.artists), disabled: !track.artists },
    {
      label: 'Añadir a playlist',
      icon: 'playlist_add',
      onClick: () => useUi.getState().openPlaylistDialog([track]),
      disabled: !track.videoId,
      sep: true,
      sub: () => playlistSub(track),
    },
    {
      label: 'Descargar',
      icon: 'download',
      onClick: () => {
        void window.dezzy.downloads.add([track])
        useUi.getState().showToast(`«${track.title}» a descargas`)
      },
      disabled: !track.videoId,
    },
    ...extra.map((item, i) => (i === 0 ? { ...item, sep: true } : item)),
  ]
}

/** Opciones del temporizador para un submenú. */
export async function sleepItems(): Promise<MenuItem[]> {
  const p = usePlayer.getState()
  const items: MenuItem[] = [15, 30, 45, 60].map((m) => ({ label: `${m} minutos`, icon: 'timer', onClick: () => p.setSleep(m) }))
  items.push({ label: 'Al acabar la canción', icon: 'music_note', onClick: () => p.setSleep('end') })
  if (p.sleep) items.push({ label: 'Desactivar', icon: 'timer_off', sep: true, onClick: () => p.setSleep(null) })
  return items
}

/** Lo que tiene Dezzy y Spotify no, juntado en un menú para no llenar las barras de iconos. */
export function playerToolsMenu(options: { fullscreen?: boolean } = {}): MenuItem[] {
  const ui = useUi.getState()
  const p = usePlayer.getState()
  const none = !currentTrack(p)
  const left = p.sleep?.at ? Math.max(1, Math.round((p.sleep.at - Date.now()) / 60_000)) : null
  const items: MenuItem[] = [
    { label: 'Mini reproductor', icon: 'picture_in_picture_alt', onClick: () => void openMini() },
  ]
  if (options.fullscreen !== false)
    items.push({ label: 'Pantalla completa', icon: 'open_in_full', disabled: none, onClick: () => ui.setNowPlaying(true) })
  items.push(
    { label: 'Visualizador', icon: 'auto_awesome', disabled: none, onClick: () => ui.setVisualizer(true) },
    {
      label: p.sleep ? `Temporizador · ${left ? `${left} min` : 'al acabar'}` : 'Temporizador',
      icon: 'bedtime',
      sep: true,
      onClick: () => {},
      sub: sleepItems,
    },
    { label: 'Compartir canción', icon: 'share', disabled: none, onClick: () => ui.openShare('song') },
  )
  return items
}
