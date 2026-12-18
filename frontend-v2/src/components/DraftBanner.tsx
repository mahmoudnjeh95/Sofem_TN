import { useT } from '../i18n'

/**
 * "An unsaved draft was found" banner for forms using useDraft: Restore hands the saved snapshot to
 * `onRestore`, Discard forgets it. Renders nothing when there is no stored draft.
 */
export function DraftBanner<T>({ draft, onRestore }: {
  draft: { draft: T | null; restore: () => T | null; discard: () => void }
  onRestore: (snapshot: T) => void
}) {
  const { t } = useT()
  if (!draft.draft) return null
  return (
    <div role="status" className="mb-3 flex flex-wrap items-center gap-3 rounded-md border border-warning bg-warning-bg px-4 py-2 text-warning">
      <span className="flex-1">{t('draft.found')}</span>
      <button type="button" onClick={() => { const r = draft.restore(); if (r) onRestore(r) }} className="rounded-md border border-warning px-3 py-1 font-medium hover:bg-surface">{t('draft.restore')}</button>
      <button type="button" onClick={draft.discard} className="rounded-md px-3 py-1 hover:bg-surface">{t('draft.discard')}</button>
    </div>
  )
}
