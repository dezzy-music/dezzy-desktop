import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Track } from '@shared/music'
import { CHART_GENRES, COUNTRIES, GLOBAL, countryName, type ChartGenre, type GenreShare, type MapListener } from '@shared/sections'
import { Avatar } from '../components/Brand'
import { defaultCountry, useTopChart } from '../components/Charts'
import { Icon } from '../components/Icon'
import { Flag, StateBox, Thumb, timeAgo } from '../components/Section'
import { MAP_H, MAP_W, landDots, project } from '../lib/worldLand'
import { SOCIAL_ENABLED } from '@shared/features'
import { usePlayer } from '../store/player'
import { useUi } from '../store/ui'

type Filter = 'all' | 'countries' | 'people' | 'songs'
type Selection = { kind: 'country'; code: string } | { kind: 'person'; pubkey: string } | null

const ALL_FILTERS: { id: Filter; label: string; icon: string }[] = [
  { id: 'all', label: 'Todo', icon: 'layers' },
  { id: 'countries', label: 'Países', icon: 'flag' },
  { id: 'people', label: 'Personas', icon: 'group' },
  { id: 'songs', label: 'Canciones', icon: 'music_note' },
]
/** «Personas» y «Canciones» salen de quién escucha qué en la red social: ocultas con ella. */
const FILTERS = SOCIAL_ENABLED ? ALL_FILTERS : []

/** Países cuyo #1 del género se ve en el mapa sin tener que tocarlos. */
const PIN_COUNTRIES = ['US', 'MX', 'BR', 'GB', 'ES', 'DE', 'FR', 'JP', 'KR', 'AR', 'CO', 'IN', 'AU', 'CA']
/** Con el mapa alejado sólo se etiquetan países lejanos entre sí, para que no se pisen. */
const SPREAD_COUNTRIES = new Set(['US', 'BR', 'GB', 'JP', 'IN', 'AU'])

interface View {
  scale: number
  tx: number
  ty: number
}

