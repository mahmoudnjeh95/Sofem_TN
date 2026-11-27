// ── datatable.js — SOFEM ERP Phase 2 ─────────────────────────────────────
// Reusable enhanced DataTable: search · multi-sort · column toggle ·
// CSV/print export · bulk actions · inline edit · row expand

class DataTable {
  constructor(containerId, options = {}) {
    this.cid = containerId;

    // Initialize all instance properties FIRST so the object is always in a valid state
    this.o = Object.assign({
      columns:        [],       // { key, label, sortable, visible, type, render, editable, inputType, width }
      idKey:          'id',     // field used as row identifier
      selectable:     false,    // checkbox column
      exportable:     true,     // export dropdown
      searchable:     true,     // search bar
      columnFilters:  false,    // show per-column filter inputs under header
      exportFilename: 'export',
      storageKey:     null,     // localStorage key for column visibility prefs
      bulkActions:    [],       // [{ key, label, cls }]  cls: 'dt-bulk-btn-danger' | 'dt-bulk-btn-default'
      onBulkAction:   null,     // (action, selectedRows) => void
      onEdit:         null,     // async (id, field, newValue) => void  — enables inline edit
      expandRender:   null,     // (row) => htmlString                  — enables expand
      rowClass:       null,     // (row) => cssClass string
      emptyMsg:       'Aucune donnée',
    }, options);

    this._data       = [];
    this._filtered   = [];
    this._sortCols   = [];          // [{ key, dir: 'asc'|'desc' }]
    this._selected   = new Set();
    this._expanded   = new Set();
    this._search     = '';
    this._vis        = {};          // { colKey: bool }
    this._colFilters = {};          // { colKey: string } — per-column filter values
    this._colWidths  = {};          // { colKey: '120px' } — user-resized widths

    this.el = document.getElementById(containerId);
    if (!this.el) { console.warn(`[DataTable] Container #${containerId} not found`); return; }

    this._loadColPrefs();
    this._loadColWidths();
    this._buildUI();
  }

  // ── Public API ───────────────────────────────────────────────────────────

  /** Replace data and re-render */
  render(data) {
    if (!this.el) return;
    this._data = data || [];
    this._selected.clear();
    this._expanded.clear();
    this._applyFilters();
    this._renderHead();
    this._renderBody();
    this._updateFooter();
    this._updateBulkBar();
  }

  /** Show or hide loading skeleton in the table body */
  setLoading(loading) {
    if (!this.el) return;
    const tbody = this.el.querySelector('tbody');
    if (!tbody) return;
    if (loading) {
      const cols = this.o.columns.filter(c => {
        const vis = this._vis[c.key];
        return vis !== false;
      }).length || 3;
      tbody.innerHTML = Array(4).fill(0).map(() =>
        `<tr>${Array(cols).fill(0).map(() =>
          `<td><div style="height:12px;background:var(--bg3);border-radius:3px;animation:dtSkel 1.2s ease infinite;opacity:.6"></div></td>`
        ).join('')}</tr>`
      ).join('');
    }
  }

  /** Re-render with current data (after external filter) */
  refresh() {
    if (!this.el) return;
    this._applyFilters();
    this._renderHead();
    this._renderBody();
    this._updateFooter();
  }

  /** Get currently selected row objects */
  getSelected() {
    return this._filtered.filter(r => this._selected.has(r[this.o.idKey]));
  }

  clearSelection() {
    this._selected.clear();
    this._updateBulkBar();
    this._renderBody();
  }

  // ── Column prefs ─────────────────────────────────────────────────────────

  _loadColPrefs() {
    const saved = this.o.storageKey
      ? JSON.parse(localStorage.getItem('dt_vis_' + this.o.storageKey) || '{}')
      : {};
    this.o.columns.forEach(c => {
      this._vis[c.key] = saved.hasOwnProperty(c.key) ? saved[c.key] : (c.visible !== false);
    });
  }

