/**
 * SOFEM FilterBar Component
 * Reusable filter bar with search, dropdowns, date ranges, and chip display
 */

class FilterBar {
  constructor(options = {}) {
    console.log('[FilterBar.constructor] Creating new instance with options:', options);
    this.id = options.id || 'filter-bar-' + Math.random().toString(36).substr(2, 9);
    this.sections = options.sections || {};
    this.onChange = options.onChange || (() => {});
    this.debounceMs = options.debounceMs || 300;
    this.state = {};
    this.debounceTimers = {};
    this.container = null; // Store reference to container element
    console.log('[FilterBar.constructor] ✓ Instance created with ID:', this.id);
  }

  /**
   * Initialize filter bar in a container
   * @param {string} containerId - HTML container ID
   * @param {Object} filters - Configuration of filters { name, type, label, options?, placeholder? }
   */
  init(containerId, filters = []) {
    console.log(`[FilterBar.init] ========== START ==========`);
    console.log(`[FilterBar.init] ContainerId: ${containerId}`);
    console.log(`[FilterBar.init] Filters count: ${filters.length}`);
    console.log(`[FilterBar.init] Searching for element...`);
    
    const container = document.getElementById(containerId);
    console.log(`[FilterBar.init] Container found: ${!!container}`);
    
    if (!container) {
      console.error(`[FilterBar.init] ❌ Container not found: ${containerId}`);
      console.log(`[FilterBar.init] All elements in document:`, document.querySelectorAll('[id*="filter"]').length);
      return;
    }
    
    console.log(`[FilterBar.init] ✓ Container found:`, container);
    console.log(`[FilterBar.init] Container HTML before:`, container.innerHTML);
    
    const html = this.render(filters);
    console.log(`[FilterBar.init] ✓ HTML rendered, length: ${html.length} chars`);
    console.log(`[FilterBar.init] HTML content:`, html.substring(0, 200) + '...');
    
    container.innerHTML = html;
    console.log(`[FilterBar.init] ✓ HTML inserted into DOM`);
    console.log(`[FilterBar.init] Container HTML after:`, container.innerHTML.substring(0, 200) + '...');
    
    // Store container reference for scoped event listener attachment
    this.container = container;
    
    this.attachEventListeners(filters);
    console.log(`[FilterBar.init] ✓ Event listeners attached`);
    console.log(`[FilterBar.init] ========== END ==========`);
  }

  /**
   * Render filter bar HTML with inline styling
   */
  render(filters = []) {
    console.log('[FilterBar.render] Starting HTML render for', filters.length, 'filters');
    
    // Use unique ID for this filter bar instance
    const clearBtnId = `filter-clear-${this.id}`;
    const chipsId = `filter-chips-${this.id}`;
    
    let html = `<div class="filter-bar" style="background:var(--bg2);border:1px solid var(--border);border-radius:6px;padding:1rem;margin-bottom:1rem">
      <div class="filter-controls" style="display:flex;gap:.75rem;flex-wrap:wrap;align-items:flex-end">`;

    filters.forEach((f, idx) => {
      console.log(`[FilterBar.render] Rendering filter ${idx}:`, f.name, f.type);
      if (f.type === 'text') {
        html += this.renderTextFilter(f);
      } else if (f.type === 'select') {
        html += this.renderSelectFilter(f);
      } else if (f.type === 'date') {
        html += this.renderDateFilter(f);
      } else if (f.type === 'daterange') {
        html += this.renderDateRangeFilter(f);
      } else if (f.type === 'multiselect') {
        html += this.renderMultiSelectFilter(f);
      } else if (f.type === 'numberrange') {
        html += this.renderNumberRangeFilter(f);
      }
    });

    html += `
        <button class="filter-clear-btn" id="${clearBtnId}" title="Réinitialiser tous les filtres" style="background:transparent;border:1px solid var(--border);color:var(--muted);font-family:'IBM Plex Mono',monospace;font-size:9px;padding:.5rem .75rem;border-radius:4px;cursor:pointer;text-transform:uppercase;letter-spacing:.5px;transition:all .15s;white-space:nowrap">✕ Réinitialiser</button>
      </div>
      <div class="filter-chips" id="${chipsId}" style="display:flex;flex-wrap:wrap;gap:.5rem;margin-top:.75rem;min-height:0"></div>
    </div>`;
    
    console.log('[FilterBar.render] ✓ HTML generation complete, length:', html.length);
    return html;
  }

