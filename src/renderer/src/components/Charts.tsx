import { useEffect, useRef, useState } from 'react'
import { COUNTRIES, COUNTRY_CODES, GLOBAL, countryName, type ChartEntry, type ChartGenre, type ChartResult } from '@shared/sections'
import { Icon } from './Icon'
import { Flag } from './Section'

/** País del sistema si está en la lista; si no, España (como el valor por defecto del móvil). */
export function defaultCountry(): string {
  const region = (navigator.language.split('-')[1] ?? '').toUpperCase()
  return COUNTRY_CODES.has(region) ? region : 'ES'
}

/** Top de un país con caché de memoria mientras la app está abierta. */
const memory = new Map<string, ChartResult>()

export function useChart(code: string | null): { chart: ChartResult | null; reload(): void } {
  const [chart, setChart] = useState<ChartResult | null>(code ? (memory.get(code) ?? null) : null)
  const [nonce, setNonce] = useState(0)
  useEffect(() => {
    if (!code) return
    let cancelled = false
    const cached = memory.get(code)
    setChart(cached ?? null)
    if (cached?.ok && nonce === 0) return
    void window.dezzy.charts.country(code, nonce > 0).then((r) => {
      if (cancelled) return
      if (r.ok) memory.set(code, r)
      setChart(r)
    })
    return () => {
      cancelled = true
    }
  }, [code, nonce])
  return { chart, reload: () => setNonce((n) => n + 1) }
}

/** Top de un país en un género ('all' = el top general). Misma caché de memoria. */
const genreMemory = new Map<string, ChartResult>()
export function useTopChart(code: string | null, genre: ChartGenre): { chart: ChartResult | null; reload(): void } {
  const key = code ? `${code}|${genre}` : null
  const read = (): ChartResult | null => (code ? ((genre === 'all' ? memory.get(code) : genreMemory.get(`${code}|${genre}`)) ?? null) : null)
  const [chart, setChart] = useState<ChartResult | null>(read)
  const [nonce, setNonce] = useState(0)
  useEffect(() => {
    if (!code || !key) return
    let cancelled = false
    const cached = read()
    setChart(cached)
    if (cached?.ok && nonce === 0) return
    const req = genre === 'all' ? window.dezzy.charts.country(code, nonce > 0) : window.dezzy.charts.genre(code, genre, nonce > 0)
    void req.then((r) => {
      if (cancelled) return
      if (r.ok) (genre === 'all' ? memory.set(code, r) : genreMemory.set(key, r))
      setChart(r)
    })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, nonce])
  return { chart, reload: () => setNonce((n) => n + 1) }
}

/** Movimiento respecto a la foto anterior: ▲ 3, ▼ 2, «Nuevo» o «=». */
export function Movement({ entry }: { entry: ChartEntry }) {
  if (entry.previous === null) return <span className="badge new">Nuevo</span>
  const diff = entry.previous - entry.rank
  if (diff > 0) return <span className="up">▲ {diff}</span>
  if (diff < 0) return <span className="down">▼ {-diff}</span>
  return <span className="muted">=</span>
}

/** Chip con bandera que abre la lista de países. */
export function CountryChip({ value, onChange, includeGlobal = true }: { value: string; onChange(code: string): void; includeGlobal?: boolean }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', esc)
    }
  }, [open])
  const options = includeGlobal ? [GLOBAL, ...COUNTRIES.map((c) => c.code)] : COUNTRIES.map((c) => c.code)
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button className="chip" onClick={() => setOpen(!open)} aria-haspopup="listbox" aria-expanded={open}>
        <Flag code={value} /> {countryName(value)} <Icon name="arrow_drop_down" size={18} />
      </button>
      {open && (
        <div className="country-picker" role="listbox" aria-label="País">
          {options.map((code) => (
            <button
              key={code}
              role="option"
              aria-selected={code === value}
              className={code === value ? 'on' : undefined}
              onClick={() => {
                onChange(code)
                setOpen(false)
              }}
            >
              <Flag code={code} /> {countryName(code)}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
