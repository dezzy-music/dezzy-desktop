import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Track } from '@shared/music'
import { CHART_GENRES, COUNTRIES, GLOBAL, countryName, type ChartGenre, type GenreShare, type MapListener } from '@shared/sections'
import { Avatar } from '../components/Brand'
import { defaultCountry, useTopChart } from '../components/Charts'
import { Icon } from '../components/Icon'
import { TopBar } from '../components/Layout'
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
      <TopBar />
      <div className="mapview">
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
            <div className="map-genres" role="radiogroup" aria-label="Género">
              {CHART_GENRES.map(([g, label]) => (
                <button key={g} role="radio" aria-checked={genre === g} className={`chip${genre === g ? ' on' : ''}`} onClick={() => setGenre(g)}>
                  {label}
                </button>
              ))}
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

        <aside className="sheet" aria-label="Detalle">
          {selectedCountry && <CountrySheet code={selectedCountry.code} genre={genre} world={world} onWorld={setWorld} onPick={(code) => {
            setWorld(false)
            const c = COUNTRIES.find((x) => x.code === code)
            setSelection({ kind: 'country', code })
            if (c) centerOn(c.lat, c.lng)
          }} />}
          {person && <PersonSheet listener={person} />}
          {selection?.kind === 'person' && !person && <StateBox icon="person_off" title="Ya no está compartiendo" />}
        </aside>
      </div>
    </>
  )
}

/** Hoja lateral de un país: géneros y top, como la del Mapa musical del móvil. */
function CountrySheet({ code, genre, world, onWorld, onPick }: { code: string; genre: ChartGenre; world: boolean; onWorld(w: boolean): void; onPick(code: string): void }) {
  const shown = world ? GLOBAL : code
  const { chart, reload } = useTopChart(shown, genre)
  const genreLabel = CHART_GENRES.find(([g]) => g === genre)?.[1] ?? ''
  const playTracks = usePlayer((s) => s.playTracks)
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

  return (
    <>
      <div className="segmented sheet-scope" role="radiogroup" aria-label="Qué top ver">
        <button role="radio" aria-checked={!world} className={!world ? 'on' : undefined} onClick={() => onWorld(false)}>
          <Flag code={code} /> {countryName(code)}
        </button>
        <button role="radio" aria-checked={world} className={world ? 'on' : undefined} onClick={() => onWorld(true)}>
          <Icon name="public" size={18} /> Top mundial
        </button>
      </div>
      <h5>
        {world ? <Icon name="public" /> : <Flag code={code} />} {genre === 'all' ? `Top · ${countryName(shown)}` : `Top ${genreLabel} · ${countryName(shown)}`}
      </h5>
      {genre === 'all' && genres && genres.length > 0 && (
        <div className="genres">
          {genres.slice(0, 6).map((g) => (
            <span key={g.genre}>
              {g.genre} · {Math.round(g.share * 100)} %
            </span>
          ))}
        </div>
      )}
      <button className="btn filled" onClick={() => playTracks(tracks, 0)} disabled={!tracks.length}>
        <Icon name="play_arrow" filled /> Reproducir el top
      </button>
      {chart === null && <div className="loading-line" aria-label="Cargando" />}
      {chart && !chart.ok && (
        <StateBox icon="cloud_off" title="No he podido cargar el top" action={<button className="btn tonal" onClick={reload}>Reintentar</button>}>
          {chart.message}
        </StateBox>
      )}
      {chart?.ok && (
        <div className="toplist">
          {chart.entries.slice(0, 10).map((e, i) => (
            <button key={`${e.rank}-${e.track.videoId ?? e.track.title}`} className="t" onClick={() => playTracks(tracks, i)} aria-label={`Reproducir ${e.track.title}`}>
              <span className="pos">{e.rank}</span>
              <Thumb src={e.track.thumbnail} />
              <span className="grow">
                <b>{e.track.title}</b>
                <small>{e.track.artists}</small>
              </span>
              {e.previous === null && <span className="badge new">Nuevo</span>}
            </button>
          ))}
        </div>
      )}
      <button className="btn text" onClick={() => setAll(true)}>
        <Icon name="public" /> Ver todos los países
      </button>
    </>
  )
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
