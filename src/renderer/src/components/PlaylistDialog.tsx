import { createPortal } from 'react-dom'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { MyPlaylist, PlaylistPrivacy, PlaylistResult } from '@shared/sections'
import { useAccounts } from '../store/accounts'
import { useUi } from '../store/ui'
import { Icon } from './Icon'

const PRIVACY: [PlaylistPrivacy, string, string][] = [
  ['PRIVATE', 'Privada', 'lock'],
  ['UNLISTED', 'Con enlace', 'link'],
  ['PUBLIC', 'Pública', 'public'],
]

const plural = (n: number): string => (n === 1 ? '1 canción' : `${n} canciones`)

/** «Nueva playlist» y «Añadir a playlist»: se crea en la cuenta vinculada desde el móvil. */
export function PlaylistDialog() {
  const dialog = useUi((s) => s.playlistDialog)
  const close = useUi((s) => s.closePlaylistDialog)
  const showToast = useUi((s) => s.showToast)
  const openSettings = useUi((s) => s.openSettings)
  const signedIn = useAccounts((s) => Boolean(s.accounts.youtube))
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [privacy, setPrivacy] = useState<PlaylistPrivacy>('PRIVATE')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [mine, setMine] = useState<MyPlaylist[] | null>(null)
  const [creating, setCreating] = useState(true)
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  const nameRef = useRef<HTMLInputElement>(null)

  const tracks = dialog?.tracks ?? []
  const ids = tracks.map((t) => t.videoId).filter((id): id is string => Boolean(id))
  const covers = tracks.map((t) => t.thumbnail).filter(Boolean).slice(0, 4) as string[]

  useEffect(() => {
    if (!dialog) return
    setName(dialog.name)
    setDescription('')
    setPrivacy('PRIVATE')
    setError(null)
    setBusy(false)
    setMine(null)
    setQuery('')
    setPicked([])
    // Con canciones y cuenta, primero se elige entre tus playlists; si no tienes ninguna, directo a crear.
    const pick = !dialog.create && signedIn && dialog.tracks.length > 0
    setCreating(!pick)
    if (signedIn && dialog.tracks.length)
      void window.dezzy.playlists
        .mine()
        .then((list) => {
          setMine(list)
          if (!list.length) setCreating(true)
        })
        .catch(() => setCreating(true))
  }, [dialog])

  useEffect(() => {
    if (creating) window.setTimeout(() => nameRef.current?.select(), 0)
  }, [creating, dialog])

  useEffect(() => {
    if (!dialog) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        close()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [dialog, close])

  if (!dialog) return null

  const done = (res: PlaylistResult, okText: string) => {
    setBusy(false)
    if (res.ok) {
      showToast(okText)
      close()
    } else setError(res.message)
  }

  const create = (e?: FormEvent) => {
    e?.preventDefault()
    const title = name.trim()
    if (!title || busy || !signedIn) return
    setBusy(true)
    setError(null)
    void window.dezzy.playlists
      .create(title, ids, privacy, description.trim())
      .then((res) => done(res, `Playlist «${title}» creada`))
      .catch(() => done({ ok: false, reason: 'error', message: 'No se pudo crear la playlist' }, ''))
  }

  const toggle = (id: string) => setPicked((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]))

  // «Hecho»: añade a cada playlist marcada, una tras otra.
  const addPicked = async () => {
    const targets = (mine ?? []).filter((p) => picked.includes(p.id))
    if (busy || !targets.length) return
    setBusy(true)
    setError(null)
    for (const p of targets) {
      const res = await window.dezzy.playlists.add(p.id, ids).catch(() => ({ ok: false as const, reason: 'error', message: 'No se pudo añadir' }))
      if (!res.ok) return done(res as PlaylistResult, '')
    }
    const what = ids.length === 1 ? 'Añadida' : `${plural(ids.length)} añadidas`
    done({ ok: true } as PlaylistResult, targets.length === 1 ? `${what} a «${targets[0].title}»` : `${what} a ${targets.length} playlists`)
  }

  const q = query.trim().toLowerCase()
  const shown = (mine ?? []).filter((p) => !q || p.title.toLowerCase().includes(q))

  if (!creating)
    return createPortal(
      <div className="dialog-scrim" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && close()}>
        <div className="dialog pl-dialog pl-pick" role="dialog" aria-modal="true" aria-labelledby="pl-title">
          <header className="pl-head">
            <h2 id="pl-title">Añadir a playlist</h2>
            <button type="button" className="icon-btn" aria-label="Cerrar" onClick={close}>
              <Icon name="close" />
            </button>
          </header>
          <label className="pl-search">
            <Icon name="search" size={20} />
            <input autoFocus placeholder="Buscar una playlist" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <div className="pl-rows scroll">
            <button type="button" className="pl-row" onClick={() => setCreating(true)}>
              <span className="pl-ph">
                <Icon name="add" size={22} />
              </span>
              <span className="pl-name">Nueva playlist</span>
            </button>
            {mine === null && <p className="pl-loading">Cargando tus playlists…</p>}
            {shown.map((p) => {
              const on = picked.includes(p.id)
              return (
                <button key={p.id} type="button" className="pl-row" role="checkbox" aria-checked={on} disabled={busy} onClick={() => toggle(p.id)}>
                  {p.thumbnail ? <img src={p.thumbnail} alt="" referrerPolicy="no-referrer" /> : <span className="pl-ph"><Icon name="queue_music" size={20} /></span>}
                  <span className="pl-name">{p.title}</span>
                  <span className={`pl-check${on ? ' on' : ''}`}>{on && <Icon name="check" size={16} />}</span>
                </button>
              )
            })}
            {mine !== null && q && !shown.length && <p className="pl-loading">Ninguna playlist se llama así</p>}
          </div>
          {error && <p className="error-text pl-error">{error}</p>}
          <footer>
            <button type="button" className="btn text" onClick={close}>
              Cancelar
            </button>
            <button type="button" className="btn filled" disabled={!picked.length || busy} onClick={() => void addPicked()}>
              {busy ? 'Añadiendo…' : 'Hecho'}
            </button>
          </footer>
        </div>
      </div>
    , document.body)

  return createPortal(
    <div className="dialog-scrim" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <form className="dialog pl-dialog" role="dialog" aria-modal="true" aria-labelledby="pl-title" onSubmit={create}>
        <header className="pl-head">
          {signedIn && tracks.length > 0 && mine !== null && mine.length > 0 && (
            <button type="button" className="icon-btn" aria-label="Volver a tus playlists" onClick={() => setCreating(false)}>
              <Icon name="arrow_back" />
            </button>
          )}
          <h2 id="pl-title">Nueva playlist</h2>
          <button type="button" className="icon-btn" aria-label="Cerrar" onClick={close}>
            <Icon name="close" />
          </button>
        </header>
        <p className="hint">{dialog.hint ?? (tracks.length ? `Con ${plural(tracks.length)}` : 'Vacía; podrás añadir canciones después')}</p>

        {!signedIn && (
          <div className="pl-warn">
            <Icon name="phonelink" />
            <span className="grow">Vincula tu móvil para crear playlists en tu biblioteca.</span>
            <button
              type="button"
              className="btn tonal"
              onClick={() => {
                close()
                openSettings('link')
              }}
            >
              Vincular
            </button>
          </div>
        )}

        <div className="pl-body">
          <div className={`pl-cover n${covers.length}`} aria-hidden="true">
            {covers.length ? covers.map((src, i) => <img key={i} src={src} alt="" referrerPolicy="no-referrer" />) : <Icon name="queue_music" size={44} />}
          </div>
          <div className="pl-fields">
            <label className="pl-field">
              <span>Nombre</span>
              <input ref={nameRef} value={name} maxLength={150} onChange={(e) => setName(e.target.value)} required aria-required="true" />
            </label>
            <label className="pl-field">
              <span>Descripción (opcional)</span>
              <input value={description} maxLength={5000} onChange={(e) => setDescription(e.target.value)} />
            </label>
            <div className="segmented" role="radiogroup" aria-label="Privacidad">
              {PRIVACY.map(([v, label, icon]) => (
                <button key={v} type="button" role="radio" aria-checked={privacy === v} className={privacy === v ? 'on' : undefined} onClick={() => setPrivacy(v)}>
                  <Icon name={icon} size={18} /> {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {error && <p className="error-text pl-error">{error}</p>}

        <footer>
          <button type="button" className="btn text" onClick={close}>
            Cancelar
          </button>
          <button type="submit" className="btn filled" disabled={!name.trim() || busy || !signedIn}>
            {busy ? 'Creando…' : 'Crear'}
          </button>
        </footer>
      </form>
    </div>
  , document.body)
}

/** Aviso breve abajo en el centro. */
export function Toast() {
  const toast = useUi((s) => s.toast)
  if (!toast) return null
  return (
    <div className="toast" role="status" key={toast.id}>
      {toast.text}
    </div>
  )
}