  _saveColPrefs() {
    if (!this.o.storageKey) return;
    localStorage.setItem('dt_vis_' + this.o.storageKey, JSON.stringify(this._vis));
  }

  _loadColWidths() {
    if (!this.o.storageKey) return;
    const saved = JSON.parse(localStorage.getItem('dt_w_' + this.o.storageKey) || '{}');
    this._colWidths = saved;
  }

  _saveColWidths() {
    if (!this.o.storageKey) return;
    localStorage.setItem('dt_w_' + this.o.storageKey, JSON.stringify(this._colWidths));
  }

  // ── Build DOM structure ───────────────────────────────────────────────────

  _buildUI() {
    if (!this.el) return;
    const id = this.cid;
    this.el.classList.add('dt-container');
    this.el.innerHTML = `
      <div class="dt-toolbar" id="${id}-toolbar">
        ${this.o.searchable ? `
          <div class="dt-search">
            <input class="dt-search-input" id="${id}-search" type="text" placeholder="${t('dt.search')}">
          </div>` : ''}
        <div class="dt-toolbar-right">
          <div class="dt-bulk-bar" id="${id}-bulk" style="display:none">
            <span class="dt-sel-count" id="${id}-sel-count">0 sélectionné(s)</span>
            ${this.o.bulkActions.map(a =>
              `<button class="dt-bulk-btn ${escapeHtml(a.cls || 'dt-bulk-btn-default')}" data-action="${a.key}">${escapeHtml(a.label)}</button>`
            ).join('')}
            <button class="dt-bulk-btn dt-bulk-btn-default" data-action="_clear" style="background:var(--border,#e5e7eb);color:var(--text,#374151)">✕</button>
          </div>
          <div class="dt-cols-wrap" style="position:relative">
            <button class="dt-btn dt-cols-btn" id="${id}-cols-btn">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="3" y="3" width="7" height="18" rx="1"/><rect x="14" y="3" width="7" height="18" rx="1"/></svg>
              Colonnes
            </button>
            <div class="dt-cols-dropdown" id="${id}-cols-dd" style="display:none">
              ${this.o.columns.map(c =>
                `<label class="dt-col-item">
                  <input type="checkbox" data-col="${c.key}" ${this._vis[c.key] ? 'checked' : ''}>
                  ${c.label}
                </label>`
              ).join('')}
            </div>
          </div>
          ${this.o.exportable ? `
            <div class="dt-export-group">
              <button class="dt-btn" id="${id}-export-btn">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                Exporter
              </button>
              <div class="dt-export-dd" id="${id}-export-dd" style="display:none">
                <button class="dt-export-item" data-type="csv">📊 CSV (Excel)</button>
                <button class="dt-export-item" data-type="print">🖨️ Imprimer / PDF</button>
              </div>
            </div>` : ''}
        </div>
      </div>
      <div class="dt-table-wrap">
        <table class="dt-table">
          <thead>
            <tr id="${id}-head"></tr>
            ${this.o.columnFilters ? `<tr id="${id}-filter-row" class="dt-filter-row"></tr>` : ''}
          </thead>
          <tbody id="${id}-body"></tbody>
        </table>
      </div>
      <div class="dt-footer" id="${id}-foot"></div>
    `;

    this._bindToolbar();
  }

  // ── Toolbar events ────────────────────────────────────────────────────────