  renderTextFilter(f) {
    return `
      <div class="filter-group" style="display:flex;flex-direction:column;gap:.25rem;min-width:150px">
        <input type="text" 
          id="filter-${f.name}" 
          class="filter-input" 
          placeholder="${f.placeholder || 'Rechercher...'}"
          data-filter-name="${f.name}"
          data-filter-type="text"
          style="background:var(--bg3);border:1px solid var(--border);color:var(--text);padding:.5rem .75rem;border-radius:4px;font-family:inherit;font-size:11px;transition:all .15s">
      </div>`;
  }

  renderSelectFilter(f) {
    let opts = '<option value="">— Tous —</option>';
    if (f.options) {
      f.options.forEach((opt) => {
        const value = typeof opt === 'string' ? opt : opt.value;
        const label = typeof opt === 'string' ? opt : opt.label;
        opts += `<option value="${value}">${label}</option>`;
      });
    }
    return `
      <div class="filter-group" style="display:flex;flex-direction:column;gap:.25rem;min-width:150px">
        <label style="font-size:10px;color:var(--muted);font-family:'IBM Plex Mono',monospace;text-transform:uppercase;letter-spacing:.5px">${escapeHtml(f.label)}</label>
        <select id="filter-${escapeHtml(f.name)}" 
          class="filter-select" 
          data-filter-name="${f.name}"
          data-filter-type="select"
          style="background:var(--bg3);border:1px solid var(--border);color:var(--text);padding:.5rem .75rem;border-radius:4px;font-family:inherit;font-size:11px;cursor:pointer;transition:all .15s">
          ${opts}
        </select>
      </div>`;
  }

  renderDateFilter(f) {
    return `
      <div class="filter-group" style="display:flex;flex-direction:column;gap:.25rem;min-width:150px">
        <label style="font-size:10px;color:var(--muted);font-family:'IBM Plex Mono',monospace;text-transform:uppercase;letter-spacing:.5px">${escapeHtml(f.label)}</label>
        <input type="date" 
          id="filter-${f.name}" 
          class="filter-date" 
          data-filter-name="${f.name}"
          data-filter-type="date"
          style="background:var(--bg3);border:1px solid var(--border);color:var(--text);padding:.5rem .75rem;border-radius:4px;font-family:inherit;font-size:11px;cursor:pointer;transition:all .15s">
      </div>`;
  }

  renderDateRangeFilter(f) {
    return `
      <div class="filter-group" style="display:flex;flex-direction:column;gap:.25rem;min-width:150px">
        <label style="font-size:10px;color:var(--muted);font-family:'IBM Plex Mono',monospace;text-transform:uppercase;letter-spacing:.5px">${escapeHtml(f.label)}</label>
        <div style="display:flex;gap:0.5rem;align-items:center;">
          <input type="date" 
            id="filter-${f.name}-start" 
            class="filter-date" 
            placeholder="Début"
            data-filter-name="${f.name}_start"
            data-filter-type="daterange"
            style="background:var(--bg3);border:1px solid var(--border);color:var(--text);padding:.5rem .75rem;border-radius:4px;font-family:inherit;font-size:11px;cursor:pointer;transition:all .15s;flex:1">
          <span style="color:var(--muted);font-size:11px">à</span>
          <input type="date" 
            id="filter-${f.name}-end" 
            class="filter-date" 
            placeholder="Fin"
            data-filter-name="${f.name}_end"
            data-filter-type="daterange"
            style="background:var(--bg3);border:1px solid var(--border);color:var(--text);padding:.5rem .75rem;border-radius:4px;font-family:inherit;font-size:11px;cursor:pointer;transition:all .15s;flex:1">
        </div>
      </div>`;
  }

  renderMultiSelectFilter(f) {
    const opts = f.options ? f.options.map((opt) => {
      const value = typeof opt === 'string' ? opt : opt.value;
      const label = typeof opt === 'string' ? opt : opt.label;
      return `<div class="ms-option">
        <input type="checkbox" value="${value}" id="ms-${escapeHtml(f.name)}-${value}">
        <label for="ms-${escapeHtml(f.name)}-${value}">${label}</label>
      </div>`;
    }).join('') : '';
    
    return `
      <div class="filter-group" style="display:flex;flex-direction:column;gap:.25rem;min-width:180px;position:relative">
        <label style="font-size:10px;color:var(--muted);font-family:'IBM Plex Mono',monospace;text-transform:uppercase;letter-spacing:.5px">${escapeHtml(f.label)}</label>
        <button class="ms-trigger" data-filter-name="${escapeHtml(f.name)}" data-filter-type="multiselect" 
          style="background:var(--bg3);border:1px solid var(--border);color:var(--text);padding:.5rem .75rem;border-radius:4px;font-family:inherit;font-size:11px;cursor:pointer;transition:all .15s;text-align:left;display:flex;justify-content:space-between;align-items:center;">
          <span>Sélectionner...</span>
          <span style="font-size:9px">▼</span>
        </button>
        <div class="ms-dropdown" style="display:none;position:absolute;top:100%;left:0;right:0;background:var(--bg3);border:1px solid var(--border);border-radius:4px;z-index:100;margin-top:.25rem;max-height:200px;overflow-y:auto;box-shadow:0 4px 12px rgba(0,0,0,.3)">
          <div style="padding:.5rem">
            ${opts}
          </div>
        </div>
      </div>`;
  }

