import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/roboto/400.css'
import '@fontsource/roboto/500.css'
import '@fontsource/roboto/700.css'
import '@fontsource-variable/roboto-flex'
import 'material-symbols/rounded.css'
import '@fontsource/poppins/400.css'
import '@fontsource/poppins/500.css'
import '@fontsource/poppins/600.css'
import '@fontsource/poppins/700.css'
import '@fontsource/poppins/800.css'
import './styles/theme.css'
import './styles/app.css'
import './styles/sections.css'
import './styles/player.css'
import './styles/connect.css'
import './styles/spotify.css'
import './styles/dezzy.css'
import './styles/interfaces.css'
import './styles/dj.css'
import './styles/about.css'
import './styles/logs.css'
import './styles/magic.css'
import './styles/glass-icons.css'
const root = createRoot(document.getElementById('root')!)
// La ventana del mini reproductor sólo pinta; no carga la app (ni su audio).
if (location.hash === '#mini') {
  void import('./screens/MiniPlayer').then(({ MiniPlayer }) =>
    root.render(
      <StrictMode>
        <MiniPlayer />
      </StrictMode>,
    ),
  )
} else {
  // La paleta y la app importan el reproductor: sólo en la ventana principal.
  void Promise.all([import('./lib/palette'), import('./App'), import('./store/likes')]).then(([{ initTheme }, { App }, { startLikesSync }]) => {
    initTheme()
    startLikesSync()
    root.render(
      <StrictMode>
        <App />
      </StrictMode>,
    )
  })
}
