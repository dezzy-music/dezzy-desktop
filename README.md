# Dezzy Desktop

**Dezzy para escritorio: YouTube Music, letras y Spotify en el ordenador.**

Dezzy Desktop es la versión de escritorio de Dezzy, para Windows. La misma
música, las mismas letras y tus listas, en el ordenador, sin depender del
teléfono.

Forma parte del ecosistema Dezzy: la app de Android es la principal y el
escritorio la acompaña, con Dezzy Connect, el mismo resolvedor y tu música de
siempre.

## Qué hace

- **Música de YouTube Music**: busca, reproduce y salta canciones sin
  bloqueos. Si una conexión se queda colgada, se cancela de verdad y se
  resuelve otra.
- **Letras sincronizadas**: la letra sigue a la canción.
- **Videoclips**: el clip de la canción, con reintento automático si la
  búsqueda falla.
- **Playlists**: tus listas con paginación, sin cargar todo de golpe.
- **DJ de Dezzy**: arma una estación con lo que te gusta.
- **Dezzy Connect**: vincula tu teléfono y tu PC; si cambia la red o el
  equipo se suspende, se reconecta solo. Con wake-on-LAN, DLNA y Cast local.
- **Temas**: Aurora, cristal, claro y oscuro.
- **Actualizador dentro de la app**: estilo Android, descarga la nueva
  versión y reinicia solo.

## Ecosistema Dezzy

| Proyecto | Qué es |
| --- | --- |
| [Dezzy (Android)](https://github.com/dezzy-music/Dezzy) | La app principal de música |
| **Dezzy Desktop** | Esta app: Dezzy en Windows |
| Dezzy Connect | Sincroniza tus dispositivos |
| Dezzy Cast | Receptores Cast (por ejemplo, Wrapped) |

## Tecnologías

Electron, React 19, TypeScript, Vite (electron-vite), youtubei.js y Zustand.
Gestor de paquetes: pnpm.

## Desarrollo

```bash
pnpm install
pnpm dev        # arranca la app en desarrollo
pnpm typecheck  # revisa los tipos (nodo y web)
pnpm dist       # compila y genera el instalador de Windows
```

Necesitas Node.js y pnpm.

## Licencia

PolyForm Strict 1.0.0: uso no comercial; no se puede distribuir ni crear
versiones derivadas. Ver [LICENSE.md](LICENSE.md).

El nombre, el logotipo y los iconos de Dezzy son marcas reservadas.
Ver [TRADEMARKS.md](TRADEMARKS.md).
