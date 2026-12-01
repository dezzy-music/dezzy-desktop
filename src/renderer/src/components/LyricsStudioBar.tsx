import { useEffect, useState } from 'react'
import type { LyricsCandidate, LyricsResult, Track } from '@shared/music'
import { formatSyncOffset } from '../lib/lyricsStudio'
import { useSettings } from '../store/settings'
import { Icon } from './Icon'

export const LYRIC_LANGS: [string, string][] = [
  ['es', 'Español'],
  ['en', 'Inglés'],
  ['pt', 'Portugués'],
  ['fr', 'Francés'],
  ['it', 'Italiano'],
  ['de', 'Alemán'],
  ['ja', 'Japonés'],
  ['ko', 'Coreano'],
]

export function LyricsStudioPanel({
  offsetMs,
  scale,
  hasLyrics,
  translateLang,
  onOffsetChange,
  onScaleChange,
  onEdit,
  onRefetch,
  onSearchManual,
  onToggleTranslate,
  onCopy,
  onClearCache,
}: {
  offsetMs: number
  scale: number
  hasLyrics: boolean
  translateLang: string
  onOffsetChange: (nextMs: number) => void
  onScaleChange: (nextScale: number) => void
  onEdit: () => void
  onRefetch: () => void
  onSearchManual: () => void
  onToggleTranslate: () => void
  onCopy: () => void
  onClearCache: () => void
}) {
  const align = useSettings((s) => s.lyricsAlign)
  const lyricsBlur = useSettings((s) => s.lyricsBlur)
  const lyricsRomanize = useSettings((s) => s.lyricsRomanize)
  const setSetting = useSettings((s) => s.set)

  return (
    <div className="ly-studio" role="region" aria-label="Estudio de letras">
      <div className="ly-studio-grid">
        <button type="button" className="ly-studio-tile" onClick={onEdit}>
          <span className="ly-studio-ico">
            <Icon name="edit" size={18} />
          </span>
          <span>
            <b>Editar letra</b>
            <small>Texto y tiempos</small>
          </span>
        </button>
        <button type="button" className="ly-studio-tile" onClick={onRefetch}>
          <span className="ly-studio-ico">
            <Icon name="cached" size={18} />
          </span>
          <span>
            <b>Rebuscar letra</b>
            <small>Nueva descarga</small>
          </span>
        </button>
        <button type="button" className="ly-studio-tile" onClick={onSearchManual}>
          <span className="ly-studio-ico">
            <Icon name="search" size={18} />
          </span>
          <span>
            <b>Buscar manual</b>
            <small>Título o artista</small>
          </span>
        </button>
        <button type="button" className={`ly-studio-tile${translateLang ? ' accent' : ''}`} onClick={onToggleTranslate}>
          <span className="ly-studio-ico">
            <Icon name="auto_awesome" size={18} />
          </span>
          <span>
            <b>Traducir con IA</b>
            <small>{translateLang ? `Activa · ${translateLang.toUpperCase()}` : 'Elegir idioma'}</small>
          </span>
        </button>
      </div>

      <div className="ly-studio-row">
        <div className="ly-studio-block">
          <span className="ly-studio-label">Sincronía en vivo</span>
          <div className="ly-sync-bar">
            <button type="button" onClick={() => onOffsetChange(offsetMs - 500)}>
              -0.5s
            </button>
            <button type="button" onClick={() => onOffsetChange(offsetMs - 100)}>
              -0.1s
            </button>
            <button
              type="button"
              className="ly-sync-val"
              title="Restablecer a 0.0s"
              onClick={() => onOffsetChange(0)}
            >
              {formatSyncOffset(offsetMs)}
            </button>
            <button type="button" onClick={() => onOffsetChange(offsetMs + 100)}>
              +0.1s
            </button>
            <button type="button" onClick={() => onOffsetChange(offsetMs + 500)}>
              +0.5s
            </button>
          </div>
        </div>

        <div className="ly-studio-block">
          <span className="ly-studio-label">Vista y lectura</span>
          <div className="ly-view-bars">
            <div className="ly-seg">
              <button type="button" onClick={() => onScaleChange(Math.max(0.7, scale - 0.1))}>
                A-
              </button>
              <button type="button" className="on" title="Restablecer tamaño" onClick={() => onScaleChange(1)}>
                {Math.round(scale * 100)}%
              </button>
              <button type="button" onClick={() => onScaleChange(Math.min(1.6, scale + 0.1))}>
                A+
              </button>
            </div>
            <div className="ly-seg">
              {(
                [
                  ['left', 'Izq'],
                  ['center', 'Centro'],
                  ['right', 'Der'],
                ] as const
              ).map(([pos, label]) => (
                <button
                  key={pos}
                  type="button"
                  className={align === pos ? 'on' : undefined}
                  onClick={() => setSetting('lyricsAlign', pos)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="ly-studio-pills">
        <button
          type="button"
          className={`chip${lyricsBlur ? ' on' : ''}`}
          aria-pressed={lyricsBlur}
          onClick={() => setSetting('lyricsBlur', !lyricsBlur)}
        >
          <Icon name="tune" size={15} />
          Desenfoque
        </button>
        <button
          type="button"
          className={`chip${lyricsRomanize ? ' on' : ''}`}
          aria-pressed={lyricsRomanize}
          onClick={() => setSetting('lyricsRomanize', !lyricsRomanize)}
        >
          <Icon name="language" size={15} />
          Romanizar
        </button>
        {hasLyrics && (
          <button type="button" className="chip" onClick={onCopy}>
            <Icon name="content_copy" size={15} />
            Copiar
          </button>
        )}
        <button type="button" className="chip danger" onClick={onClearCache}>
          <Icon name="delete" size={15} />
          Limpiar caché
        </button>
      </div>
    </div>
  )
}

export function EditLyricsDialog({
  title,
  initialText,
  onSave,
  onClose,
}: {
  title: string
  initialText: string
  onSave: (text: string) => void
  onClose: () => void
}) {
  const [text, setText] = useState(initialText)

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

  return (
    <div className="dialog-scrim" onClick={onClose}>
      <div className="dialog ly-modal" role="dialog" aria-label="Editar letra" onClick={(e) => e.stopPropagation()}>
        <h2>Editar letra · {title}</h2>
        <p className="hint" style={{ margin: '0 0 10px' }}>
          Puedes usar marcas LRC (`[01:12.40] texto`) para letra sincronizada o texto plano.
        </p>
        <textarea
          className="ly-edit-area"
          value={text}
          onChange={(e) => setText(e.target.value)}
          spellCheck={false}
          placeholder="[00:12.50] Primera línea..."
        />
        <footer className="ly-modal-foot">
          <button type="button" className="btn text" onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            className="btn filled"
            onClick={() => {
              onSave(text)
              onClose()
            }}
          >
            Guardar letra
          </button>
        </footer>
      </div>
    </div>
  )
}

export function SearchLyricsDialog({
  track,
  onPick,
  onClose,
}: {
  track: Track
  onPick: (result: Extract<LyricsResult, { ok: true }>) => void
  onClose: () => void
}) {
  const [title, setTitle] = useState(track.title)
  const [artist, setArtist] = useState(track.artists.split(',')[0]?.trim() ?? '')
  const [loading, setLoading] = useState(false)
  const [candidates, setCandidates] = useState<LyricsCandidate[]>([])
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [searched, setSearched] = useState(false)

  const runSearch = () => {
    if (!title.trim()) return
    setLoading(true)
    setSearched(true)
    void window.dezzy.music
      .searchLyrics({
        videoId: track.videoId,
        title: title.trim(),
        artist: artist.trim(),
        album: track.album,
        duration: track.duration,
      })
      .then((list) => setCandidates(list ?? []))
      .catch(() => setCandidates([]))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    runSearch()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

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

  return (
    <div className="dialog-scrim" onClick={onClose}>
      <div className="dialog ly-modal" role="dialog" aria-label="Buscar letra manualmente" onClick={(e) => e.stopPropagation()}>
        <h2>Buscar letra manual</h2>
        <form
          className="ly-search-form"
          onSubmit={(e) => {
            e.preventDefault()
            runSearch()
          }}
        >
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Título de la canción" aria-label="Título" />
          <input value={artist} onChange={(e) => setArtist(e.target.value)} placeholder="Artista" aria-label="Artista" />
          <button type="submit" className="btn filled" disabled={loading || !title.trim()}>
            <Icon name="search" size={18} />
            Buscar
          </button>
        </form>

        <div className="ly-cand-list scroll">
          {loading && <p className="hint">Buscando en LRCLIB, SimpMusic, BetterLyrics y KuGou…</p>}
          {!loading && searched && candidates.length === 0 && (
            <p className="hint">No se encontraron letras con ese título y artista.</p>
          )}
          {candidates.map((c) => {
            const expanded = expandedId === c.id
            return (
              <div key={c.id} className="ly-cand">
                <button
                  type="button"
                  className="ly-cand-main"
                  onClick={() => {
                    onPick({ ok: true, synced: c.synced, plain: c.plain, source: c.provider })
                    onClose()
                  }}
                >
                  <div className="ly-cand-head">
                    <b>{c.title}</b>
                    <span className={`pill${c.synced ? ' on' : ''}`}>
                      {c.provider} · {c.synced ? 'Sincronizada' : 'Texto'}
                    </span>
                  </div>
                  <small>{c.artist}</small>
                  <p className={expanded ? 'open' : undefined}>{c.preview}</p>
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={expanded ? 'Contraer vista previa' : 'Expandir vista previa'}
                  onClick={() => setExpandedId(expanded ? null : c.id)}
                >
                  <Icon name={expanded ? 'expand_less' : 'expand_more'} size={20} />
                </button>
              </div>
            )
          })}
        </div>

        <footer className="ly-modal-foot">
          <button type="button" className="btn text" onClick={onClose}>
            Cerrar
          </button>
        </footer>
      </div>
    </div>
  )
}
