import { app } from 'electron'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

/**
 * Archivo JSON en la carpeta de datos de la app. Se escribe en uno temporal y se renombra,
 * así que un cierre a mitad nunca deja el archivo a medias.
 */
export function jsonFile<T>(name: string, fallback: () => T): { read(): T; write(value: T): void } {
  const path = join(app.getPath('userData'), name)
  let cached: T | null = null
  let timer: NodeJS.Timeout | null = null
  return {
    read() {
      if (cached !== null) return cached
      try {
        cached = JSON.parse(readFileSync(path, 'utf8')) as T
      } catch {
        cached = fallback()
      }
      return cached
    },
    write(value) {
      cached = value
      // Agrupa las escrituras seguidas (historial, progreso de descargas).
      if (timer) return
      timer = setTimeout(() => {
        timer = null
        try {
          mkdirSync(dirname(path), { recursive: true })
          writeFileSync(`${path}.tmp`, JSON.stringify(cached))
          renameSync(`${path}.tmp`, path)
        } catch (error) {
          console.error('[jsonFile]', name, error)
        }
      }, 400)
    },
  }
}
