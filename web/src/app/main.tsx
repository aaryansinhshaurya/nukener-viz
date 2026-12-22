import { createRoot } from 'react-dom/client'
import { ThemeProvider } from './providers'
import { App } from './routes'
import './theme.css'

createRoot(document.getElementById('root')!).render(
  <ThemeProvider><App /></ThemeProvider>,
)
