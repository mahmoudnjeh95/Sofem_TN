import { Flash } from '../../components/Flash'
import { useEffect, useRef, useState } from 'react'
import { Upload, X } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { useT } from '../../i18n'
import { Drawer } from '../../components/Drawer'
import { Field, inputCls } from '../../components/Field'
import { api } from '../../lib/api'
import { addToRows, findMaterial, parseCountCsv, toMovements, type CountRow, type Mat } from './countLogic'
import { useConfirm } from '../../components/confirmContext'
import { normalizeDecimalText, parseDecimal } from '../../lib/decimal'

type Mode = 'count' | 'receipt'
const btn = 'rounded-md border border-line px-4 py-2 font-medium hover:border-accent'
/** A count in progress survives a reload, a closed tab or an idle sign-out. */
export const SCAN_KEY = 'sofem.scan.v1'
function readSaved(): { mode: Mode; rows: CountRow[] } {
  try {
    const s = JSON.parse(localStorage.getItem(SCAN_KEY) ?? 'null')
    if (s && Array.isArray(s.rows)) return { mode: s.mode === 'receipt' ? 'receipt' : 'count', rows: s.rows }
  } catch { /* unreadable: start empty */ }
  return { mode: 'count', rows: [] }
}

/** Keeps the text as typed until the field is left: "12," or "0.0" must not become 12 or 0 under the fingers (12,5 was saved as 125). */
function QtyInput({ label, qty, onQty }: { label: string; qty: number; onQty: (n: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <input aria-label={label} inputMode="decimal" value={draft ?? String(qty)} className={`${inputCls} num w-28 text-end`}
      onChange={(e) => { const text = normalizeDecimalText(e.target.value).replace(/[^0-9.]/g, ''); setDraft(text); onQty(parseDecimal(text) || 0) }}
      onBlur={() => setDraft(null)} />
  )
}

/** What the count has not reached yet: nothing is forgotten on a shelf, and an item without a barcode is typed here. */
function NotCounted({ mats, onCount }: { mats: Mat[]; onCount: (m: Mat, qty: number) => void }) {
  const { t } = useT()
  const [find, setFind] = useState('')
  const [typed, setTyped] = useState<Record<number, string>>({})
  const k = find.trim().toLowerCase()
  const shown = mats.filter((m) => !k || `${m.code ?? ''} ${m.nom}`.toLowerCase().includes(k))
  if (!mats.length) return <p className="text-success">{t('mat.scan.allCounted')}</p>
  return (
    <details className="rounded-lg border border-line p-3">
      <summary className="cursor-pointer font-medium">{t('mat.scan.left', { n: mats.length })}</summary>
      <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder={t('mat.scan.leftFind')} aria-label={t('mat.scan.leftFind')} className={`${inputCls} my-3`} />
      <ul className="max-h-72 overflow-y-auto">
        {shown.slice(0, 100).map((m) => (
          <li key={m.id} className="border-t border-line py-1.5">
            <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); const v = (typed[m.id] ?? '').trim(); if (v) onCount(m, parseDecimal(v) || 0) }}>
              <span className="min-w-0 flex-1"><span className="font-medium">{m.nom}</span> <span className="num text-sm text-muted">{m.code}</span></span>
              <span className="w-28 shrink-0"><input inputMode="decimal" aria-label={`${m.nom} ${t('mat.scan.colCounted')}`} value={typed[m.id] ?? ''} className={`${inputCls} num text-end`}
                onChange={(e) => setTyped({ ...typed, [m.id]: normalizeDecimalText(e.target.value).replace(/[^0-9.]/g, '') })} /></span>
              <span className="w-12 text-sm text-muted">{m.unite}</span>
              <button type="submit" disabled={!(typed[m.id] ?? '').trim()} className="rounded-md border border-line px-3 py-2 font-medium hover:border-accent disabled:opacity-60">{t('mat.scan.leftAdd')}</button>
            </form>
          </li>
        ))}
      </ul>
      {shown.length > 100 && <p className="pt-2 text-sm text-muted">{t('mat.scan.leftMore', { n: shown.length - 100 })}</p>}
    </details>
  )
}

