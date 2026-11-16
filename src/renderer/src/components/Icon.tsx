interface IconProps {
  name: string
  filled?: boolean
  size?: number
  className?: string
}

/** Icono de Material Symbols. Decorativo: el texto accesible va en el botón que lo contiene. */
export function Icon({ name, filled, size, className }: IconProps) {
  return (
    <span
      aria-hidden="true"
      className={`icon${filled ? ' filled' : ''}${className ? ` ${className}` : ''}`}
      style={size ? { fontSize: size } : undefined}
    >
      {name}
    </span>
  )
}
