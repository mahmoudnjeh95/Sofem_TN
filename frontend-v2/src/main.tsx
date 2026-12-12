import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { installDecimalInputNormalizer } from './lib/decimal'
import { initPwa } from './lib/pwa'

installDecimalInputNormalizer()
initPwa()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
