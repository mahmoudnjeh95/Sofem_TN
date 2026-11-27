import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { ThemeProvider } from './lib/theme'
import { Shell } from './app/Shell'
import { allItems } from './app/nav'
import { Dashboard } from './pages/mock/Dashboard'
import { DevisForm } from './pages/mock/DevisForm'
import { ComingSoon } from './pages/ComingSoon'

const BUILT = new Set(['/', '/sales/quotes'])

export default function App() {
  return (
    <ThemeProvider>
      <BrowserRouter basename="/app">
        <Routes>
          <Route element={<Shell role="admin" userName="Sami" />}>
            <Route path="/" element={<Dashboard />} />
            <Route path="/sales/quotes" element={<DevisForm />} />
            {allItems().filter((i) => !BUILT.has(i.path)).map((i) => <Route key={i.id} path={i.path} element={<ComingSoon />} />)}
            <Route path="*" element={<ComingSoon />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </ThemeProvider>
  )
}