  renderNumberRangeFilter(f) {
    return `
      <div class="filter-group" style="display:flex;flex-direction:column;gap:.25rem;min-width:150px">
        <label style="font-size:10px;color:var(--muted);font-family:'IBM Plex Mono',monospace;text-transform:uppercase;letter-spacing:.5px">${escapeHtml(f.label)}</label>
        <div style="display:flex;gap:0.5rem;align-items:center;">
          <input type="number" 
            id="filter-${f.name}-min" 
            class="filter-number" 
            placeholder="Min"
            data-filter-name="${f.name}_min"
            data-filter-type="numberrange"
            style="background:var(--bg3);border:1px solid var(--border);color:var(--text);padding:.5rem .75rem;border-radius:4px;font-family:inherit;font-size:11px;transition:all .15s;flex:1">
          <span style="color:var(--muted);font-size:11px">-</span>
          <input type="number" 
            id="filter-${f.name}-max" 
            class="filter-number" 
            placeholder="Max"
            data-filter-name="${f.name}_max"
            data-filter-type="numberrange"
            style="background:var(--bg3);border:1px solid var(--border);color:var(--text);padding:.5rem .75rem;border-radius:4px;font-family:inherit;font-size:11px;transition:all .15s;flex:1">
        </div>
      </div>`;
  }

  attachEventListeners(filters) {
    // Use container-scoped queries instead of document-wide to avoid cross-contamination
    if (!this.container) {
      console.warn('[FilterBar.attachEventListeners] No container reference available');
      return;
    }

    // Text inputs (debounced) - SCOPED to container
    this.container.querySelectorAll('input[data-filter-type="text"]').forEach((el) => {
      el.addEventListener('input', (e) => this.handleTextInput(e));
    });

    // Select dropdowns (immediate) - SCOPED to container
    this.container.querySelectorAll('select[data-filter-type="select"]').forEach((el) => {
      el.addEventListener('change', (e) => this.handleSelectChange(e));
    });

    // Date inputs (immediate) - SCOPED to container
    this.container.querySelectorAll('input[data-filter-type="date"]').forEach((el) => {
      el.addEventListener('change', (e) => this.handleDateChange(e));
    });

    // Date range inputs (immediate) - SCOPED to container
    this.container.querySelectorAll('input[data-filter-type="daterange"]').forEach((el) => {
      el.addEventListener('change', (e) => this.handleDateChange(e));
    });

    // Number range inputs (immediate) - SCOPED to container
    this.container.querySelectorAll('input[data-filter-type="numberrange"]').forEach((el) => {
      el.addEventListener('change', (e) => this.handleNumberChange(e));
    });

    // Multi-select dropdowns - SCOPED to container
    this.container.querySelectorAll('button[data-filter-type="multiselect"]').forEach((btn) => {
      const name = btn.getAttribute('data-filter-name');
      const dropdown = btn.nextElementSibling;
      btn.addEventListener('click', () => {
        dropdown.style.display = dropdown.style.display === 'none' ? 'block' : 'none';
      });
      
      if (dropdown) {
        dropdown.querySelectorAll('input[type="checkbox"]').forEach((checkbox) => {
          checkbox.addEventListener('change', (e) => this.handleMultiSelectChange(e, name));
        });
      }
    });

    // Clear all button - SCOPED to container
    const clearBtnId = `filter-clear-${this.id}`;
    const clearBtn = document.getElementById(clearBtnId);
    if (clearBtn) {
      clearBtn.addEventListener('click', () => this.clearAll());
    }
  }

  handleNumberChange(e) {
    const name = e.target.getAttribute('data-filter-name');
    const value = e.target.value;
    this.state[name] = value || null;
    this.emitChange();
    this.updateChips();
  }

  handleMultiSelectChange(e, fieldName) {
    if (!this.state[fieldName]) {
      this.state[fieldName] = [];
    }
    const value = e.target.value;
    if (e.target.checked) {
      if (!this.state[fieldName].includes(value)) {
        this.state[fieldName].push(value);
      }
    } else {
      this.state[fieldName] = this.state[fieldName].filter(v => v !== value);
      if (this.state[fieldName].length === 0) {
        delete this.state[fieldName];
      }
    }
    this.emitChange();
    this.updateChips();
  }

