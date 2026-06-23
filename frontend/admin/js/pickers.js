// ── ENTITY PICKERS (type-to-search: client / fournisseur / produit / materiau) ──
// Reusable typeahead: render with entityPickerHTML(type, idField), the chosen id
// lands in a hidden input (#idField); the visible box (#idField-q) shows "CODE — Nom".
// Read the selection with pickerValue(idField). Lists are fetched once and cached.

(function injectPickerStyle() {
  if (document.getElementById('epick-style')) return;
  const s = document.createElement('style');
  s.id = 'epick-style';
  s.textContent = '.epick-sug div:hover{background:var(--primary-g,rgba(255,255,255,.06))}';
  (document.head || document.documentElement).appendChild(s);
})();

const _PICKER_SOURCES = {
  client:      { url: '/api/clients' },
  fournisseur: { url: '/api/fournisseurs' },
  produit:     { url: '/api/produits' },
  materiau:    { url: '/api/materiaux' },
};
const _PICKER_CACHE = {};

function _pickLabel(r) {
  const code = r.code ? r.code + ' — ' : '';
  return code + (r.nom || r.raison_sociale || r.designation || ('#' + r.id));
}

async function _pickerData(type) {
  if (_PICKER_CACHE[type]) return _PICKER_CACHE[type];
  const src = _PICKER_SOURCES[type];
  if (!src) return [];
  let rows = await api(src.url).catch(() => []);
  if (!Array.isArray(rows)) rows = rows.items || rows.data || rows.rows || [];
  const list = rows.filter(r => r && r.id != null).map(r => ({ id: r.id, label: _pickLabel(r) }));
  _PICKER_CACHE[type] = list;
  return list;
}

function clearPickerCache(type) {
  if (type) delete _PICKER_CACHE[type];
  else Object.keys(_PICKER_CACHE).forEach(k => delete _PICKER_CACHE[k]);
}

function entityPickerHTML(type, idField, opts) {
  opts = opts || {};
  const inp = 'padding:7px;border:1px solid var(--border);border-radius:6px;background:var(--bg);color:var(--text);font-size:12px;width:100%';
  const vl = (opts.valueLabel || '').replace(/"/g, '&quot;');
  return `<div style="position:relative">
    <input type="hidden" id="${idField}" value="${opts.value || ''}">
    <input type="text" id="${idField}-q" autocomplete="off" placeholder="${opts.placeholder || 'Rechercher…'}" value="${vl}"
      oninput="pickerInput('${type}','${idField}',this)" onfocus="pickerInput('${type}','${idField}',this)"
      onblur="setTimeout(function(){pickerClose('${idField}')},150)" style="${inp}">
    <div id="${idField}-sug" class="epick-sug" style="display:none;position:absolute;z-index:60;left:0;right:0;top:100%;background:var(--bg2);border:1px solid var(--border);border-radius:6px;max-height:220px;overflow:auto;box-shadow:0 6px 16px rgba(0,0,0,.25)"></div>
  </div>`;
}

async function pickerInput(type, idField, inp) {
  const list = await _pickerData(type);
  const term = (inp.value || '').toLowerCase().trim();
  const matches = (term ? list.filter(x => x.label.toLowerCase().includes(term)) : list).slice(0, 40);
  const box = document.getElementById(idField + '-sug');
  if (!box) return;
  document.getElementById(idField).value = '';  // typing invalidates the selection until re-picked
  box.innerHTML = matches.length
    ? matches.map(m => `<div style="padding:7px 9px;cursor:pointer;font-size:12px;border-bottom:1px solid var(--border)" onmousedown="pickerPick('${idField}',${m.id},'${m.label.replace(/'/g, "\\'")}')">${m.label}</div>`).join('')
    : '<div style="padding:7px 9px;color:var(--muted);font-size:11px">Aucun résultat</div>';
  box.style.display = '';
}

function pickerPick(idField, id, label) {
  const h = document.getElementById(idField);
  if (h) h.value = id;
  const qb = document.getElementById(idField + '-q');
  if (qb) qb.value = label;
  pickerClose(idField);
}

function pickerClose(idField) {
  const b = document.getElementById(idField + '-sug');
  if (b) b.style.display = 'none';
}

function pickerValue(idField) {
  const v = document.getElementById(idField);
  return v && v.value ? +v.value : null;
}

function pickerReset(idField) {
  const h = document.getElementById(idField); if (h) h.value = '';
  const qb = document.getElementById(idField + '-q'); if (qb) qb.value = '';
  pickerClose(idField);
}
