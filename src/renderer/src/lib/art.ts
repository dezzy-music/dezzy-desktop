import { MEDIA_SCHEME } from '@shared/music'

/**
 * Carátula a la resolución que se va a pintar. Los catálogos devuelven miniaturas pequeñas
 * (60–300 px) que, ampliadas en el reproductor, se ven borrosas; aquí se pide la versión grande
 * al mismo servidor. Las URL desconocidas se devuelven tal cual.
 */
export function hiRes(url: string | null | undefined, size = 544): string | undefined {
  if (!url) return undefined
  try {
    const host = new URL(url).hostname
    if (/(^|\.)(googleusercontent\.com|ggpht\.com)$/.test(host)) {
      if (/=w\d+-h\d+[^/?#]*$/.test(url)) return url.replace(/=w\d+-h\d+[^/?#]*$/, `=w${size}-h${size}-l90-rj`)
      if (/=s\d+[^/?#]*$/.test(url)) return url.replace(/=s\d+[^/?#]*$/, `=s${size}`)
      return url
    }
    // Spotify: 64 px y 300 px pasan a 640 px.
    if (/(^|\.)(scdn\.co|spotifycdn\.com)$/.test(host)) return url.replace(/ab67616d0000(1e02|4851)/, 'ab67616d0000b273')
    // YouTube miniaturas estándar: sube a sddefault/maxres según tamaño pedido.
    if (/(^|\.)ytimg\.com$/.test(host) && /\/(default|mqdefault|hqdefault)\.jpg/i.test(url)) {
      return url.replace(/\/(default|mqdefault|hqdefault)\.jpg/i, size >= 720 ? '/maxresdefault.jpg' : '/sddefault.jpg')
    }
  } catch {
    // URL rara: se usa la original.
  }
  return url
}

/**
 * Proxy local validado contra corrupción y placeholders grises (y sin problemas de CORS en `<canvas>`).
 */
export function safeArtUrl(url: string | null | undefined, size = 1080): string | undefined {
  const target = hiRes(url, size)
  if (!target) return undefined
  if (target.startsWith(`${MEDIA_SCHEME}://`) || target.startsWith('data:') || target.startsWith('blob:')) return target
  return `${MEDIA_SCHEME}://art?u=${encodeURIComponent(target)}`
}
