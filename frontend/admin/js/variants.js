// ── VARIANTES (variant configuration) ────────────────────────────────
// Define a configurable product's characteristics + values, then configure a
// variant → variant_key + price delta + extra BOM + final price (pricing tie-in).

let _vpid = null;
let _vchars = [];

function _vMoney(v) {
  return (Number(v) || 0).toLocaleString('fr-FR', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
}

function loadVariants() {
  const host = $('var-body');
  if (!host) return;
  host.innerHTML = `
    <div class="sec" style="padding:14px;margin-bottom:14px">
      <div style="display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap">
        <div class="fg" style="margin:0;min-width:240px"><label>Produit configurable</label>
          ${entityPickerHTML('produit', 'var-pid', { placeholder: 'Rechercher produit…' })}
        </div>
        <button class="btn" onclick="loadProductConfig()">Charger</button>
        <button class="btn btn-ghost" onclick="addCharacteristic()">+ Caractéristique</button>
      </div>
    </div>
    <div id="var-config"></div>`;
}

async function loadProductConfig() {
  _vpid = +$('var-pid').value || null;
  if (!_vpid) return toast('Saisissez un produit ID', 'err');
  const el = $('var-config');
  el.innerHTML = '<div class="loading"><div class="spin"></div></div>';
  try {
    const d = await api(`/api/variants/product/${_vpid}/config`);
    _vchars = d.characteristics || [];
    const manage = _vchars.map(c => {
      const vals = (c.values || []).map(v => `<tr style="border-top:1px solid var(--border)">
        <td style="padding:4px 8px;font-family:'IBM Plex Mono',monospace">${v.value}</td>
        <td style="padding:4px 8px">${v.label || ''}</td>
        <td style="padding:4px 8px;text-align:right">${v.price_delta > 0 ? '+' : ''}${_vMoney(v.price_delta)}</td>
        <td style="padding:4px 8px">${v.materiau_id ? 'M#' + v.materiau_id + ' ×' + _vMoney(v.materiau_qty) : '—'}</td>
        <td style="padding:4px 8px;text-align:right"><button class="oc-act red" onclick="deleteValue(${v.id})">🗑</button></td>
      </tr>`).join('') || '<tr><td colspan="5" style="padding:6px;color:var(--muted);font-size:11px">Aucune valeur</td></tr>';
      return `<div class="sec" style="padding:12px;margin-bottom:10px">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:.4rem">
          <div><b>${c.label || c.code}</b> <span style="font-family:'IBM Plex Mono',monospace;font-size:11px;color:var(--muted)">${c.code}</span>${c.required ? '' : ' <span style="font-size:9px;color:var(--muted)">(opt.)</span>'}</div>
          <div style="display:flex;gap:6px">
            <button class="oc-act green" onclick="openCharValModal(${c.id})">+ Valeur</button>
            <button class="oc-act red" onclick="deleteCharacteristic(${c.id})">Suppr.</button>
          </div>
        </div>
        <table style="width:100%;border-collapse:collapse;font-size:12px">
          <thead style="color:var(--muted)"><tr><th style="text-align:left;padding:4px 8px">VALEUR</th>
          <th style="text-align:left;padding:4px 8px">LIBELLÉ</th><th style="text-align:right;padding:4px 8px">Δ PRIX</th>
          <th style="text-align:left;padding:4px 8px">BOM EXTRA</th><th></th></tr></thead><tbody>${vals}</tbody></table>
      </div>`;
    }).join('') || '<div style="padding:16px;color:var(--muted)">Aucune caractéristique — ajoutez-en une.</div>';

    const configurator = _vchars.length ? `
      <div class="sec" style="padding:14px;margin-top:6px">
        <div style="font-weight:600;margin-bottom:.6rem">🧩 Configurateur</div>
        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px">
          ${_vchars.map(c => `<div class="fg" style="margin:0"><label>${c.label || c.code}</label>
            <select class="var-sel" data-code="${c.code}" style="padding:7px;border:1px solid var(--border);border-radius:6px;background:var(--bg);color:var(--text);font-size:12px;width:100%">
              ${c.required ? '' : '<option value="">—</option>'}
              ${(c.values || []).map(v => `<option value="${v.value}">${v.label || v.value}${v.price_delta ? ` (${v.price_delta > 0 ? '+' : ''}${_vMoney(v.price_delta)})` : ''}</option>`).join('')}
            </select></div>`).join('')}
          <div class="fg" style="margin:0"><label>Prix de base</label><input type="number" id="var-base" value="100" step="0.001" style="padding:7px;border:1px solid var(--border);border-radius:6px;background:var(--bg);color:var(--text);font-size:12px;width:100%"></div>
        </div>
        <div style="margin-top:.6rem;display:flex;gap:8px;align-items:center"><button class="btn" onclick="configureVariant()">Configurer</button>
          <div id="var-result" style="font-size:12px"></div></div>
      </div>` : '';
    el.innerHTML = manage + configurator;
  } catch (e) { el.innerHTML = `<div style="padding:16px;color:var(--red)">Erreur: ${e.message}</div>`; }
}

async function addCharacteristic() {
  if (!_vpid) return toast('Chargez d\'abord un produit', 'err');
  const code = prompt('Code caractéristique (ex: COULEUR) :', '');
  if (!code) return;
  try {
    await api('/api/variants/characteristics', 'POST', { produit_id: _vpid, code, label: prompt('Libellé :', code) || code });
    toast('Caractéristique ajoutée ✓', 'ok'); loadProductConfig();
  } catch (e) { toast('Erreur: ' + e.message, 'err'); }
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
    loadProductConfig();
  } catch (e) { toast('Erreur: ' + e.message, 'err'); }
}

async function deleteCharacteristic(cid) {
  if (!confirm('Supprimer cette caractéristique et ses valeurs ?')) return;
  try { await api(`/api/variants/characteristics/${cid}`, 'DELETE'); loadProductConfig(); }
  catch (e) { toast('Erreur: ' + e.message, 'err'); }
}

async function deleteValue(vid) {
  try { await api(`/api/variants/values/${vid}`, 'DELETE'); loadProductConfig(); }
  catch (e) { toast('Erreur: ' + e.message, 'err'); }
}

async function configureVariant() {
  const selections = {};
  document.querySelectorAll('.var-sel').forEach(s => { if (s.value) selections[s.dataset.code] = s.value; });
  try {
    const r = await api('/api/variants/configure', 'POST', {
      produit_id: _vpid, selections,
      base_price: parseFloat($('var-base').value) || 0, quantity: 1,
    });
    const bom = (r.bom_extra || []).map(b => `M#${b.materiau_id}×${_vMoney(b.quantity)}`).join(', ') || '—';
    const px = r.pricing ? ` · <b style="color:var(--green)">PU net ${_vMoney(r.pricing.unit_price)}</b>` : '';
    $('var-result').innerHTML = `<span style="font-family:'IBM Plex Mono',monospace">${r.variant_key || '(vide)'}</span> · Δ ${_vMoney(r.price_delta)} · BOM extra: ${bom}${px}`;
  } catch (e) { toast('Erreur: ' + e.message, 'err'); }
}

window.pageLoaders = window.pageLoaders || {};
window.pageLoaders['variants'] = loadVariants;
