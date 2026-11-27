// ── DÉCLARATION TVA (monthly VAT return) ─────────────────────────
// TVA collectée (sales) vs TVA déductible (purchases) → TVA à payer.

function _tvaMoney(v) {
  return (Number(v) || 0).toLocaleString('fr-FR', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
}

const _TVA_MOIS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin',
  'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];

function initTvaSelectors() {
  const moisSel = $('tva-mois');
  const anneeSel = $('tva-annee');
  if (moisSel && !moisSel.dataset.init) {
    const now = new Date();
    moisSel.innerHTML = _TVA_MOIS.map((m, i) =>
      `<option value="${i + 1}" ${i === now.getMonth() ? 'selected' : ''}>${m}</option>`).join('');
    const y = now.getFullYear();
    anneeSel.innerHTML = '';
    for (let yr = y; yr >= y - 5; yr--) {
      anneeSel.innerHTML += `<option value="${yr}" ${yr === y ? 'selected' : ''}>${yr}</option>`;
    }
    moisSel.dataset.init = '1';
    moisSel.onchange = loadTva;
    anneeSel.onchange = loadTva;
  }
}

async function loadTva() {
  initTvaSelectors();
  const month = $('tva-mois') ? $('tva-mois').value : (new Date().getMonth() + 1);
  const year = $('tva-annee') ? $('tva-annee').value : new Date().getFullYear();
  try {
    const d = await api(`/api/tva/declaration?year=${year}&month=${month}`);
    renderTvaSummary(d);
    renderTvaDetail('tva-ventes', d.detail_ventes || [], 'Aucune vente sur la période');
    renderTvaDetail('tva-achats', d.detail_achats || [], 'Aucun achat sur la période');
  } catch (e) {
    toast('Erreur TVA: ' + e.message, 'err');
  }
}

function renderTvaSummary(d) {
  const el = $('tva-summary');
  if (!el) return;
  const due = Number(d.tva_due) || 0;
  const dueColor = due > 0 ? 'var(--red)' : 'var(--green)';
  const dueLabel = due >= 0 ? 'TVA À PAYER' : 'CRÉDIT REPORTABLE';
  const card = (label, val, sub, color) => `
    <div class="sec" style="padding:14px">
      <div style="font-size:9px;font-family:'IBM Plex Mono',monospace;color:var(--muted);letter-spacing:.5px">${label}</div>
      <div style="font-size:22px;font-weight:700;color:${color || 'var(--text)'};margin-top:4px">${val}</div>
      <div style="font-size:9px;color:var(--muted);margin-top:2px">${sub || ''}</div>
    </div>`;
  el.innerHTML =
    card('TVA COLLECTÉE', _tvaMoney(d.tva_collectee) + ' TND', `Ventes HT: ${_tvaMoney(d.ventes?.base_ht)} · ${d.ventes?.nb || 0} factures`, 'var(--blue)') +
    card('TVA DÉDUCTIBLE', _tvaMoney(d.tva_deductible) + ' TND', `Achats HT: ${_tvaMoney(d.achats?.base_ht)} · ${d.achats?.nb || 0} factures`, '#F59E0B') +
    card(dueLabel, _tvaMoney(Math.abs(due)) + ' TND', `Période ${String(d.periode?.month).padStart(2, '0')}/${d.periode?.year}`, dueColor);
}

function renderTvaDetail(containerId, rows, emptyMsg) {
  const el = $(containerId);
  if (!el) return;
  if (!rows.length) {
    el.innerHTML = `<div style="padding:16px;text-align:center;color:var(--muted);font-size:11px">${emptyMsg}</div>`;
    return;
  }
  el.innerHTML = `<table style="width:100%;border-collapse:collapse;font-size:11px">
    <thead><tr style="color:var(--muted);font-size:9px;text-align:right;border-bottom:1px solid var(--border)">
      <th style="padding:6px;text-align:left">N°</th><th style="padding:6px;text-align:left">DATE</th>
      <th style="padding:6px;text-align:left">TIERS</th><th style="padding:6px">HT</th>
      <th style="padding:6px">TVA</th><th style="padding:6px">TTC</th>
    </tr></thead>
    <tbody>${rows.map(r => `<tr style="border-bottom:1px solid var(--border)">
      <td style="padding:6px;font-family:'IBM Plex Mono',monospace">${escapeHtml(r.numero || '—')}${r.source === 'RECEPTION' ? ' <span style="font-family:inherit;font-size:8px;background:#F59E0B22;color:#F59E0B;padding:1px 5px;border-radius:4px;font-weight:600">réception</span>' : ''}</td>
      <td style="padding:6px">${escapeHtml((r.date_facture || '').slice(0, 10))}</td>
      <td style="padding:6px">${escapeHtml(r.tiers || '—')}</td>
      <td style="padding:6px;text-align:right">${_tvaMoney(r.montant_ht)}</td>
      <td style="padding:6px;text-align:right;font-weight:600">${_tvaMoney(r.montant_tva)}</td>
      <td style="padding:6px;text-align:right">${_tvaMoney(r.montant_ttc)}</td>
    </tr>`).join('')}</tbody></table>`;
}

window.pageLoaders = window.pageLoaders || {};
window.pageLoaders['tva'] = loadTva;
