import './nonce'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './fonts'
import 'virtual:sofem-tokens.css'
import './index.css'
import App from './App.tsx'
import { installDecimalInputNormalizer } from './lib/decimal'
import { initPwa } from './lib/pwa'
import { installStackTables } from './lib/stackTables'

installDecimalInputNormalizer()
initPwa()
installStackTables()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