/** Count or receive stock by scanner (keyboard wedge: code + Enter) or by spreadsheet import. */
export function ScanCountDrawer({ open, onOpenChange, mats }: { open: boolean; onOpenChange: (o: boolean) => void; mats: Mat[] }) {
  const { t } = useT()
  const ask = useConfirm()
  const qc = useQueryClient()
  const [saved] = useState(readSaved)
  const [mode, setMode] = useState<Mode>(saved.mode)
  const [counted, setRows] = useState<CountRow[]>(saved.rows)
  useEffect(() => {
    try {
      if (counted.length) localStorage.setItem(SCAN_KEY, JSON.stringify({ mode, rows: counted }))
      else localStorage.removeItem(SCAN_KEY)
    } catch { /* storage full or blocked: the count still works */ }
  }, [mode, counted])
  // Compare with today's stock, not the stock at the time of the scan.
  const rows = counted.map((r) => { const m = mats.find((x) => x.id === r.id); return m ? { ...r, system: Number(m.stock_actuel ?? 0) } : r })
  const [code, setCode] = useState('')
  const [err, setErr] = useState('')
  const [info, setInfo] = useState('')
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  // A long scan is easy to lose: ask before the list is emptied or the panel closed.
  const keepGoing = async () => rows.length > 0 && !(await ask({ title: t('unsaved.title'), message: t('mat.scan.discardAsk', { n: rows.length }), confirmLabel: t('unsaved.discard'), cancelLabel: t('unsaved.stay'), tone: 'danger' }))

  function scan(e: React.FormEvent) {
    e.preventDefault()
    const raw = code.trim()
    if (!raw) return
    setInfo(''); setCode('')
    const m = findMaterial(mats, raw)
    // the scanner keeps focus in the field, ready for the next code
    input.current?.focus()
    if (!m) return setErr(t('mat.scan.unknown', { code: raw }))
    setErr('')
    setRows((r) => addToRows(r, m, 1))
  }
  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const { rows: parsed, bad } = parseCountCsv(await file.text())
    let skipped = bad
    let next = counted
    for (const p of parsed) {
      const m = findMaterial(mats, p.code)
      if (!m) { skipped++; continue }
      const i = next.findIndex((r) => r.id === m.id)
      next = i >= 0 ? next.map((r, j) => (j === i ? { ...r, qty: p.qty } : r)) : [...next, { id: m.id, code: m.code ?? '', nom: m.nom, unite: m.unite ?? '', system: Number(m.stock_actuel ?? 0), qty: p.qty }]
    }
    setRows(next); setErr('')
    setInfo(t('mat.scan.csvResult', { n: parsed.length - (skipped - bad), bad: skipped }))
  }
  const movements = toMovements(rows, mode, t(mode === 'count' ? 'mat.scan.motifCount' : 'mat.scan.motifReceipt'))
  async function apply() {
    if (!movements.length) return setErr(t('mat.scan.noChange'))
    setBusy(true); setErr(''); setInfo('')
    let ok = 0; let ko = 0
    const failed = new Set<number>()
    for (const mv of movements) {
      try { await api('/api/materiaux/mouvement', { method: 'POST', body: mv }); ok++ } catch (x) { ko++; failed.add(mv.materiau_id); setErr((x as Error).message) }
    }
    setBusy(false)
    qc.invalidateQueries({ queryKey: ['materiaux'] }); qc.invalidateQueries({ queryKey: ['inventory'] })
    // keep only the rows that failed so they can be retried
    setRows((r) => r.filter((x) => failed.has(x.id)))
    setInfo(t('mat.scan.applied', { ok, ko }))
  }
  const setQty = (id: number, qty: number) => setRows((r) => r.map((x) => (x.id === id ? { ...x, qty } : x)))

  return (
    <Drawer open={open} dirty={rows.length > 0} onOpenChange={onOpenChange} title={t('mat.scan.title')} width="max-w-3xl"
      footer={<><button type="button" onClick={async () => { if (!(await keepGoing())) { setRows([]); onOpenChange(false) } }} className="rounded-md border border-line px-4 py-2 hover:bg-surface-3">{t('common.cancel')}</button>
        <button type="button" onClick={apply} disabled={busy || rows.length === 0} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{t('mat.scan.apply', { n: movements.length })}</button></>}>
      {open && (
        <div className="space-y-5">
          <div role="radiogroup" aria-label={t('mat.scan.mode')} className="grid gap-2 sm:grid-cols-2">
            {(['count', 'receipt'] as const).map((m) => (
              <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={async () => { if (m === mode || await keepGoing()) return; setMode(m); setRows([]); setInfo(''); setErr('') }}
                className={`min-h-12 rounded-lg border-2 px-3 font-semibold ${mode === m ? 'border-accent bg-accent-bg text-accent' : 'border-line text-muted hover:border-accent'}`}>{t(m === 'count' ? 'mat.scan.modeCount' : 'mat.scan.modeReceipt')}</button>
            ))}
          </div>
          <form onSubmit={scan}>
            <Field label={t('mat.scan.input')} htmlFor="scan-code">
              <input id="scan-code" ref={input} autoFocus autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} className={`${inputCls} num h-14 text-xl`} />
            </Field>
            <p className="mt-1 text-sm text-muted">{t('mat.scan.hint')}</p>
          </form>
          <label className={`${btn} inline-flex cursor-pointer items-center gap-2`}>
            <Upload size={16} aria-hidden />{t('mat.scan.csv')}
            <input type="file" accept=".csv,.txt,text/csv,text/plain" onChange={onFile} className="sr-only" data-testid="scan-csv" />
          </label>
          <Flash text={info} className="" />
          {err && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{err}</p>}
          {rows.length === 0 ? <p className="text-muted">{t('mat.scan.empty')}</p> : (
            <table className="w-full"><thead><tr className="text-start text-sm text-muted">
              <th className="py-1 text-start font-medium">{t('mat.scan.colName')}</th>
              <th className="py-1 text-end font-medium">{t('mat.scan.colSystem')}</th>
              <th className="py-1 text-end font-medium">{t(mode === 'count' ? 'mat.scan.colCounted' : 'mat.scan.colReceived')}</th>
              {mode === 'count' && <th className="py-1 text-end font-medium">{t('mat.scan.colDiff')}</th>}
              <th className="w-10" /></tr></thead>
              <tbody>{rows.map((r) => (
                <tr key={r.id} className="border-t border-line">
                  <td className="py-1.5"><span className="font-medium">{r.nom}</span> <span className="num text-sm text-muted">{r.code}</span></td>
                  <td className="num py-1.5 text-end">{r.system} {r.unite}</td>
                  <td className="py-1.5 text-end"><QtyInput label={`${r.nom} ${t(mode === 'count' ? 'mat.scan.colCounted' : 'mat.scan.colReceived')}`} qty={r.qty} onQty={(n) => setQty(r.id, n)} /></td>
                  {mode === 'count' && <td className={`num py-1.5 text-end font-semibold ${r.qty - r.system === 0 ? 'text-muted' : r.qty < r.system ? 'text-danger' : 'text-success'}`}>{r.qty - r.system > 0 ? '+' : ''}{Math.round((r.qty - r.system) * 1000) / 1000}</td>}
                  <td><button type="button" aria-label={t('mat.scan.remove')} onClick={() => setRows((x) => x.filter((y) => y.id !== r.id))} className="rounded p-2 text-muted hover:text-danger"><X size={16} aria-hidden /></button></td>
                </tr>))}</tbody></table>
          )}
          {mode === 'count' && rows.length > 0 && <NotCounted mats={mats.filter((m) => !counted.some((r) => r.id === m.id))} onCount={(m, qty) => { setErr(''); setInfo(''); setRows((r) => addToRows(r, m, qty)) }} />}
        </div>
      )}
    </Drawer>
  )
}