  _bindToolbar() {
    const id = this.cid;

    // Search
    const srch = document.getElementById(`${id}-search`);
    if (srch) {
      srch.addEventListener('input', e => {
        this._search = e.target.value.toLowerCase().trim();
        this._applyFilters();
        this._renderBody();
        this._updateFooter();
      });
    }

    // Column toggle
    const colsBtn = document.getElementById(`${id}-cols-btn`);
    const colsDd  = document.getElementById(`${id}-cols-dd`);
    if (colsBtn && colsDd) {
      colsBtn.addEventListener('click', e => {
        e.stopPropagation();
        const open = colsDd.style.display !== 'none';
        this._closeAllDropdowns();
        if (!open) colsDd.style.display = 'block';
      });
      colsDd.addEventListener('change', e => {
        const chk = e.target.closest('[data-col]');
        if (!chk) return;
        this._vis[chk.dataset.col] = chk.checked;
        this._saveColPrefs();
        this._renderHead();
        this._renderBody();
      });
    }

    // Export
    const expBtn = document.getElementById(`${id}-export-btn`);
    const expDd  = document.getElementById(`${id}-export-dd`);
    if (expBtn && expDd) {
      expBtn.addEventListener('click', e => {
        e.stopPropagation();
        const open = expDd.style.display !== 'none';
        this._closeAllDropdowns();
        if (!open) expDd.style.display = 'block';
      });
      expDd.addEventListener('click', e => {
        const btn = e.target.closest('[data-type]');
        if (!btn) return;
        if (btn.dataset.type === 'csv')   this._exportCSV();
        if (btn.dataset.type === 'print') this._print();
        expDd.style.display = 'none';
      });
    }

    // Bulk actions
    const bulkBar = document.getElementById(`${id}-bulk`);
    if (bulkBar) {
      bulkBar.addEventListener('click', e => {
        const btn = e.target.closest('[data-action]');
        if (!btn) return;
        if (btn.dataset.action === '_clear') { this.clearSelection(); return; }
        if (this.o.onBulkAction) this.o.onBulkAction(btn.dataset.action, this.getSelected());
      });
    }

    // Close dropdowns on outside click
    document.addEventListener('click', () => this._closeAllDropdowns());
  }

  _closeAllDropdowns() {
    const id = this.cid;
    const dd1 = document.getElementById(`${id}-cols-dd`);
    const dd2 = document.getElementById(`${id}-export-dd`);
    if (dd1) dd1.style.display = 'none';
    if (dd2) dd2.style.display = 'none';
  }

  // ── Filter & Sort ─────────────────────────────────────────────────────────

  _applyFilters() {
    let rows = this._data;
    // Global search bar
    if (this._search) {
      const q = this._search;
      rows = rows.filter(row =>
        this.o.columns.some(col => {
          const v = row[col.key];
          return v != null && String(v).toLowerCase().includes(q);
        })
      );
    }
    // Per-column filters (AND logic)
    const cfKeys = Object.keys(this._colFilters);
    if (cfKeys.length) {
      rows = rows.filter(row =>
        cfKeys.every(key => {
          const v = row[key];
          return v != null && String(v).toLowerCase().includes(this._colFilters[key]);
        })
      );
    }
    this._filtered = [...rows];
    if (this._sortCols.length) this._sort();
  }

  _sort() {
    this._filtered.sort((a, b) => {
      for (const sc of this._sortCols) {
        const col = this.o.columns.find(c => c.key === sc.key);
        const av = a[sc.key], bv = b[sc.key];
        let cmp = 0;
        if (col?.type === 'number' || col?.type === 'date') {
          cmp = (parseFloat(av) || 0) - (parseFloat(bv) || 0);
        } else {
          cmp = String(av ?? '').localeCompare(String(bv ?? ''), 'fr', { numeric: true });
        }
        if (cmp !== 0) return sc.dir === 'asc' ? cmp : -cmp;
      }
      return 0;
    });
  }

  _cycleSort(key) {
    const idx = this._sortCols.findIndex(s => s.key === key);
    if (idx === -1) {
      this._sortCols.push({ key, dir: 'asc' });
    } else if (this._sortCols[idx].dir === 'asc') {
      this._sortCols[idx].dir = 'desc';
    } else {
      this._sortCols.splice(idx, 1);
    }
    this._sort();
    this._renderHead();
    this._renderBody();
  }

  // ── Render ────────────────────────────────────────────────────────────────

