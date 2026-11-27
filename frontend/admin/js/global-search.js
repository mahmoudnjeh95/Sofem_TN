// ── global-search.js — Ctrl+K spotlight search ──────────
(function() {
  let _cache = null, _cacheTs = 0;
  const CACHE_TTL = 5 * 60_000; // 5-minute data cache

  // ── Inject overlay on DOM ready ───────────────────────
  window.addEventListener('DOMContentLoaded', () => {
    const div = document.createElement('div');
    div.innerHTML = `
      <div id="gs-overlay" class="gs-overlay" style="display:none" onclick="if(event.target===this)_gsClose()">
        <div class="gs-box">
          <div class="gs-input-row">
            <span style="font-size:16px;flex-shrink:0">🔍</span>
            <input id="gs-input" type="text" class="gs-input"
              placeholder="Rechercher OF, matériau, client, BL…"
              autocomplete="off" oninput="_gsSearch(this.value)">
            <span class="gs-kbd">ESC</span>
          </div>
          <div id="gs-results" class="gs-results">
            <div class="gs-hint">Tapez pour rechercher…</div>
          </div>
          <div class="gs-footer">
            <span>↑↓ naviguer</span>
            <span class="gs-sep">·</span>
            <span>↵ ouvrir</span>
            <span class="gs-sep">·</span>
            <span>ESC fermer</span>
          </div>
        </div>
      </div>`;
    document.body.appendChild(div.firstElementChild);
  });

  // ── Keyboard shortcuts ────────���───────────────────────
  document.addEventListener('keydown', e => {
    // Ctrl+K / Cmd+K → open search
    if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
      e.preventDefault();
      const ov = document.getElementById('gs-overlay');
      if (ov?.style.display === 'none') _gsOpen(); else _gsClose();
      return;
    }
    const ov = document.getElementById('gs-overlay');
    if (!ov || ov.style.display === 'none') return;
    if (e.key === 'Escape') { e.stopPropagation(); _gsClose(); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); _gsNavigate(1); }
    if (e.key === 'ArrowUp')   { e.preventDefault(); _gsNavigate(-1); }
    if (e.key === 'Enter') {
      const active = document.querySelector('.gs-item.gs-active');
      if (active) { e.preventDefault(); active.click(); }
    }
  });

  // ── Open ──────────────────────────────────────────────
  window._gsOpen = function() {
    const ov = document.getElementById('gs-overlay');
    if (!ov) return;
    ov.style.display = 'flex';
    const inp = document.getElementById('gs-input');
    if (inp) { inp.value = ''; inp.focus(); }
    const res = document.getElementById('gs-results');
    if (res) res.innerHTML = '<div class="gs-hint">Tapez pour rechercher…</div>';
    _gsFetchData();
  };

  window._gsClose = function() {
    const ov = document.getElementById('gs-overlay');
    if (ov) ov.style.display = 'none';
  };

  // ── Fetch & cache data ────────���───────────────────────
  async function _gsFetchData() {
    if (_cache && Date.now() - _cacheTs < CACHE_TTL) return;
    try {
      const [r1, r2, r3, r4] = await Promise.allSettled([
        api('/api/of?limit=150'),
        api('/api/materiaux'),
        api('/api/clients'),
        api('/api/bl')
      ]);
      _cache = {
        ofs:     r1.status === 'fulfilled' ? (r1.value || []) : [],
        mats:    r2.status === 'fulfilled' ? (r2.value || []) : [],
        clients: r3.status === 'fulfilled' ? (r3.value || []) : [],
        bls:     r4.status === 'fulfilled' ? (r4.value || []) : []
      };
      _cacheTs = Date.now();
    } catch(_) {}
  }

  // ── Search ────────────────��───────────────────────────
  window._gsSearch = function(q) {
    const res = document.getElementById('gs-results');
    if (!res) return;
    q = (q || '').trim().toLowerCase();
    if (!q) { res.innerHTML = '<div class="gs-hint">Tapez pour rechercher…</div>'; return; }
    if (!_cache) { res.innerHTML = '<div class="gs-hint">Chargement des données…</div>'; return; }

    const items = [];

    // OFs
    for (const of_ of _cache.ofs) {
      if ((of_.numero||'').toLowerCase().includes(q) ||
          (of_.produit_nom||'').toLowerCase().includes(q) ||
          (of_.client_nom||'').toLowerCase().includes(q)) {
        const statusLbl = {IN_PROGRESS:'En cours',COMPLETED:'Terminé',DRAFT:'Brouillon',APPROVED:'Approuvé',CANCELLED:'Annulé'}[of_.statut] || of_.statut;
        items.push({
          icon: '🏭', type: 'OF',
          title: of_.numero,
          sub: `${of_.produit_nom} · ${statusLbl}${of_.client_nom ? ' · ' + of_.client_nom : ''}`,
          action() {
            _gsClose();
            navigate('orders');
            setTimeout(() => {
              const s = document.getElementById('search-of');
              if (s) { s.value = of_.numero; if (typeof searchOF === 'function') searchOF(); }
            }, 250);
          }
        });
      }
    }

    // Materials
    for (const m of _cache.mats) {
      if ((m.nom||'').toLowerCase().includes(q) || (m.reference||'').toLowerCase().includes(q)) {
        const alert = parseFloat(m.stock_actuel) <= parseFloat(m.stock_minimum) ? ' ⚠️' : '';
        items.push({
          icon: '📦', type: 'Matériau',
          title: m.nom + alert,
          sub: `${m.reference ? 'Réf: ' + m.reference + ' · ' : ''}Stock: ${m.stock_actuel} / ${m.stock_minimum} ${m.unite}`,
          action() { _gsClose(); navigate('materials'); }
        });
      }
    }

    // Clients
    for (const c of _cache.clients) {
      if ((c.nom||'').toLowerCase().includes(q) || (c.code||'').toLowerCase().includes(q)) {
        items.push({
          icon: '🤝', type: 'Client',
          title: c.nom,
          sub: `Code: ${c.code||'—'}${c.email ? ' · ' + c.email : ''}`,
          action() { _gsClose(); navigate('clients'); }
        });
      }
    }

    // BLs
    for (const bl of _cache.bls) {
      if ((bl.bl_numero||'').toLowerCase().includes(q) ||
          (bl.destinataire||'').toLowerCase().includes(q) ||
          (bl.of_numero||'').toLowerCase().includes(q)) {
        items.push({
          icon: '📋', type: 'BL',
          title: bl.bl_numero,
          sub: `${bl.destinataire||'—'} · ${bl.statut}`,
          action() { _gsClose(); navigate('bl'); }
        });
      }
    }

    if (!items.length) {
      res.innerHTML = '<div class="gs-hint">Aucun résultat pour <strong style="color:var(--text)">' + q + '</strong></div>';
      return;
    }

    const visible = items.slice(0, 12);
    res.innerHTML = visible.map((item, i) => `
      <div class="gs-item${i===0?' gs-active':''}" data-idx="${i}" onclick="_gsItemClick(${i})">
        <span class="gs-item-icon">${item.icon}</span>
        <div class="gs-item-text">
          <div class="gs-item-title">${escapeHtml(item.title)}</div>
          <div class="gs-item-sub">${escapeHtml(item.sub)}</div>
        </div>
        <span class="gs-item-badge">${item.type}</span>
      </div>`).join('');
    if (items.length > 12) {
      res.insertAdjacentHTML('beforeend', `<div class="gs-hint">${items.length - 12} résultats supplémentaires — affinez la recherche</div>`);
    }
    res._items = visible;
  };

  // ── Arrow key navigation ──────────────────────────────
  window._gsNavigate = function(dir) {
    const els = document.querySelectorAll('.gs-item');
    if (!els.length) return;
    let cur = -1;
    els.forEach((el, i) => { if (el.classList.contains('gs-active')) cur = i; });
    els.forEach(el => el.classList.remove('gs-active'));
    const next = Math.max(0, Math.min(els.length - 1, cur + dir));
    els[next].classList.add('gs-active');
    els[next].scrollIntoView({ block: 'nearest' });
  };

  window._gsItemClick = function(idx) {
    const res = document.getElementById('gs-results');
    res?._items?.[idx]?.action();
  };

  // Expose cache invalidation so page loads can refresh it
  window._gsInvalidateCache = function() { _cache = null; _cacheTs = 0; };
})();