  handleTextInput(e) {
    const name = e.target.getAttribute('data-filter-name');
    const value = e.target.value.trim();

    clearTimeout(this.debounceTimers[name]);
    this.debounceTimers[name] = setTimeout(() => {
      this.state[name] = value || null;
      this.emitChange();
      this.updateChips();
    }, this.debounceMs);
  }

  handleSelectChange(e) {
    const name = e.target.getAttribute('data-filter-name');
    const value = e.target.value;
    this.state[name] = value || null;
    this.emitChange();
    this.updateChips();
  }

  handleDateChange(e) {
    const name = e.target.getAttribute('data-filter-name');
    const value = e.target.value;
    this.state[name] = value || null;
    this.emitChange();
    this.updateChips();
  }

  emitChange() {
    const cleanState = Object.fromEntries(
      Object.entries(this.state).filter(([, v]) => v !== null && v !== '')
    );
    this.onChange(cleanState);
  }

  updateChips() {
    const chipsId = `filter-chips-${this.id}`;
    const container = document.getElementById(chipsId);
    if (!container) return;

    const chips = Object.entries(this.state)
      .filter(([, v]) => v !== null && v !== '')
      .map(([name, value]) => {
        return `<span class="filter-chip">
          ${name}: <strong>${value}</strong>
          <button class="chip-remove" onclick="filterBarInstance.removeFilter('${name}')">✕</button>
        </span>`;
      });

    container.innerHTML = chips.join('');
  }

  removeFilter(name) {
    const el = document.getElementById(`filter-${name}`);
    if (el) {
      if (el.tagName === 'SELECT') {
        el.value = '';
      } else if (el.type === 'date') {
        el.value = '';
      } else if (el.type === 'text') {
        el.value = '';
      }
    }
    delete this.state[name];
    this.emitChange();
    this.updateChips();
  }

  clearAll() {
    this.state = {};
    document.querySelectorAll('[data-filter-name]').forEach((el) => {
      if (el.tagName === 'SELECT' || el.type === 'date' || el.type === 'text') {
        el.value = '';
      }
    });
    this.emitChange();
    this.updateChips();
  }

  /**
   * Get current filter state as query params
   */
  getQueryParams() {
    const params = new URLSearchParams();
    Object.entries(this.state).forEach(([k, v]) => {
      if (v !== null && v !== '') {
        params.append(k, v);
      }
    });
    return params.toString();
  }

  /**
   * Set filter state from query params
   */
  setFromQueryParams(queryParams = {}) {
    this.state = { ...queryParams };
    this.updateChips();
  }
}

// Global instance holder
let filterBarInstance = null;

/**
 * Helper: Create and initialize a filter bar
 * @param {string} containerId - Container element ID
 * @param {Array} filters - Filter configuration
 * @param {Function} onChangeCallback - Callback when filters change
 */
function initFilterBar(containerId, filters = [], onChangeCallback = null) {
  console.log('[initFilterBar] CALLED for:', containerId);
  console.log('[initFilterBar] filters:', filters);
  console.log('[initFilterBar] Creating new FilterBar instance');
  
  filterBarInstance = new FilterBar({
    onChange: onChangeCallback || (() => {}),
  });
  
  console.log('[initFilterBar] Created FilterBar instance:', filterBarInstance);
  console.log('[initFilterBar] Calling filterBarInstance.init()');
  
  filterBarInstance.init(containerId, filters);
  
  console.log('[initFilterBar] ✓ FilterBar initialized and attached to DOM');
  return filterBarInstance;
}

/**
 * Helper: Integrate filter bar with table/list loading
 * @param {string} containerId - Container for filter bar
 * @param {Array} filters - Filter config
 * @param {Function} loadDataFn - Async function to load data with filters
 */
async function setupFilteredList(containerId, filters = [], loadDataFn = null) {
  console.log(`[setupFilteredList] CALLED for container: ${containerId}`);
  
  // Debug: ensure container exists
  const container = document.getElementById(containerId);
  if (!container) {
    console.error(`[setupFilteredList] ❌ Container NOT found: ${containerId}`);
    return null;
  }
  
  const fb = initFilterBar(containerId, filters, async (filterState) => {
    if (loadDataFn) {
      const params = new URLSearchParams(filterState).toString();
      await loadDataFn(params);
    }
  });
  
  return fb;
}

// ✓ DIAGNOSTIC: Check that filterBar.js loaded
console.log('[filterBar.js] ✓ Script loaded');
console.log('[filterBar.js] FilterBar class available:', typeof FilterBar);
console.log('[filterBar.js] initFilterBar function available:', typeof initFilterBar);
console.log('[filterBar.js] setupFilteredList function available:', typeof setupFilteredList);