  _visCols() {
    return this.o.columns.filter(c => this._vis[c.key]);
  }

  _renderHead() {
    const tr = document.getElementById(`${this.cid}-head`);
    if (!tr) return;
    const cols = this._visCols();

    const cells = [
      this.o.selectable
        ? `<th class="dt-th-check"><input type="checkbox" id="${escapeHtml(this.cid)}-chk-all" title="Tout sélectionner"></th>`
        : '',
      ...cols.map(col => {
        const sc = this._sortCols.find(s => s.key === col.key);
        const scIdx = this._sortCols.indexOf(sc);
        const icon = col.sortable
          ? `<span class="dt-sort-icon">${escapeHtml(sc ? (sc.dir === 'asc' ? '↑' : '↓') : '⇅')}</span>`
          : '';
        const badge = sc && this._sortCols.length > 1
          ? `<span class="dt-sort-badge">${scIdx + 1}</span>`
          : '';
        return `<th class="dt-th${escapeHtml(col.sortable ? ' dt-sortable' : '')}${sc ? ' dt-sorted' : ''}"
                    data-key="${col.key}"
                    ${col.width ? `style="width:${col.width}"` : ''}>
                  ${col.label}${icon}${badge}
                </th>`;
      }),
      this.o.expandRender ? '<th class="dt-th" style="width:28px"></th>' : '',
    ].join('');

    tr.innerHTML = cells;

    // Sort clicks
    tr.querySelectorAll('.dt-sortable').forEach(th => {
      th.addEventListener('click', () => this._cycleSort(th.dataset.key));
    });

    // Select-all
    const allChk = document.getElementById(`${this.cid}-chk-all`);
    if (allChk) {
      allChk.addEventListener('change', e => {
        if (e.target.checked) {
          this._filtered.forEach(r => this._selected.add(r[this.o.idKey]));
        } else {
          this._selected.clear();
        }
        this._renderBody();
        this._updateBulkBar();
      });
    }

    // Column filter row
    if (this.o.columnFilters) this._renderFilterRow(cols);

    this._bindResizeHandles();
  }

  // ── Column Resize Handles ─────────────────────────────────────────────────

  _bindResizeHandles() {
    const tr = document.getElementById(`${this.cid}-head`);
    if (!tr) return;

    tr.querySelectorAll('.dt-resize-handle').forEach(h => h.remove());

    tr.querySelectorAll('th.dt-th[data-key]').forEach(th => {
      const key = th.dataset.key;

      const savedW = this._colWidths[key];
      if (savedW) {
        th.style.width    = savedW;
        th.style.minWidth = savedW;
      }

      const handle = document.createElement('div');
      handle.className = 'dt-resize-handle';
      th.appendChild(handle);

      let startX, startW;

      handle.addEventListener('mousedown', e => {
        e.preventDefault();
        e.stopPropagation();
        startX = e.clientX;
        startW = th.offsetWidth;
        handle.classList.add('dt-resizing');
        document.body.style.cursor     = 'col-resize';
        document.body.style.userSelect = 'none';

        const onMove = e => {
          const w = Math.max(40, startW + (e.clientX - startX));
          th.style.width    = w + 'px';
          th.style.minWidth = w + 'px';
          this._colWidths[key] = w + 'px';
        };
        const onUp = () => {
          handle.classList.remove('dt-resizing');
          document.body.style.cursor     = '';
          document.body.style.userSelect = '';
          this._saveColWidths();
          document.removeEventListener('mousemove', onMove);
          document.removeEventListener('mouseup',   onUp);
        };
        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup',   onUp);
      });
    });
  }

