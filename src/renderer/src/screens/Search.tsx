import { useEffect, useRef, useState } from 'react'
import type { MusicItem, SearchResult } from '@shared/music'
import { Card } from '../components/Card'
import { Icon } from '../components/Icon'
import { TrackList } from '../components/TrackList'
import { usePlayer } from '../store/player'
import { useUi } from '../store/ui'

function Shelf({ title, items }: { title: string; items: MusicItem[] }) {
  if (!items.length) return null
  return (
    <section className="shelf" aria-label={title}>
      <div className="shelf-head">
        <h2>{title}</h2>
      </div>
      <div className="cards">
        {items.map((item) => (
          <Card key={item.id} item={item} />
        ))}
      </div>
    </section>
  )
}

export function SearchScreen() {
  const query = useUi((s) => s.searchQuery)
  const setQuery = useUi((s) => s.setSearchQuery)
  const playTracks = usePlayer((s) => s.playTracks)
  const [result, setResult] = useState<SearchResult | null>(null)
  const [loading, setLoading] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    input.current?.focus()
  }, [])

  useEffect(() => {
    const q = query.trim()
    if (!q) {
      setResult(null)
      setLoading(false)
      return
    }
    setLoading(true)
    let cancelled = false
    const timer = setTimeout(() => {
      void window.dezzy.music.search(q).then((r) => {
        if (cancelled) return
        setResult(r)
        setLoading(false)
      })
    }, 350)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [query])

  const nothing =
    result?.ok && !result.songs.length && !result.albums.length && !result.artists.length && !result.playlists.length

  return (
    <>
      <div className="topbar">
        <label className="search-field search-input">
          <Icon name="search" />
          <input
            ref={input}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Canciones, artistas, álbumes…"
            aria-label="Buscar canciones, artistas y álbumes"
            spellCheck={false}
          />
          {query && (
            <button className="icon-btn" onClick={() => setQuery('')} aria-label="Borrar búsqueda">
              <Icon name="close" size={20} />
            </button>
          )}
        </label>
      </div>
      <div className="scroll">
        {!query.trim() && (
          <div className="empty">
            <Icon name="manage_search" size={40} />
            <b>Busca cualquier canción</b>
            <span>Escribe el nombre de una canción, un artista o un álbum.</span>
          </div>
        )}
        {loading && !result && <div className="loading-line" aria-label="Buscando" />}
        {result && !result.ok && (
          <div className="empty">
            <Icon name="cloud_off" size={40} />
            <b>La búsqueda falló</b>
            <span>{result.message}</span>
          </div>
        )}
        {result?.ok && (
          <div className={loading ? 'dim' : undefined}>
            {result.songs.length > 0 && (
              <section className="shelf" aria-label="Canciones">
                <div className="shelf-head">
                  <h2>Canciones</h2>
                </div>
                <TrackList tracks={result.songs} onPlay={(i) => playTracks(result.songs, i)} />
              </section>
            )}
            <Shelf title="Artistas" items={result.artists} />
            <Shelf title="Álbumes" items={result.albums} />
            <Shelf title="Playlists" items={result.playlists} />
            {nothing && (
              <div className="empty">
                <Icon name="search_off" size={40} />
                <b>Sin resultados</b>
                <span>Prueba con otras palabras.</span>
              </div>
            )}
          </div>
        )}
      </div>
    </>
  )
}
