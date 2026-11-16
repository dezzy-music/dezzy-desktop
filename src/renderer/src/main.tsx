import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/roboto/400.css'
import '@fontsource/roboto/500.css'
import '@fontsource/roboto/700.css'
import '@fontsource-variable/roboto-flex'
import 'material-symbols/outlined.css'
import './styles/theme.css'
import './styles/app.css'
import './styles/sections.css'
import './styles/player.css'
import { App } from './App'
import { initTheme } from './lib/palette'

initTheme()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
