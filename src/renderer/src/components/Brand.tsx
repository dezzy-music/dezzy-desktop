import { useState } from 'react'
/** Foto de la cuenta, o su inicial si no hay foto. */
export function Avatar({ src, name, size = 36 }: { src: string | null; name: string | null; size?: number }) {
  const initial = (name?.trim()[0] ?? 'D').toUpperCase()
  const [failed, setFailed] = useState<string | null>(null)
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.4 }}>
      {src && failed !== src ? <img src={src} alt="" referrerPolicy="no-referrer" onError={() => setFailed(src)} /> : initial}
    </span>
  )
}
