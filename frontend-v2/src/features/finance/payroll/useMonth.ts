import { useSearchParams } from 'react-router-dom'
import { isoToday } from '../../../lib/dates'

/** The payroll month, the same in every tab: it is kept in the address (?mois=2026-12). */
export function useMonth(): [string, (m: string) => void] {
  const [params, setParams] = useSearchParams()
  const set = (m: string) => setParams((p) => { p.set('mois', m); return p }, { replace: true })
  return [params.get('mois') ?? isoToday().slice(0, 7), set]
}