export function MapScreen() {
  const mapFocus = useUi((s) => s.mapFocus)
  const [filter, setFilter] = useState<Filter>('all')
  const [genre, setGenre] = useState<ChartGenre>('all')
  const [world, setWorld] = useState(false)
  const [genreOpen, setGenreOpen] = useState(false)
  const [tops, setTops] = useState<Record<string, Track>>({})
  const [query, setQuery] = useState('')
  const [selection, setSelection] = useState<Selection>({ kind: 'country', code: mapFocus ?? defaultCountry() })
  const [listeners, setListeners] = useState<MapListener[]>([])
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [view, setView] = useState<View | null>(null)
  const [dragging, setDragging] = useState(false)
  const wrap = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null)

  // Si llegamos desde Rankings, se abre ese país.
  useEffect(() => {
    if (mapFocus) {
      setSelection({ kind: 'country', code: mapFocus })
      useUi.setState({ mapFocus: null })
    }
  }, [mapFocus])

  // Quién comparte lo que escucha en la red P2P (zona aproximada).
  useEffect(() => {
    if (!SOCIAL_ENABLED) return
    const load = () => void window.dezzy.charts.mapListeners().then(setListeners)
    load()
    const timer = setInterval(load, 60_000)
    return () => clearInterval(timer)
  }, [])

  // #1 del género en los países grandes (para las etiquetas del mapa).
  useEffect(() => {
    setTops({})
    if (genre === 'all') return
    let alive = true
    for (const code of PIN_COUNTRIES.filter((c) => COUNTRIES.some((x) => x.code === c))) {
      void window.dezzy.charts.genre(code, genre).then((r) => {
        const first = r.ok ? r.entries[0]?.track : undefined
        if (alive && first) setTops((t) => ({ ...t, [code]: first }))
      })
    }
    return () => {
      alive = false
    }
  }, [genre])

  useLayoutEffect(() => {
    const el = wrap.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => setSize({ w: entry.contentRect.width, h: entry.contentRect.height }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const fit = useMemo(() => (size.w && size.h ? Math.min(size.w / MAP_W, size.h / MAP_H) : 1), [size])
  const fitted = useCallback((): View => ({ scale: fit, tx: (size.w - MAP_W * fit) / 2, ty: (size.h - MAP_H * fit) / 2 }), [fit, size])

  useEffect(() => {
    if (size.w && size.h) setView((v) => v ?? fitted())
  }, [size, fitted])

  const clamp = useCallback(
    (v: View): View => {
      const scale = Math.min(Math.max(v.scale, fit), fit * 8)
      const w = MAP_W * scale
      const h = MAP_H * scale
      const tx = w <= size.w ? (size.w - w) / 2 : Math.min(0, Math.max(size.w - w, v.tx))
      const ty = h <= size.h ? (size.h - h) / 2 : Math.min(0, Math.max(size.h - h, v.ty))
      return { scale, tx, ty }
    },
    [fit, size],
  )

  const zoomAt = useCallback(
    (factor: number, cx = size.w / 2, cy = size.h / 2) => {
      setView((v) => {
        if (!v) return v
        const scale = Math.min(Math.max(v.scale * factor, fit), fit * 8)
        const k = scale / v.scale
        return clamp({ scale, tx: cx - (cx - v.tx) * k, ty: cy - (cy - v.ty) * k })
      })
    },
    [clamp, fit, size],
  )

  const centerOn = useCallback(
    (lat: number, lng: number) => {
      const p = project(lat, lng)
      setView((v) => {
        const scale = Math.max(v?.scale ?? fit, fit * 2)
        return clamp({ scale, tx: size.w / 2 - p.x * scale, ty: size.h / 2 - p.y * scale })
      })
    },
    [clamp, fit, size],
  )

  const selectedCountry = selection?.kind === 'country' ? COUNTRIES.find((c) => c.code === selection.code) ?? null : null

  // Puntos de tierra y el brillo del país elegido.
  useEffect(() => {
    const c = canvas.current
    if (!c || !view || !size.w) return
    const dpr = window.devicePixelRatio || 1
    c.width = Math.round(size.w * dpr)
    c.height = Math.round(size.h * dpr)
    const ctx = c.getContext('2d')
    if (!ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, size.w, size.h)
    if (selectedCountry) {
      const p = project(selectedCountry.lat, selectedCountry.lng)
      const x = p.x * view.scale + view.tx
      const y = p.y * view.scale + view.ty
      const r = 70 * view.scale
      const g = ctx.createRadialGradient(x, y, 0, x, y, r)
      g.addColorStop(0, 'rgba(255,178,185,0.35)')
      g.addColorStop(1, 'rgba(255,178,185,0)')
      ctx.fillStyle = g
      ctx.fillRect(x - r, y - r, r * 2, r * 2)
    }
    ctx.fillStyle = 'rgba(138,107,110,0.6)'
    const radius = Math.max(0.9, 1.5 * view.scale)
    ctx.beginPath()
    for (const d of landDots()) {
      const x = d.x * view.scale + view.tx
      const y = d.y * view.scale + view.ty
      if (x < -4 || y < -4 || x > size.w + 4 || y > size.h + 4) continue
      ctx.moveTo(x + radius, y)
      ctx.arc(x, y, radius, 0, Math.PI * 2)
    }
    ctx.fill()
  }, [view, size, selectedCountry])

  const toScreen = (lat: number, lng: number) => {
    const p = project(lat, lng)
    return { left: p.x * (view?.scale ?? 1) + (view?.tx ?? 0), top: p.y * (view?.scale ?? 1) + (view?.ty ?? 0) }
  }

  const zoomedIn = view ? view.scale > fit * 1.6 : false
  const showCountries = filter === 'all' || filter === 'countries'
  const people = filter === 'all' || filter === 'people' || filter === 'songs' ? listeners.filter((l) => filter !== 'songs' || l.track) : []

  const q = query.trim().toLowerCase()
  const results = q
    ? [
        ...COUNTRIES.filter((c) => c.name.toLowerCase().includes(q)).map((c) => ({ kind: 'country' as const, c })),
        ...listeners
          .filter((l) => `${l.name ?? ''} ${l.track?.title ?? ''} ${l.track?.artists ?? ''}`.toLowerCase().includes(q))
          .map((l) => ({ kind: 'person' as const, l })),
      ].slice(0, 12)
    : []

  const person = selection?.kind === 'person' ? listeners.find((l) => l.pubkey === selection.pubkey) ?? null : null

  return (
    <>
      <div className="mapview map-a">
        <div
          ref={wrap}
          className={`mapcanvas${dragging ? ' dragging' : ''}`}
          onWheel={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            zoomAt(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX - r.left, e.clientY - r.top)
          }}
          onPointerDown={(e) => {
            if ((e.target as HTMLElement).closest('button, input, .map-results')) return
            drag.current = { x: e.clientX, y: e.clientY, moved: false }
            e.currentTarget.setPointerCapture(e.pointerId)
          }}
          onPointerMove={(e) => {
            const d = drag.current
            if (!d) return
            const dx = e.clientX - d.x
            const dy = e.clientY - d.y
            if (!d.moved && Math.abs(dx) + Math.abs(dy) < 3) return
            d.moved = true
            setDragging(true)
            d.x = e.clientX
            d.y = e.clientY
            setView((v) => (v ? clamp({ ...v, tx: v.tx + dx, ty: v.ty + dy }) : v))
          }}
          onPointerUp={() => {
            drag.current = null
            setDragging(false)
          }}
        >
          <canvas ref={canvas} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} aria-hidden="true" />

          {view &&
            showCountries &&
            COUNTRIES.map((c) => {
              const sel = selectedCountry?.code === c.code
              const top = sel || zoomedIn || (size.w >= 820 && SPREAD_COUNTRIES.has(c.code)) ? tops[c.code] : undefined
              return (
                <button
                  key={c.code}
                  className={`pin${sel ? ' sel' : ''}`}
                  style={toScreen(c.lat, c.lng)}
                  onClick={() => setSelection({ kind: 'country', code: c.code })}
                  aria-label={`Top de ${c.name}`}
                  title={c.name}
                >
                  <span className="dot" />
                  {top ? (
                    <span className="lbl top">
                      <Flag code={c.code} /> <b>#1</b> {top.artists.split(/,|&/)[0]} · {top.title}
                    </span>
                  ) : (
                    (sel || (zoomedIn && genre === 'all')) && (
                      <span className="lbl">
                        <Flag code={c.code} /> {c.name}
                      </span>
                    )
                  )}
                </button>
              )
            })}

          {view &&
            people.map((l) => (
              <button
                key={l.pubkey}
                className={`pin person${selection?.kind === 'person' && selection.pubkey === l.pubkey ? ' sel' : ''}`}
                style={toScreen(l.lat, l.lng)}
                onClick={() => setSelection({ kind: 'person', pubkey: l.pubkey })}
                aria-label={`${l.name ?? 'Alguien'} escucha ${l.track?.title ?? 'música'}`}
              >
                <span className="dot" />
                {(zoomedIn || filter === 'songs' || filter === 'people') && (
                  <span className="lbl">
                    {filter === 'songs' && l.track ? (
                      <>
                        <Icon name="music_note" size={14} /> {l.track.title}
                      </>
                    ) : (
                      l.name ?? 'Alguien'
                    )}
                  </span>
                )}
              </button>
            ))}

          <div className="mapbar">
            <label className="field">
              <Icon name="search" size={20} />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={SOCIAL_ENABLED ? 'Artista, canción o país' : 'Buscar un país'} aria-label="Buscar en el mapa" />
              {query && (
                <button className="iconbtn" style={{ width: 32, height: 32 }} onClick={() => setQuery('')} aria-label="Borrar búsqueda">
                  <Icon name="close" size={18} />
                </button>
              )}
            </label>
            {FILTERS.map((f) => (
              <button key={f.id} className={`chip${filter === f.id ? ' on' : ''}`} onClick={() => setFilter(f.id)} aria-pressed={filter === f.id}>
                <Icon name={f.icon} size={18} /> {f.label}
              </button>
            ))}
            <div className="map-genre-pick">
              <button className={`chip${genre !== 'all' ? ' on' : ''}`} aria-haspopup="listbox" aria-expanded={genreOpen} onClick={() => setGenreOpen(!genreOpen)}>
                Género: {genre === 'all' ? 'todos' : CHART_GENRES.find(([g]) => g === genre)?.[1]} <Icon name="expand_more" size={18} />
              </button>
              {genreOpen && (
                <div className="map-genre-menu" role="listbox" aria-label="Género">
                  {CHART_GENRES.map(([g, label]) => (
                    <button
                      key={g}
                      role="option"
                      aria-selected={genre === g}
                      className={genre === g ? 'on' : undefined}
                      onClick={() => {
                        setGenre(g)
                        setGenreOpen(false)
                      }}
                    >
                      <span className="grow">{g === 'all' ? 'Todos los géneros' : label}</span>
                      {genre === g && <Icon name="check" size={18} />}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {q && (
            <div className="map-results" role="listbox" aria-label="Resultados">
              {results.length === 0 && <p className="muted" style={{ padding: 10, fontSize: 13 }}>Nada en el mapa con «{query}».</p>}
              {results.map((r) =>
                r.kind === 'country' ? (
                  <button
                    key={r.c.code}
                    onClick={() => {
                      setSelection({ kind: 'country', code: r.c.code })
                      centerOn(r.c.lat, r.c.lng)
                      setQuery('')
                    }}
                  >
                    <Flag code={r.c.code} /> {r.c.name}
                  </button>
                ) : (
                  <button
                    key={r.l.pubkey}
                    onClick={() => {
                      setSelection({ kind: 'person', pubkey: r.l.pubkey })
                      centerOn(r.l.lat, r.l.lng)
                      setQuery('')
                    }}
                  >
                    <Avatar src={r.l.picture} name={r.l.name} size={28} />
                    <span>
                      {r.l.name ?? 'Alguien'}
                      {r.l.track && <small className="muted"> · {r.l.track.title}</small>}
                    </span>
                  </button>
                ),
              )}
            </div>
          )}

          {SOCIAL_ENABLED && (
            <div className="privacy">
              <Icon name="lock" size={16} /> Quien comparte lo que escucha aparece en su zona aproximada, nunca en su punto exacto
            </div>
          )}
          <div className="mapfab">
            <button onClick={() => zoomAt(1.4)} aria-label="Acercar">
              <Icon name="add" />
            </button>
            <button onClick={() => zoomAt(1 / 1.4)} aria-label="Alejar">
              <Icon name="remove" />
            </button>
            <button onClick={() => setView(fitted())} aria-label="Ver el mundo entero">
              <Icon name="public" />
            </button>
          </div>
        </div>

        {selection && (
        <aside className={`sheet map-sheet${selectedCountry ? ' country' : ''}`} aria-label="Detalle">
          {selectedCountry && <CountrySheet code={selectedCountry.code} genre={genre} world={world} onWorld={setWorld} onClose={() => setSelection(null)} onPick={(code) => {
            setWorld(false)
            const c = COUNTRIES.find((x) => x.code === code)
            setSelection({ kind: 'country', code })
            if (c) centerOn(c.lat, c.lng)
          }} />}
          {person && <PersonSheet listener={person} />}
          {selection?.kind === 'person' && !person && <StateBox icon="person_off" title="Ya no está compartiendo" />}
        </aside>
        )}
      </div>
    </>
  )
}

/** Hoja lateral de un país: géneros y top, como la del Mapa musical del móvil. */
function CountrySheet({ code, genre, world, onWorld, onPick, onClose }: { code: string; genre: ChartGenre; world: boolean; onWorld(w: boolean): void; onPick(code: string): void; onClose(): void }) {
  const shown = world ? GLOBAL : code
  const { chart, reload } = useTopChart(shown, genre)
  const genreLabel = CHART_GENRES.find(([g]) => g === genre)?.[1] ?? ''
  const playTracks = usePlayer((s) => s.playTracks)
  const openPage = useUi((s) => s.openPage)
  const [genres, setGenres] = useState<GenreShare[] | null>(null)
  const [all, setAll] = useState(false)
  const tracks = useMemo(() => (chart?.ok ? chart.entries.map((e) => e.track) : []), [chart])

  useEffect(() => {
    setGenres(null)
    if (!tracks.length) return
    let cancelled = false
    void window.dezzy.charts.genres(tracks.slice(0, 25)).then((g) => {
      if (!cancelled) setGenres(g)
    })
    return () => {
      cancelled = true
    }
  }, [tracks])

  if (all)
    return (
      <>
        <div className="sec-head" style={{ margin: 0 }}>
          <button className="iconbtn" onClick={() => setAll(false)} aria-label="Volver">
            <Icon name="arrow_back" />
          </button>
          <b style={{ fontSize: 18, fontWeight: 500 }}>Todos los países</b>
        </div>
        <div className="country-list">
          {COUNTRIES.map((c) => (
            <button
              key={c.code}
              onClick={() => {
                onPick(c.code)
                setAll(false)
              }}
            >
              <Flag code={c.code} /> {c.name}
            </button>
          ))}
        </div>
      </>
    )

  const title = genre === 'all' ? countryName(shown) : `${genreLabel} · ${countryName(shown)}`
  const shuffle = () => {
    const copy = [...tracks]
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[copy[i], copy[j]] = [copy[j]!, copy[i]!]
    }
    playTracks(copy, 0)
  }

  return (
    <>
      <div className="ms-top">
        {world ? <Icon name="public" size={20} /> : <Flag code={code} />}
        <span className="ms-kicker">{world ? 'Top mundial' : 'Top del país'}</span>
        <span className="grow" />
        <button className="icon-btn" onClick={onClose} aria-label="Cerrar el top">
          <Icon name="close" />
        </button>
      </div>
      <h1 className="ms-name">{title}</h1>
      <p className="ms-meta">{chart?.ok ? `${chart.entries.length} canciones · actualizado ${timeAgo(chart.updatedAt)}` : 'Cargando el top…'}</p>
      <div className="coll-actions ms-actions">
        <button className="coll-play" onClick={() => playTracks(tracks, 0)} disabled={!tracks.length} aria-label="Reproducir el top" title="Reproducir el top">
          <Icon name="play_arrow" filled size={30} />
        </button>
        <button className="coll-act" onClick={shuffle} disabled={!tracks.length} aria-label="Aleatorio" title="Aleatorio">
          <Icon name="shuffle" size={26} />
        </button>
        <button className="coll-act" onClick={() => openPage('rankings')} aria-label="Abrir Rankings" title="Abrir Rankings">
          <Icon name="leaderboard" size={26} />
        </button>
        <span className="grow" />
        <div className="ms-scope" role="radiogroup" aria-label="Qué top ver">
          <button role="radio" aria-checked={!world} className={`chip${!world ? ' on' : ''}`} onClick={() => onWorld(false)}>
            {countryName(code)}
          </button>
          <button role="radio" aria-checked={world} className={`chip${world ? ' on' : ''}`} onClick={() => onWorld(true)}>
            Mundial
          </button>
        </div>
      </div>
      {genre === 'all' && genres && genres.length > 0 && (
        <div className="genres ms-genres">
          {genres.slice(0, 6).map((g) => (
            <span key={g.genre}>
              {g.genre} · {Math.round(g.share * 100)} %
            </span>
          ))}
        </div>
      )}
      {chart === null && <div className="loading-line" aria-label="Cargando" />}
      {chart && !chart.ok && (
        <StateBox icon="cloud_off" title="No he podido cargar el top" action={<button className="btn tonal" onClick={reload}>Reintentar</button>}>
          {chart.message}
        </StateBox>
      )}
      {chart?.ok && (
        <div className="ms-list">
          {chart.entries.slice(0, 20).map((e, i) => (
            <button key={`${e.rank}-${e.track.videoId ?? e.track.title}`} className="ms-row" onClick={() => playTracks(tracks, i)} aria-label={`Reproducir ${e.track.title}`}>
              <span className="ms-pos">{e.rank}</span>
              <Thumb src={e.track.thumbnail} />
              <span className="grow ms-t">
                <b>{e.track.title}</b>
                <small>{e.track.artists}</small>
              </span>
              <Change rank={e.rank} previous={e.previous} />
            </button>
          ))}
        </div>
      )}
      <button className="lib-tool ms-all" onClick={() => setAll(true)}>
        <Icon name="public" size={20} /> Ver todos los países
      </button>
    </>
  )
}

/** Subida, bajada, igual o «Nuevo» frente a la foto anterior del top. */
export function Change({ rank, previous }: { rank: number; previous: number | null }) {
  if (previous === null) return <span className="rk-chg new">Nuevo</span>
  const d = previous - rank
  if (d > 0) return <span className="rk-chg up" aria-label={`Sube ${d}`}>▲{d}</span>
  if (d < 0) return <span className="rk-chg down" aria-label={`Baja ${-d}`}>▼{-d}</span>
  return <span className="rk-chg same" aria-label="Igual">=</span>
}

function PersonSheet({ listener }: { listener: MapListener }) {
  const playRadio = usePlayer((s) => s.playRadio)
  return (
    <>
      <span className="badge" style={{ alignSelf: 'flex-start' }}>
        <Icon name="near_me" /> Zona aproximada
      </span>
      <div className="sec-head" style={{ margin: 0 }}>
        <Avatar src={listener.picture} name={listener.name} size={48} />
        <span className="grow">
          <b style={{ fontSize: 20, fontWeight: 500, display: 'block' }}>{listener.name ?? 'Alguien'}</b>
          <small className="muted">{timeAgo(listener.updatedAt)}</small>
        </span>
      </div>
      {listener.track ? (
        <div className="song">
          <Thumb src={listener.track.thumbnail} />
          <span className="grow">
            <b>{listener.track.title}</b>
            <small>{listener.track.artists}</small>
          </span>
          <button className="iconbtn" onClick={() => listener.track && playRadio(listener.track)} aria-label="Escuchar lo mismo">
            <Icon name="headphones" />
          </button>
        </div>
      ) : (
        <p className="muted">{listener.status || 'Sin canción ahora mismo.'}</p>
      )}
    </>
  )
}