  _renderFilterRow(cols) {
    const filterTr = document.getElementById(`${this.cid}-filter-row`);
    if (!filterTr) return;
    const cells = [
      this.o.selectable ? '<td class="dt-td-check"></td>' : '',
      ...cols.map(col => {
        if (col.key === '_actions') return '<td></td>';
        const val = this._colFilters[col.key] || '';
        return `<td style="padding:2px 4px">
          <input type="text" class="dt-col-filter-input"
            data-col="${col.key}"
            value="${escapeHtml(val || '')}"
            placeholder="▾ ${col.label || ''}..."
            style="width:100%;font-size:10px;padding:3px 5px;background:var(--bg3);
                   border:1px solid var(--border);border-radius:3px;color:var(--text);
                   font-family:'IBM Plex Mono',monospace;outline:none">
        </td>`;
      }),
      this.o.expandRender ? '<td></td>' : '',
    ].join('');
    filterTr.innerHTML = cells;

    filterTr.querySelectorAll('.dt-col-filter-input').forEach(inp => {
      inp.addEventListener('input', e => {
        const key = e.target.dataset.col;
        const val = e.target.value.trim().toLowerCase();
        if (val) this._colFilters[key] = val;
        else delete this._colFilters[key];
        this._applyFilters();
        this._renderBody();
        this._updateFooter();
      });
    });
  }

