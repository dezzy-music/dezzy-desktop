import type { ReactNode } from 'react'
import { countryName, flagUrl } from '@shared/sections'
import { Icon } from './Icon'

/** Portada pequeña con icono de reserva. */
export function Thumb({ src, icon = 'music_note', round, className }: { src: string | null | undefined; icon?: string; round?: boolean; className?: string }) {
  return (
    <span className={`thumb${className ? ` ${className}` : ''}`} style={round ? { borderRadius: '50%' } : undefined}>
      {src ? <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <Icon name={icon} />}
    </span>
  )
}

/** Pestañas M3 con subrayado, como en el móvil. */
export function Tabs<const T extends string>({ tabs, value, onChange, label }: { tabs: { id: T; label: string }[]; value: T; onChange(id: T): void; label: string }) {
  return (
    <div className="tabs-m3" role="tablist" aria-label={label}>
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={t.id === value} className={t.id === value ? 'on' : undefined} onClick={() => onChange(t.id)}>
          {t.label}
        </button>
      ))}
    </div>
  )
}

/** Bandera como imagen (Windows no pinta los emoji de banderas); el mundo usa un icono. */
export function Flag({ code, className = 'flag-img' }: { code: string; className?: string }) {
  const url = flagUrl(code)
  if (!url) return <Icon name="public" size={18} />
  return <img className={className} src={url} alt="" title={countryName(code)} referrerPolicy="no-referrer" />
}

/** Vacío, error o aviso con acción opcional. */
export function StateBox({ icon, title, children, action }: { icon: string; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="state-box">
      <Icon name={icon} size={40} />
      <b>{title}</b>
      {children && <span>{children}</span>}
      {action}
    </div>
  )
}

/** «hace 5 min», «hace 3 h», «12 nov». */
export function timeAgo(ms: number): string {
  const diff = Date.now() - ms
  const min = Math.round(diff / 60000)
  if (min < 1) return 'ahora'
  if (min < 60) return `hace ${min} min`
  const h = Math.round(min / 60)
  if (h < 24) return `hace ${h} h`
  const d = Math.round(h / 24)
  if (d < 7) return `hace ${d} d`
  return new Date(ms).toLocaleDateString('es', { day: 'numeric', month: 'short' })
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(0, Math.round(bytes / 1024))} KB`
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1).replace('.', ',')} MB`
  return `${(bytes / 1024 ** 3).toFixed(2).replace('.', ',')} GB`
}

/** Color estable por texto para avatares y géneros sin imagen. */
export function hueOf(text: string): number {
  let h = 0
  for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) % 360
  return h
}
