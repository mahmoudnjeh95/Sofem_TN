// ── ÉCHÉANCIERS (client payment-installment plans) ───────────────────
// Per-client plan that splits the outstanding balance into scheduled lines
// (mixed instruments). Generate → confirm a preview → encaisser each line.
// A confirmed line stays PLANIFIE until "encaissé", then it materialises into
// a real encaissement (allocated FIFO) — tracked like any other payment.

const _ECH_INSTRUMENTS = [['TRAITE', 'Traite / LCR'], ['CHEQUE', 'Chèque'], ['VIREMENT', 'Virement'], ['ESPECES', 'Espèces']];
const _ECH_NEED_REF = new Set(['TRAITE', 'CHEQUE']);

function _echMoney(v) {
  return (Number(v) || 0).toLocaleString('fr-FR', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
}

function _echNextMonthISO() {
  const d = new Date();
  d.setMonth(d.getMonth() + 1);
  return d.toISOString().slice(0, 10);
}

async function openEcheancier(clientId, clientNom) {
  $('ech-client-id').value = clientId;
  $('ech-client-nom').textContent = clientNom || '—';
  $('ech-premiere').value = _echNextMonthISO();
  $('ech-acompte').value = '0';
  $('ech-nb').value = '3';
  $('ech-me').value = '';
  $('ech-periode').value = '1';
  $('ech-mode').value = 'NB';
  echModeChanged();
  $('ech-preview-wrap').style.display = 'none';
  $('ech-confirm-btn').style.display = 'none';
  $('ech-lignes').innerHTML = '';
  $('ech-plans').innerHTML = '<div style="padding:10px;color:var(--muted);font-size:11px">Chargement…</div>';
  $('ech-total-du').textContent = '0.000';
  $('ech-total').value = '';
  openModal('m-echeancier');
  try {
    const data = await api(`/api/echeanciers/open-invoices?client_id=${clientId}`);
    const total = Number(data.total_du || 0);
    $('ech-total-du').textContent = _echMoney(total);
    $('ech-total').value = total ? total.toFixed(3) : '';
  } catch (e) { /* leave blank */ }
  loadEchPlans(clientId);
}

function echModeChanged() {
  const mode = $('ech-mode').value;
  $('ech-nb-wrap').style.display = mode === 'NB' ? '' : 'none';
  $('ech-me-wrap').style.display = mode === 'MONTANT' ? '' : 'none';
}

async function echGenerate() {
  const body = {
    client_id: +$('ech-client-id').value,
    montant_total: parseFloat($('ech-total').value) || 0,
    mode: $('ech-mode').value,
    nb_echeances: parseInt($('ech-nb').value, 10) || 0,
    montant_echeance: parseFloat($('ech-me').value) || 0,
    premiere_echeance: $('ech-premiere').value,
    periode_mois: parseInt($('ech-periode').value, 10) || 1,
    acompte: parseFloat($('ech-acompte').value) || 0,
    instrument_defaut: $('ech-instrument').value,
  };
  if (!body.montant_total) return toast('Saisissez le montant à échelonner', 'err');
  if (!body.premiere_echeance) return toast('Saisissez la première échéance', 'err');
  try {
    const res = await api('/api/echeanciers/preview', 'POST', body);
    $('ech-lignes').innerHTML = '';
    (res.lignes || []).forEach(l => echAddLigne(l));
    $('ech-preview-wrap').style.display = '';
    $('ech-confirm-btn').style.display = '';
    echRefreshTotals();
  } catch (e) { toast('Erreur génération: ' + e.message, 'err'); }
}

function echAddLigne(l) {
  l = l || { date_echeance: $('ech-premiere').value, montant: 0, instrument: $('ech-instrument').value, reference: '', banque: '' };
  const inp = 'padding:6px;border:1px solid var(--border);border-radius:6px;background:var(--bg);color:var(--text);font-size:12px;width:100%';
  const tr = document.createElement('tr');
  tr.className = 'ech-ligne-row';
  tr.innerHTML = `
    <td style="padding:3px;color:var(--muted)" class="ech-l-rang"></td>
    <td style="padding:3px"><input type="date" class="ech-l-date" value="${escapeHtml((l.date_echeance || '').slice(0, 10))}" style="${inp}"></td>
    <td style="padding:3px"><input type="number" class="ech-l-montant" min="0" step="0.001" value="${(+l.montant || 0).toFixed(3)}" oninput="echRefreshTotals()" style="${inp};text-align:right"></td>
    <td style="padding:3px"><select class="ech-l-inst" onchange="echRefreshTotals()" style="${inp}">
      ${_ECH_INSTRUMENTS.map(m => `<option value="${m[0]}" ${escapeHtml(m[0] === (l.instrument || 'TRAITE') ? 'selected' : '')}>${m[1]}</option>`).join('')}
    </select></td>
    <td style="padding:3px"><input class="ech-l-ref" placeholder="N° traite/chèque" value="${escapeHtml(l.reference || '')}" style="${inp}"></td>
    <td style="padding:3px"><input class="ech-l-banque" placeholder="Banque" value="${escapeHtml(l.banque || '')}" style="${inp}"></td>
    <td style="padding:3px"><button type="button" class="oc-act red" onclick="this.closest('tr').remove();echRefreshTotals()" title="Retirer">×</button></td>`;
  $('ech-lignes').appendChild(tr);
  echRefreshTotals();
}

function echReadLignes() {
  return [...document.querySelectorAll('.ech-ligne-row')].map((r, i) => ({
    rang: i + 1,
    date_echeance: r.querySelector('.ech-l-date').value,
    montant: parseFloat(r.querySelector('.ech-l-montant').value) || 0,
    instrument: r.querySelector('.ech-l-inst').value,
    reference: r.querySelector('.ech-l-ref').value.trim(),
    banque: r.querySelector('.ech-l-banque').value.trim(),
  }));
}

function echRefreshTotals() {
  const total = parseFloat($('ech-total').value) || 0;
  const lignes = echReadLignes();
  document.querySelectorAll('.ech-ligne-row').forEach((r, i) => { r.querySelector('.ech-l-rang').textContent = i + 1; });
  const somme = lignes.reduce((s, l) => s + l.montant, 0);
  const ecart = somme - total;
  $('ech-sum-total').textContent = total.toFixed(3);
  $('ech-sum-lignes').textContent = somme.toFixed(3);
  const e = $('ech-sum-ecart');
  e.textContent = ecart.toFixed(3);
  const balanced = Math.abs(ecart) < 0.001;
  e.style.color = balanced ? 'var(--green)' : 'var(--red)';
  $('ech-confirm-btn').disabled = !balanced;
  $('ech-confirm-btn').style.opacity = balanced ? '1' : '.5';
}

function echBalanceLast() {
  const rows = [...document.querySelectorAll('.ech-ligne-row')];
  if (!rows.length) return;
  const total = parseFloat($('ech-total').value) || 0;
  const last = rows[rows.length - 1].querySelector('.ech-l-montant');
  const othersSum = rows.slice(0, -1).reduce((s, r) => s + (parseFloat(r.querySelector('.ech-l-montant').value) || 0), 0);
  last.value = Math.max(0, total - othersSum).toFixed(3);
  echRefreshTotals();
}

async function echConfirm() {
  const lignes = echReadLignes().filter(l => l.montant > 0);
  if (!lignes.length) return toast('Aucune échéance', 'err');
  const bad = lignes.find(l => _ECH_NEED_REF.has(l.instrument) && !l.reference);
  if (bad) return toast(`N° ${bad.instrument.toLowerCase()} requis (ligne ${bad.rang})`, 'err');
  const body = {
    client_id: +$('ech-client-id').value,
    montant_total: parseFloat($('ech-total').value) || 0,
    periode_mois: parseInt($('ech-periode').value, 10) || 1,
    acompte: parseFloat($('ech-acompte').value) || 0,
    lignes,
  };
  try {
    await api('/api/echeanciers', 'POST', body);
    toast('Échéancier confirmé ✓', 'ok');
    $('ech-preview-wrap').style.display = 'none';
    $('ech-confirm-btn').style.display = 'none';
    $('ech-lignes').innerHTML = '';
    loadEchPlans(body.client_id);
    loadCreances?.();
  } catch (e) { toast('Erreur: ' + e.message, 'err'); }
}

async function loadEchPlans(clientId) {
  const el = $('ech-plans');
  try {
    const plans = await api(`/api/echeanciers?client_id=${clientId}`);
    if (!plans || !plans.length) {
      el.innerHTML = '<div style="padding:8px;color:var(--muted);font-size:11px">Aucun plan existant pour ce client.</div>';
      return;
    }
    el.innerHTML = '<div class="oc-chip-label" style="margin-bottom:.4rem">Plans existants</div>' + plans.map(p => {
      const enc = Number(p.montant_encaisse || 0), tot = Number(p.montant_total || 0);
      const pct = tot > 0 ? Math.round(enc / tot * 100) : 0;
      const stColor = p.statut === 'SOLDE' ? 'var(--green)' : p.statut === 'ANNULE' ? 'var(--muted)' : 'var(--accent)';
      return `<div style="border:1px solid var(--border);border-radius:6px;padding:8px 10px;margin-bottom:6px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
          <div>
            <b style="font-family:'IBM Plex Mono',monospace;font-size:12px">${escapeHtml(p.numero)}</b>
            <span style="font-size:11px;color:${stColor};margin-left:6px">${p.statut}</span>
            <span style="font-size:11px;color:var(--muted);margin-left:8px">${_echMoney(enc)} / ${_echMoney(tot)} TND (${pct}%)</span>
          </div>
          <div style="display:flex;gap:6px">
            <button class="oc-act" onclick="echViewPlan(${p.id},this)">👁 Lignes</button>
            ${p.statut !== 'ANNULE' && p.statut !== 'SOLDE' ? `<button class="oc-act red" onclick="echCancelPlan(${p.id},${clientId})">Annuler</button>` : ''}
          </div>
        </div>
        <div class="ech-plan-lignes" id="ech-plan-${p.id}" style="display:none;margin-top:8px"></div>
      </div>`;
    }).join('');
  } catch (e) {
    el.innerHTML = `<div style="padding:8px;color:var(--red);font-size:11px">Erreur: ${e.message}</div>`;
  }
}

async function echViewPlan(planId, btn) {
  const box = $(`ech-plan-${planId}`);
  if (!box) return;
  if (box.style.display !== 'none') { box.style.display = 'none'; return; }
  box.style.display = '';
  box.innerHTML = '<div style="color:var(--muted);font-size:11px">Chargement…</div>';
  try {
    const p = await api(`/api/echeanciers/${planId}`);
    const today = new Date().toISOString().slice(0, 10);
    box.innerHTML = `<table style="width:100%;font-size:11px;border-collapse:collapse">
      <thead><tr style="text-align:left;color:var(--muted)">
        <th style="padding:4px">#</th><th style="padding:4px">Échéance</th><th style="padding:4px;text-align:right">Montant</th>
        <th style="padding:4px">Instrument</th><th style="padding:4px">N°</th><th style="padding:4px">Statut</th><th></th></tr></thead>
      <tbody>${(p.lignes || []).map(l => {
        const pending = (l.statut === 'PLANIFIE' || l.statut === 'PLACE');
        const late = pending && (l.date_echeance || '').slice(0, 10) < today;
        const stc = l.statut === 'ENCAISSE' ? 'var(--green)' : l.statut === 'ANNULE' ? 'var(--muted)' : late ? 'var(--red)' : 'var(--accent)';
        const lbl = { PLACE: 'À encaisser', PLANIFIE: 'Planifiée', ENCAISSE: 'Encaissée', ANNULE: 'Annulée' }[l.statut] || l.statut;
        return `<tr style="border-top:1px solid var(--border)">
          <td style="padding:4px">${escapeHtml(l.rang)}</td>
          <td style="padding:4px">${escapeHtml((l.date_echeance || '').slice(0, 10))}</td>
          <td style="padding:4px;text-align:right">${_echMoney(l.montant)}</td>
          <td style="padding:4px">${escapeHtml(l.instrument)}</td>
          <td style="padding:4px;font-family:'IBM Plex Mono',monospace">${escapeHtml(l.reference || '—')}</td>
          <td style="padding:4px;color:${stc}">${lbl}${late ? ' (retard)' : ''}</td>
          <td style="padding:4px;text-align:right">${pending
            ? `<button class="oc-act green" onclick="echEncaisser(${planId},${l.id})">💶 Encaisser</button>` : ''}</td>
        </tr>`;
      }).join('')}</tbody></table>`;
  } catch (e) { box.innerHTML = `<div style="color:var(--red);font-size:11px">Erreur: ${e.message}</div>`; }
}

async function echEncaisser(planId, ligneId) {
  if (!confirm('Confirmer la réception de cette échéance ? Le montant sera affecté aux factures du client.')) return;
  try {
    await api(`/api/echeanciers/${planId}/lignes/${ligneId}/encaisser`, 'POST', {});
    toast('Échéance encaissée ✓', 'ok');
    const clientId = +$('ech-client-id').value;
    $(`ech-plan-${planId}`).style.display = 'none';
    loadEchPlans(clientId);
    loadCreances?.();
  } catch (e) { toast('Erreur: ' + e.message, 'err'); }
}

async function echCancelPlan(planId, clientId) {
  if (!confirm('Annuler ce plan ? Les échéances déjà encaissées restent acquises ; seules les échéances planifiées seront annulées.')) return;
  try {
    await api(`/api/echeanciers/${planId}`, 'DELETE');
    toast('Plan annulé', 'ok');
    loadEchPlans(clientId);
    loadCreances?.();
  } catch (e) { toast('Erreur: ' + e.message, 'err'); }
}