  _renderBody() {
    const tbody = document.getElementById(`${this.cid}-body`);
    if (!tbody) return;

    const cols    = this._visCols();
    const colspan = cols.length + (this.o.selectable ? 1 : 0) + (this.o.expandRender ? 1 : 0);

    if (!this._filtered.length) {
      const icon = this.o.emptyIcon || '◌';
      const msg  = this.o.emptyMsg  || 'Aucune donnée';
      tbody.innerHTML = `<tr><td class="dt-empty" colspan="${colspan}">
        <div style="display:flex;flex-direction:column;align-items:center;gap:.5rem;padding:2.5rem 1rem">
          <div style="font-size:32px;opacity:.2">${icon}</div>
          <div style="font-size:11px;color:var(--muted);font-family:'IBM Plex Mono',monospace;letter-spacing:.5px">${msg}</div>
        </div>
      </td></tr>`;
      return;
    }

    const html = this._filtered.map(row => {
      const rid   = row[this.o.idKey];
      const sel   = this._selected.has(rid);
      const exp   = this._expanded.has(rid);
      const rcls  = ['dt-row', sel ? 'dt-row-selected' : '', this.o.rowClass ? this.o.rowClass(row) : '']
                    .filter(Boolean).join(' ');

      const cells = cols.map(col => {
        const raw = row[col.key];
        const val = col.render ? col.render(row) : this._esc(raw ?? '—');
        if (col.editable) {
          const rawEsc = String(raw ?? '').replace(/"/g, '&quot;');
          return `<td class="dt-td dt-editable" data-id="${rid}" data-key="${col.key}" data-raw="${rawEsc}">${val}</td>`;
        }
        return `<td class="dt-td">${val}</td>`;
      }).join('');

      const chkCell = this.o.selectable
        ? `<td class="dt-td-check"><input type="checkbox" class="dt-rchk" value="${rid}" ${sel ? 'checked' : ''}></td>`
        : '';
      const expCell = this.o.expandRender
        ? `<td class="dt-td"><button class="dt-expand-btn${exp ? ' dt-expand-open' : ''}" data-id="${rid}" title="Détails">▶</button></td>`
        : '';

      let rowHtml = `<tr class="${rcls}" data-id="${rid}">${chkCell}${cells}${expCell}</tr>`;

      if (exp && this.o.expandRender) {
        rowHtml += `<tr class="dt-expand-row"><td class="dt-td" colspan="${colspan}">${this.o.expandRender(row)}</td></tr>`;
      }

      return rowHtml;
    }).join('');

    tbody.innerHTML = html;
    this._bindBodyEvents(tbody);
    this._syncSelectAll();
  }

  _bindBodyEvents(tbody) {
    // Row checkboxes
    tbody.querySelectorAll('.dt-rchk').forEach(chk => {
      chk.addEventListener('change', e => {
        const rid = e.target.value;
        const row = this._filtered.find(r => String(r[this.o.idKey]) === String(rid));
        if (!row) return;
        if (e.target.checked) this._selected.add(row[this.o.idKey]);
        else this._selected.delete(row[this.o.idKey]);
        this._updateBulkBar();
        this._syncSelectAll();
        // update row class without full re-render
        const tr = e.target.closest('tr');
        if (tr) tr.classList.toggle('dt-row-selected', e.target.checked);
      });
    });

    // Expand buttons
    tbody.querySelectorAll('.dt-expand-btn').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        const rid = btn.dataset.id;
        const row = this._filtered.find(r => String(r[this.o.idKey]) === String(rid));
        if (!row) return;
        const key = row[this.o.idKey];
        if (this._expanded.has(key)) this._expanded.delete(key);
        else this._expanded.add(key);
        this._renderBody();
      });
    });

    // Inline edit (double-click editable cells)
    if (this.o.onEdit) {
      tbody.querySelectorAll('.dt-editable').forEach(td => {
        td.addEventListener('dblclick', () => this._startEdit(td));
      });
    }
  }

  _syncSelectAll() {
    const allChk = document.getElementById(`${this.cid}-chk-all`);
    if (!allChk) return;
    const total    = this._filtered.length;
    const selCount = this._filtered.filter(r => this._selected.has(r[this.o.idKey])).length;
    allChk.checked       = total > 0 && selCount === total;
    allChk.indeterminate = selCount > 0 && selCount < total;
  }

  // ── Inline Edit ───────────────────────────────────────────────────────────

  _startEdit(td) {
    if (td.querySelector('input,select')) return;   // already editing

    const raw   = td.dataset.raw;
    const id    = td.dataset.id;
    const key   = td.dataset.key;
    const col   = this.o.columns.find(c => c.key === key);
    const orig  = td.innerHTML;

    const rawEsc = escapeHtml(raw || '');
    td.innerHTML = `<input class="dt-edit-input" type="${col?.inputType || 'text'}" value="${rawEsc}">`;
    const inp = td.querySelector('input');
    inp.focus();
    inp.select();

    const commit = async () => {
      const newVal = inp.value;
      if (newVal === raw) { td.innerHTML = orig; return; }
      td.innerHTML = '<span style="opacity:.55;font-size:11px">Enregistrement…</span>';
      try {
        await this.o.onEdit(id, key, newVal);
        // Update in-memory data
        const rowIdx = this._data.findIndex(r => String(r[this.o.idKey]) === String(id));
        if (rowIdx !== -1) this._data[rowIdx][key] = newVal;
        const filtIdx = this._filtered.findIndex(r => String(r[this.o.idKey]) === String(id));
        if (filtIdx !== -1) this._filtered[filtIdx][key] = newVal;
        // Re-render cell
        td.dataset.raw = newVal;
        const row = this._data.find(r => String(r[this.o.idKey]) === String(id));
        td.innerHTML = col?.render ? col.render(row) : this._esc(newVal);
        if (typeof toast === 'function') toast(t('dt.inline_saved'), 'ok');
      } catch(e) {
        td.innerHTML = orig;
        if (typeof toast === 'function') toast('Erreur: ' + e.message, 'err');
      }
    };

    inp.addEventListener('blur', commit);
    inp.addEventListener('keydown', e => {
      if (e.key === 'Enter')  { e.preventDefault(); inp.blur(); }
      if (e.key === 'Escape') { inp.removeEventListener('blur', commit); td.innerHTML = orig; }
    });
  }

  // ── Bulk Bar ──────────────────────────────────────────────────────────────

  _updateBulkBar() {
    const bar = document.getElementById(`${this.cid}-bulk`);
    const cnt = document.getElementById(`${this.cid}-sel-count`);
    if (!bar) return;
    bar.style.display = this._selected.size > 0 ? 'flex' : 'none';
    if (cnt) cnt.textContent = `${this._selected.size} sélectionné(s)`;
  }

  // ── Footer ────────────────────────────────────────────────────────────────

  _updateFooter() {
    const foot = document.getElementById(`${this.cid}-foot`);
    if (!foot) return;
    const total = this._data.length;
    const shown = this._filtered.length;
    foot.textContent = shown === total
      ? `${total} enregistrement${total !== 1 ? 's' : ''}`
      : `${shown} résultat${shown !== 1 ? 's' : ''} sur ${total}`;
  }

  // ── CSV Export ────────────────────────────────────────────────────────────

  _exportCSV() {
    const cols = this._visCols();
    const header = cols.map(c => `"${c.label.replace(/"/g,'""')}"`).join(',');
    const rows = this._filtered.map(row =>
      cols.map(col => {
        const raw = row[col.key];
        // Strip HTML tags from render output, fallback to raw value
        const val = String(raw ?? '').replace(/<[^>]+>/g, '').replace(/"/g, '""');
        return `"${val}"`;
      }).join(',')
    );
    const csv  = '﻿' + [header, ...rows].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url  = URL.createObjectURL(blob);
    const a    = Object.assign(document.createElement('a'), {
      href: url,
      download: `${this.o.exportFilename}_${new Date().toISOString().slice(0, 10)}.csv`,
    });
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    if (typeof toast === 'function') toast(t('msg.export_done'), 'ok');
  }

  // ── Print / PDF ───────────────────────────────────────────────────────────

  _print() {
    const cols    = this._visCols();
    const headers = cols.map(c => `<th>${escapeHtml(c.label)}</th>`).join('');
    const rows    = this._filtered.map(row => {
      const cells = cols.map(col => {
        const raw = row[col.key];
        const val = col.render ? col.render(row) : this._esc(raw ?? '—');
        // Strip complex HTML for print
        const clean = String(val).replace(/<(?!b>|\/b>|strong>|\/strong>|span[^>]*>|\/span>)[^>]+>/gi, '');
        return `<td>${clean}</td>`;
      }).join('');
      return `<tr>${cells}</tr>`;
    }).join('');

    const win = window.open('', '_blank', 'width=900,height=700');
    if (!win) { if (typeof toast === 'function') toast(t('msg.popup_blocked'), 'err'); return; }
    win.document.write(`<!DOCTYPE html><html lang="fr"><head>
      <meta charset="UTF-8">
      <title>SOFEM — ${this.o.exportFilename}</title>
      <style>
        * { box-sizing: border-box; margin: 0; padding: 0; }
        body { font-family: 'Segoe UI', Arial, sans-serif; font-size: 11px; color: #111; padding: 20px; }
        h2 { color: #1F5AA0; font-size: 16px; margin-bottom: 4px; }
        .meta { color: #666; font-size: 10px; margin-bottom: 14px; }
        table { width: 100%; border-collapse: collapse; margin-top: 8px; }
        th { background: #1F5AA0; color: #fff; padding: 6px 10px; text-align: left; font-size: 10px; text-transform: uppercase; letter-spacing: .5px; }
        td { padding: 5px 10px; border-bottom: 1px solid #e5e7eb; }
        tr:nth-child(even) td { background: #f9fafb; }
        @media print { body { padding: 0; } }
      </style>
    </head><body>
      <h2>SOFEM ERP — ${this.o.exportFilename}</h2>
      <div class="meta">Généré le ${new Date().toLocaleDateString('fr-FR', { dateStyle: 'full' })} · ${this._filtered.length} enregistrement(s)</div>
      <table><thead><tr>${headers}</tr></thead><tbody>${rows}</tbody></table>
    </body></html>`);
    win.document.close();
    setTimeout(() => win.print(), 300);
  }

  // ── Utility ───────────────────────────────────────────────────────────────

  _esc(v) {
    return String(v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  }
}
