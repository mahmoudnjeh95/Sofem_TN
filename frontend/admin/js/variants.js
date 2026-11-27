// ── VARIANTES (variant configuration) ────────────────────────────────
// Define a configurable product's characteristics + values, then configure a
// variant → variant_key + price delta + extra BOM + final price (pricing tie-in).

let _vpid = null;
let _vchars = [];
let _varAllData = [];

function _vMoney(v) {
  return (Number(v) || 0).toLocaleString('fr-FR', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
}

function _renderCharBlock(c) {
  const vals = (c.values || []).map(v => `<tr style="border-top:1px solid var(--border)">
    <td style="padding:4px 8px;font-family:'IBM Plex Mono',monospace">${v.value}</td>
    <td style="padding:4px 8px">${escapeHtml(v.label || '')}</td>
    <td style="padding:4px 8px;text-align:right">${escapeHtml(v.price_delta > 0 ? '+' : '')}${_vMoney(v.price_delta)}</td>
    <td style="padding:4px 8px">${v.materiau_id ? 'M#' + v.materiau_id + ' ×' + _vMoney(v.materiau_qty) : '—'}</td>
    <td style="padding:4px 8px;text-align:right"><button class="oc-act red" onclick="deleteValue(${v.id})">🗑</button></td>
  </tr>`).join('') || '<tr><td colspan="5" style="padding:6px;color:var(--muted);font-size:11px">Aucune valeur</td></tr>';
  return `<div class="sec" style="padding:12px;margin-bottom:10px">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:.4rem">
      <div><b>${escapeHtml(c.label || c.code)}</b> <span style="font-family:'IBM Plex Mono',monospace;font-size:11px;color:var(--muted)">${escapeHtml(c.code)}</span>${c.required ? '' : ' <span style="font-size:9px;color:var(--muted)">(opt.)</span>'}</div>
      <div style="display:flex;gap:6px">
        <button class="oc-act green" onclick="openCharValModal(${c.id})">+ Valeur</button>
        <button class="oc-act red" onclick="deleteCharacteristic(${c.id})">Suppr.</button>
      </div>
    </div>
    <table style="width:100%;border-collapse:collapse;font-size:12px">
      <thead style="color:var(--muted)"><tr>
        <th style="text-align:left;padding:4px 8px">VALEUR</th>
        <th style="text-align:left;padding:4px 8px">LIBELLÉ</th>
        <th style="text-align:right;padding:4px 8px">Δ PRIX</th>
        <th style="text-align:left;padding:4px 8px">BOM EXTRA</th>
        <th></th>
      </tr></thead><tbody>${vals}</tbody>
    </table>
  </div>`;
}

function _renderConfiguratorBlock(chars, pid) {
  if (!chars.length) return '';
  return `<div class="sec" style="padding:14px;margin-top:6px;overflow:visible">
    <div style="font-weight:600;margin-bottom:.6rem">🧩 Configurateur</div>
    <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;overflow:visible">
      ${chars.map(c => {
        const vals = c.values || [];
        const opts = vals.length
          ? (c.required ? '' : '<option value="">—</option>') +
            vals.map(v => `<option value="${v.value}">${escapeHtml(v.label || v.value)}${v.price_delta ? ` (${escapeHtml(v.price_delta > 0 ? '+' : '')}${_vMoney(v.price_delta)})` : ''}</option>`).join('')
          : '<option value="">— aucune valeur (ajoutez-en) —</option>';
        return `<div class="fg" style="margin:0;position:relative;z-index:10"><label>${escapeHtml(c.label || c.code)}</label>
        <select class="var-sel" data-code="${escapeHtml(c.code)}" data-pid="${pid}" data-required="${escapeHtml(c.required ? 1 : 0)}" data-novals="${vals.length ? 0 : 1}"
          style="padding:7px;border:1px solid var(--border);border-radius:6px;background:var(--bg);color:var(--text);font-size:12px;width:100%;position:relative;z-index:20">
          ${opts}
        </select></div>`;
      }).join('')}
      <div class="fg" style="margin:0"><label>Prix de base</label>
        <input type="number" class="var-base-input" data-pid="${pid}" value="100" step="0.001"
          style="padding:7px;border:1px solid var(--border);border-radius:6px;background:var(--bg);color:var(--text);font-size:12px;width:100%">
      </div>
    </div>
    <div style="margin-top:.6rem;display:flex;gap:8px;align-items:center">
      <button class="btn" onclick="configureVariantFor(${pid})">Configurer</button>
      <div id="var-result-${pid}" style="font-size:12px"></div>
    </div>
  </div>`;
}

function _renderProductBlock(p) {
  const chars = p.characteristics || [];
  const charsHtml = chars.map(c => _renderCharBlock(c)).join('') ||
    '<div style="padding:10px;color:var(--muted);font-size:12px">Aucune caractéristique — ajoutez-en une.</div>';
  return `<div class="sec var-prod-block" id="var-prod-${p.id}" style="padding:14px;margin-bottom:14px">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:.75rem">
      <div>
        <span class="of-num" style="font-size:13px">${escapeHtml(p.code)}</span>
        <span style="font-weight:600;margin-left:.5rem">${escapeHtml(p.nom)}</span>
      </div>
      <button class="oc-act green" onclick="addCharacteristicFor(${p.id})">+ Caractéristique</button>
    </div>
    <div id="var-chars-${p.id}">${charsHtml}</div>
    ${_renderConfiguratorBlock(chars, p.id)}
  </div>`;
}

function _filterVariants() {
  const pid = +($('var-filter-pid')?.value || 0);
  document.querySelectorAll('.var-prod-block').forEach(el => {
    el.style.display = (!pid || el.id === `var-prod-${pid}`) ? '' : 'none';
  });
  if (pid) {
    const el = document.getElementById(`var-prod-${pid}`);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

async function loadVariants() {
  const host = $('var-body');
  if (!host) return;
  host.innerHTML = '<div class="loading"><div class="spin"></div></div>';
  try {
    _varAllData = await api('/api/variants/all') || [];
    const opts = _varAllData.map(p =>
      `<option value="${p.id}">${escapeHtml(p.code)} — ${escapeHtml(p.nom)}</option>`
    ).join('');
    const blocks = _varAllData.map(_renderProductBlock).join('') ||
      '<div style="padding:2rem;color:var(--muted);text-align:center">Aucun produit</div>';
    host.innerHTML = `
      <div class="sec" style="padding:12px;margin-bottom:14px">
        <div style="display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap">
          <div class="fg" style="margin:0;min-width:280px"><label>Filtrer par produit</label>
            <select id="var-filter-pid" onchange="_filterVariants()"
              style="padding:7px;border:1px solid var(--border);border-radius:6px;background:var(--bg);color:var(--text);font-size:12px;width:100%">
              <option value="">— Tous les produits —</option>
              ${opts}
            </select>
          </div>
        </div>
      </div>
      <div id="var-all-blocks">${blocks}</div>`;
  } catch (e) {
    host.innerHTML = `<div style="padding:2rem;color:var(--red)">Erreur: ${e.message}</div>`;
  }
}

async function loadProductConfig() {
  _vpid = +$('var-pid')?.value || null;
  if (!_vpid) { const el = $('var-config'); if (el) el.innerHTML = ''; return; }
  const el = $('var-config');
  if (!el) return;
  el.innerHTML = '<div class="loading"><div class="spin"></div></div>';
  try {
    const d = await api(`/api/variants/product/${_vpid}/config`);
    _vchars = d.characteristics || [];
    const manage = _vchars.map(c => _renderCharBlock(c, _vpid)).join('') ||
      '<div style="padding:16px;color:var(--muted)">Aucune caractéristique — ajoutez-en une.</div>';
    el.innerHTML = manage + _renderConfiguratorBlock(_vchars, _vpid);
  } catch (e) { el.innerHTML = `<div style="padding:16px;color:var(--red)">Erreur: ${e.message}</div>`; }
}

async function addCharacteristicFor(pid) {
  const code = prompt('Code caractéristique (ex: COULEUR) :', '');
  if (!code) return;
  try {
    await api('/api/variants/characteristics', 'POST', { produit_id: pid, code, label: prompt('Libellé :', code) || code });
    toast('Caractéristique ajoutée ✓', 'ok');
    loadVariants();
  } catch (e) { toast('Erreur: ' + e.message, 'err'); }
}

async function addCharacteristic() {
  if (!_vpid) return toast('Chargez d\'abord un produit', 'err');
  await addCharacteristicFor(_vpid);
}

function openCharValModal(cid) {
  $('cv-char-id').value = cid;
  $('cv-value').value = '';
  $('cv-label').value = '';
  $('cv-delta').value = '0';
  $('cv-matqty').value = '0';
  pickerReset('cv-mat');
  openModal('m-charval');
}

async function saveCharVal() {
  const cid = +$('cv-char-id').value;
  const value = $('cv-value').value.trim();
  if (!value) return toast('Valeur requise', 'err');
  const body = {
    characteristic_id: cid, value,
    label: $('cv-label').value.trim() || value,
    price_delta: parseFloat($('cv-delta').value) || 0,
  };
  const mid = pickerValue('cv-mat');
  if (mid) { body.materiau_id = mid; body.materiau_qty = parseFloat($('cv-matqty').value) || 0; }
  try {
    await api('/api/variants/values', 'POST', body);
    toast('Valeur ajoutée ✓', 'ok');
    closeModal('m-charval');
    loadVariants();
  } catch (e) { toast('Erreur: ' + e.message, 'err'); }
}

async function deleteCharacteristic(cid) {
  if (!confirm('Supprimer cette caractéristique et ses valeurs ?')) return;
  try { await api(`/api/variants/characteristics/${cid}`, 'DELETE'); loadVariants(); }
  catch (e) { toast('Erreur: ' + e.message, 'err'); }
}

async function deleteValue(vid) {
  try { await api(`/api/variants/values/${vid}`, 'DELETE'); loadVariants(); }
  catch (e) { toast('Erreur: ' + e.message, 'err'); }
}

async function configureVariantFor(pid) {
  const missing = [...document.querySelectorAll(`.var-sel[data-pid="${pid}"][data-required="1"][data-novals="1"]`)]
    .map(s => s.dataset.code);
  if (missing.length) {
    return toast(`Ajoutez d'abord au moins une valeur pour : ${missing.join(', ')} (bouton « + Valeur »)`, 'err');
  }
  const selections = {};
  document.querySelectorAll(`.var-sel[data-pid="${pid}"]`).forEach(s => {
    if (s.value) selections[s.dataset.code] = s.value;
  });
  const baseInput = document.querySelector(`.var-base-input[data-pid="${pid}"]`);
  const basePrice = parseFloat(baseInput?.value || 0);
  try {
    const r = await api('/api/variants/configure', 'POST', {
      produit_id: pid, selections, base_price: basePrice, quantity: 1,
    });
    const bom = (r.bom_extra || []).map(b => `M#${b.materiau_id}×${_vMoney(b.quantity)}`).join(', ') || '—';
    const px = r.pricing ? ` · <b style="color:var(--green)">PU net ${_vMoney(r.pricing.unit_price)}</b>` : '';
    const resultEl = document.getElementById(`var-result-${pid}`);
    if (resultEl) resultEl.innerHTML = `<span style="font-family:'IBM Plex Mono',monospace">${escapeHtml(r.variant_key || '(vide)')}</span> · Δ ${_vMoney(r.price_delta)} · BOM extra: ${bom}${px}`;
  } catch (e) { toast('Erreur: ' + e.message, 'err'); }
}

async function configureVariant() {
  if (!_vpid) return;
  await configureVariantFor(_vpid);
}

window.pageLoaders = window.pageLoaders || {};
window.pageLoaders['variants'] = loadVariants;
