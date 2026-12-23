import { useState } from 'react'
import { useT } from '../i18n'
import { inputCls } from './Field'

type Person = { id: number; nom: string; prenom: string; specialite?: string | null }
const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/** Checkboxes for a crew: a search box once the list is long, and whoever is already chosen stays on top. */
export function OperatorPicker({ people, value, onChange, task, busy }: { people: Person[]; value: number[]; onChange: (ids: number[]) => void; task?: string; busy?: Map<number, string> }) {
  const { t } = useT()
  const [find, setFind] = useState('')
  const [first] = useState(() => new Set(value))   // order fixed at opening, so a box does not jump away when ticked
  const q = norm(find.trim())
  // "Soudure TIG" suits a "Soudage" welder: compare the first letters of each word.
  const stems = norm(task ?? '').split(/\W+/).filter((w) => w.length > 3).map((w) => w.slice(0, 4))
  const suits = (p: Person) => norm(p.specialite ?? '').split(/\W+/).some((w) => stems.includes(w.slice(0, 4)))
  const shown = people
    .filter((p) => !q || norm(`${p.prenom} ${p.nom} ${p.specialite ?? ''}`).includes(q) || value.includes(p.id))
    .sort((a, b) => Number(first.has(b.id)) - Number(first.has(a.id)) || Number(suits(b)) - Number(suits(a)))
  return (
    <div className="space-y-2">
      {people.length > 8 && <input type="search" value={find} onChange={(e) => setFind(e.target.value)} aria-label={t('wo.op.findOperator')} placeholder={t('wo.op.findOperator')} className={`${inputCls} max-w-xs`} />}
      <div className="flex max-h-56 flex-wrap gap-x-5 gap-y-1 overflow-auto">
        {shown.map((p) => (
          <label key={p.id} className="flex items-center gap-2">
            <input type="checkbox" checked={value.includes(p.id)} onChange={() => onChange(value.includes(p.id) ? value.filter((x) => x !== p.id) : [...value, p.id])} />
            {p.prenom} {p.nom}{p.specialite && <span aria-hidden className="text-sm text-muted">· {p.specialite}</span>}
            {busy?.has(p.id) && <span className="rounded-full bg-warning-bg px-2 text-xs text-warning">{t('wo.op.busy', { numero: busy.get(p.id)! })}</span>}
          </label>
        ))}
      </div>
    </div>
  )
}
