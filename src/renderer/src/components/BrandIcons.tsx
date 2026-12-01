import type { CSSProperties } from 'react'

interface BrandIconProps {
  size?: number
  className?: string
  style?: CSSProperties
}

export function YouTubeMusicIcon({ size = 20, className, style }: BrandIconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className} style={style}>
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M12,1.8A10.2,10.2 0,1 0,22.2,12A10.2,10.2 0,0 0,12,1.8zM12,3.8a8.2,8.2 0,1 1,-8.2 8.2A8.2,8.2 0,0 1,12,3.8zM12,5.3a6.7,6.7 0,1 0,6.7 6.7A6.7,6.7 0,0 0,12,5.3zM9.8,8.5L16.1,12L9.8,15.5z"
      />
    </svg>
  )
}

export function SpotifyIcon({ size = 20, className, style }: BrandIconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className} style={style}>
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M12,1.5A10.5,10.5 0,1 0,22.5,12A10.5,10.5 0,0 0,12,1.5ZM16.82,16.65a0.74,0.74 0,0 1,-1.01 0.24c-2.76,-1.69 -6.25,-2.08 -10.34,-1.14a0.74,0.74 0,0 1,-0.33 -1.44c4.48,-1.02 8.34,-0.57 11.45,1.33a0.74,0.74 0,0 1,0.23 1.01zM18.08,13.81a0.92,0.92 0,0 1,-1.28 0.31c-3.15,-1.94 -7.95,-2.49 -11.49,-1.36a0.92,0.92 0,1 1,-0.56 -1.77c4.07,-1.3 9.38,-0.69 13.03,1.55a0.92,0.92 0,0 1,0.3 1.27zM18.19,10.78c-3.77,-2.24 -9.99,-2.44 -13.57,-1.35a1.11,1.11 0,0 1,-0.64 -2.11c4.11,-1.25 10.98,-1.01 15.33,1.57a1.11,1.11 0,1 1,-1.12 1.89z"
      />
    </svg>
  )
}

export function DeezerIcon({ size = 20, className, style }: BrandIconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className} style={style}>
      <path d="M4.2,6.5A1.2,1.2 0,0 1,5.4,7.7V11.8A1.2,1.2 0,0 1,3,11.8V7.7A1.2,1.2 0,0 1,4.2,6.5ZM7.6,3.8A1.2,1.2 0,0 1,8.8,5V15.5A1.2,1.2 0,0 1,6.4,15.5V5A1.2,1.2 0,0 1,7.6,3.8ZM11.0,6.2A1.2,1.2 0,0 1,12.2,7.4V19.6A1.2,1.2 0,0 1,9.8,19.6V7.4A1.2,1.2 0,0 1,11.0,6.2ZM14.4,4.4A1.2,1.2 0,0 1,15.6,5.6V17.4A1.2,1.2 0,0 1,13.2,17.4V5.6A1.2,1.2 0,0 1,14.4,4.4ZM17.8,4.9A1.2,1.2 0,0 1,19.0,6.1V13.9A1.2,1.2 0,0 1,16.6,13.9V6.1A1.2,1.2 0,0 1,17.8,4.9ZM20.8,8.0A1.0,1.0 0,0 1,21.8,9.0V10.8A1.0,1.0 0,0 1,19.8,10.8V9.0A1.0,1.0 0,0 1,20.8,8.0Z" />
    </svg>
  )
}

export function SoundCloudIcon({ size = 20, className, style }: BrandIconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className} style={style}>
      <path d="M2.2,13.1a0.7,0.7 0,0 1,1.4 0v3.3a0.7,0.7 0,0 1,-1.4 0v-3.3zM4.6,10.8a0.7,0.7 0,0 1,1.4 0v5.7a0.7,0.7 0,0 1,-1.4 0v-5.7zM7.0,9.4a0.7,0.7 0,0 1,1.4 0v7.2a0.7,0.7 0,0 1,-1.4 0V9.4zM9.4,7.8a0.7,0.7 0,0 1,1.4 0v8.8a0.7,0.7 0,0 1,-1.4 0V7.8zM12.3,16.8h6.85a2.85,2.85 0,0 0,0.22 -5.69A4.45,4.45 0,0 0,11.8 7.55v8.75c0,0.28 0.22,0.5 0.5,0.5z" />
    </svg>
  )
}

export function AppleMusicIcon({ size = 20, className, style }: BrandIconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className} style={style}>
      <path d="M18.6,3.2L9.6,5.15A1.25,1.25 0,0 0,8.6 6.37v9.15a3.25,3.25 0,0 0,-1.55 -0.37c-1.74,0 -3.15,1.18 -3.15,2.65s1.41,2.65 3.15,2.65c1.7,0 3.09,-1.13 3.15,-2.55h0.01V9.65l7.4,-1.6v5.45a3.25,3.25 0,0 0,-1.55 -0.37c-1.74,0 -3.15,1.18 -3.15,2.65s1.41,2.65 3.15,2.65c1.7,0 3.09,-1.13 3.15,-2.55h0.01V4.15A0.95,0.95 0,0 0,18.6 3.2z" />
    </svg>
  )
}

export function TidalIcon({ size = 20, className, style }: BrandIconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className} style={style}>
      <path d="M5.1,4.6L8.55,8.05L5.1,11.5L1.65,8.05ZM12,4.6L15.45,8.05L12,11.5L8.55,8.05ZM18.9,4.6L22.35,8.05L18.9,11.5L15.45,8.05ZM12,11.5L15.45,14.95L12,18.4L8.55,14.95Z" />
    </svg>
  )
}

export function LastFmIcon({ size = 20, className, style }: BrandIconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className} style={style}>
      <path d="M10.75,14.65c-0.78,1.58 -2.18,2.55 -4.05,2.55c-2.62,0 -4.7,-2.05 -4.7,-5.2C2,8.7 4.18,6.75 6.82,6.75c2.25,0 3.7,1.18 4.46,3.24l1.15,3.04c0.64,1.65 1.9,2.75 4.24,2.75c1.7,0 2.75,-0.5 2.75,-1.28c0,-0.68 -0.62,-1.05 -1.96,-1.35l-1.56,-0.34c-1.85,-0.4 -2.95,-1.25 -2.95,-2.72c0,-1.88 1.62,-3.34 4.12,-3.34c2.1,0 3.68,0.8 4.45,2.1l-1.65,1.02c-0.48,-0.8 -1.35,-1.24 -2.62,-1.24c-1.28,0 -2.12,0.52 -2.12,1.28c0,0.58 0.56,0.92 1.78,1.2l1.64,0.36c2.1,0.46 3.25,1.42 3.25,2.92c0,1.98 -1.78,3.41 -4.75,3.41c-3.18,0 -5.12,-1.44 -6.02,-3.84l-1.08,-2.88c-0.48,-1.3 -1.32,-1.96 -2.42,-1.96c-1.62,0 -2.72,1.24 -2.72,3.18c0,1.98 1.12,3.15 2.72,3.15c1.05,0 1.82,-0.52 2.26,-1.44z" />
    </svg>
  )
}

export function ListenBrainzIcon({ size = 20, className, style }: BrandIconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className} style={style}>
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M11.15,2.35L3.35,6.85v10.3l7.8,4.5V2.35zM12.85,2.35v19.3l7.8,-4.5V6.85L12.85,2.35zM14.7,6.2l4.1,2.36v6.88L14.7,17.8V6.2z"
      />
    </svg>
  )
}
