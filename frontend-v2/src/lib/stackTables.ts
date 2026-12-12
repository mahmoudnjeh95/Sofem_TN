// Phones: a table marked `stack-phone` is shown as one small card per row (see index.css): the first cell is the
// row's title, every other cell shows its column name on the left and its value on the right, so no column is
// cut off or squeezed. The column names come from the table's own header: this copies them onto each cell
// (data-label), and again whenever the rows or the language change.

function label(table: HTMLTableElement) {
  const headRow = table.tHead?.rows[table.tHead.rows.length - 1]
  if (!headRow) return
  const heads: string[] = []
  for (const th of Array.from(headRow.cells)) for (let i = 0; i < (th.colSpan || 1); i++) heads.push(th.textContent?.trim() ?? '')
  for (const body of [...Array.from(table.tBodies), ...(table.tFoot ? [table.tFoot] : [])]) {
    for (const tr of Array.from(body.rows)) {
      let col = 0
      for (const td of Array.from(tr.cells)) {
        const h = td.colSpan > 1 ? '' : heads[col]
        if (h) { if (td.getAttribute('data-label') !== h) td.setAttribute('data-label', h) } else if (td.hasAttribute('data-label')) td.removeAttribute('data-label')
        col += td.colSpan || 1
      }
    }
  }
}

export function labelStackTables(root: ParentNode = document) {
  root.querySelectorAll<HTMLTableElement>('table.stack-phone').forEach(label)
}

/** Call once at start-up. */
export function installStackTables() {
  if (typeof MutationObserver === 'undefined' || typeof document === 'undefined') return
  let queued = false
  const run = () => { queued = false; labelStackTables() }
  new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(run) } })
    .observe(document.body, { childList: true, subtree: true, characterData: true })
}
