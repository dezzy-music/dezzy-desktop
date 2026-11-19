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
    window.setTimeout(() => nameRef.current?.select(), 0)
    if (signedIn && tracks.length) void window.dezzy.playlists.mine().then(setMine)
  }, [dialog])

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

  const addTo = (p: MyPlaylist) => {
    if (busy) return
    setBusy(true)
    setError(null)
    void window.dezzy.playlists
      .add(p.id, ids)
      .then((res) => done(res, `${plural(ids.length)} añadida${ids.length === 1 ? '' : 's'} a «${p.title}»`))
      .catch(() => done({ ok: false, reason: 'error', message: 'No se pudo añadir' }, ''))
  }

  return (
    <div className="dialog-scrim" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <form className="dialog pl-dialog" role="dialog" aria-modal="true" aria-labelledby="pl-title" onSubmit={create}>
        <h2 id="pl-title">Nueva playlist</h2>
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

        {signedIn && mine && mine.length > 0 && ids.length > 0 && (
          <div className="pl-existing">
            <small>O añádelas a una playlist tuya</small>
            <div className="pl-list scroll">
              {mine.map((p) => (
                <button key={p.id} type="button" disabled={busy} onClick={() => addTo(p)}>
                  {p.thumbnail ? <img src={p.thumbnail} alt="" referrerPolicy="no-referrer" /> : <span className="pl-ph"><Icon name="queue_music" size={18} /></span>}
                  <span>{p.title}</span>
                </button>
              ))}
            </div>
          </div>
        )}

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
  )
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
