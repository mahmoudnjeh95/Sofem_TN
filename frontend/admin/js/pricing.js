// ── TARIFICATION (pricing procedure — condition records) ─────────────
// Manage condition records (base / volume discount / customer discount /
// surcharge) and simulate a line price through the cascade.

const _PC_TYPE = {
  BASE: 'Prix de base', REMISE_VOLUME: 'Remise volume',
  REMISE_CLIENT: 'Remise client', MAJORATION: 'Majoration',
};

function _pcMoney(v) {
  return (Number(v) || 0).toLocaleString('fr-FR', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
}

async function loadPricing() {
  const host = $('pricing-body');
  if (!host) return;
  host.innerHTML = '<div class="loading"><div class="spin"></div></div>';
  try {
    const conds = await api('/api/pricing/conditions');
    const inp = 'padding:7px;border:1px solid var(--border);border-radius:6px;background:var(--bg);color:var(--text);font-size:12px';
    const rows = (conds || []).map(c => `<tr style="border-top:1px solid var(--border)">
      <td style="padding:6px 8px">${escapeHtml(_PC_TYPE[c.condition_type] || c.condition_type)}</td>
      <td style="padding:6px 8px">${c.client_nom ? escapeHtml(c.client_nom) : '<span style="color:var(--muted)">tous</span>'}</td>
      <td style="padding:6px 8px">${c.produit_id ? 'P#' + c.produit_id : c.materiau_id ? 'M#' + c.materiau_id : '<span style="color:var(--muted)">tous</span>'}${escapeHtml(c.variant_key ? ' · ' + c.variant_key : '')}</td>
      <td style="padding:6px 8px;text-align:right">${_pcMoney(c.min_qty)}</td>
      <td style="padding:6px 8px;text-align:right;font-weight:600">${_pcMoney(c.value)}${escapeHtml(c.value_type === 'PERCENT' ? ' %' : ' ' + (c.devise || 'TND'))}</td>
      <td style="padding:6px 8px;color:var(--muted)">${escapeHtml(c.notes || '')}</td>
      <td style="padding:6px 8px;text-align:right"><button class="oc-act red" onclick="deletePriceCondition(${c.id})">🗑</button></td>
    </tr>`).join('') || '<tr><td colspan="7" style="padding:18px;text-align:center;color:var(--muted)">Aucune condition. Le prix de base s\'applique tel quel.</td></tr>';

    host.innerHTML = `
      <div class="sec" style="padding:14px;margin-bottom:14px">
        <div style="font-weight:600;margin-bottom:.6rem">🧮 Simulateur de prix</div>
        <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;align-items:end">
          <div class="fg" style="margin:0"><label>Prix de base (HT)</label><input type="number" id="pc-sim-base" step="0.001" style="${inp};width:100%" value="100"></div>
          <div class="fg" style="margin:0"><label>Quantité</label><input type="number" id="pc-sim-qty" step="0.001" style="${inp};width:100%" value="1"></div>
          <div class="fg" style="margin:0"><label>Client (opt.)</label>${entityPickerHTML('client', 'pc-sim-client', { placeholder: 'Rechercher client…' })}</div>
          <div class="fg" style="margin:0"><label>Produit (opt.)</label>${entityPickerHTML('produit', 'pc-sim-prod', { placeholder: 'Rechercher produit…' })}</div>
        </div>
        <div style="margin-top:.6rem;display:flex;gap:8px;align-items:center">
          <button class="btn" onclick="simulatePrice()">Calculer</button>
          <div id="pc-sim-result" style="font-size:12px"></div>
        </div>
      </div>
      <div class="sec" style="padding:14px">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:.5rem">
          <div style="font-weight:600">Conditions tarifaires</div>
          <button class="btn" onclick="openPriceCondition()">+ Nouvelle condition</button>
        </div>
        <table style="width:100%;border-collapse:collapse;font-size:12px">
          <thead style="color:var(--muted)"><tr>
            <th style="text-align:left;padding:6px 8px">TYPE</th><th style="text-align:left;padding:6px 8px">CLIENT</th>
            <th style="text-align:left;padding:6px 8px">CIBLE</th><th style="text-align:right;padding:6px 8px">QTÉ MIN</th>
            <th style="text-align:right;padding:6px 8px">VALEUR</th><th style="text-align:left;padding:6px 8px">NOTE</th><th></th>
          </tr></thead><tbody>${rows}</tbody>
        </table>
      </div>`;
  } catch (e) {
    host.innerHTML = `<div style="padding:16px;color:var(--red)">Erreur: ${e.message}</div>`;
  }
}

async function simulatePrice() {
  try {
    const r = await api('/api/pricing/quote', 'POST', {
      base_price: parseFloat($('pc-sim-base').value) || 0,
      quantity: parseFloat($('pc-sim-qty').value) || 1,
      client_id: $('pc-sim-client').value ? +$('pc-sim-client').value : null,
      produit_id: $('pc-sim-prod').value ? +$('pc-sim-prod').value : null,
    });
    const steps = (r.steps || []).map(s => `${escapeHtml(_PC_TYPE[s.type] || s.type)}${s.delta != null ? ` (${s.delta > 0 ? '+' : ''}${_pcMoney(s.delta)})` : ''} → ${_pcMoney(s.unit)}`).join(' · ');
    $('pc-sim-result').innerHTML = `<b style="color:var(--green)">PU net : ${_pcMoney(r.unit_price)}</b> · Total : ${_pcMoney(r.total)} <span style="color:var(--muted)">| ${steps}</span>`;
  } catch (e) { toast('Erreur: ' + e.message, 'err'); }
}

function openPriceCondition() {
  $('pc-type').value = 'REMISE_CLIENT';
  ['pc-client', 'pc-prod', 'pc-mat'].forEach(pickerReset);
  ['pc-variant', 'pc-notes'].forEach(id => $(id).value = '');
  $('pc-minqty').value = '0';
  $('pc-value').value = '';
  $('pc-valtype').value = 'PERCENT';
  openModal('m-pricecond');
}

async function savePriceCondition() {
  const body = {
    condition_type: $('pc-type').value,
    value_type: $('pc-valtype').value,
    value: parseFloat($('pc-value').value) || 0,
    min_qty: parseFloat($('pc-minqty').value) || 0,
    client_id: $('pc-client').value ? +$('pc-client').value : null,
    produit_id: $('pc-prod').value ? +$('pc-prod').value : null,
    materiau_id: $('pc-mat').value ? +$('pc-mat').value : null,
    variant_key: $('pc-variant').value.trim() || null,
    notes: $('pc-notes').value.trim() || null,
  };
  try {
    await api('/api/pricing/conditions', 'POST', body);
    toast('Condition créée ✓', 'ok');
    closeModal('m-pricecond');
    loadPricing();
  } catch (e) { toast('Erreur: ' + e.message, 'err'); }
}

async function deletePriceCondition(id) {
  if (!confirm('Supprimer cette condition tarifaire ?')) return;
  try {
    await api(`/api/pricing/conditions/${id}`, 'DELETE');
    toast('Supprimée', 'ok');
    loadPricing();
  } catch (e) { toast('Erreur: ' + e.message, 'err'); }
}

window.pageLoaders = window.pageLoaders || {};
window.pageLoaders['pricing'] = loadPricing;
