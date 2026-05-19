/**
 * SOFEM Filter Setup for Admin Panel
 * Initializes professional-grade filter bars for all sections
 */

// Cache for module-specific data (suppliers, clients, etc.)
const filterDataCache = {
  suppliers: [],
  clients: [],
  categories: [],
  machines: [],
  departments: [],
  operators: [],
  materials: [],
  qualifications: []
};

/**
 * Fetch dynamic data for filter options (suppliers, clients, etc.)
 */
async function loadFilterData() {
  try {
    // Load suppliers (with auth token via api() helper)
    const suppliers = await api('/api/fournisseurs');
    if (suppliers) {
      filterDataCache.suppliers = suppliers.map(s => ({
        value: s.nom,  // Use supplier name (not ID) - this is what materiaux.fournisseur column stores
        label: s.nom || 'Sans nom'
      }));
    }

    // Load clients (with auth token via api() helper)
    const clients = await api('/api/clients');
    if (clients) {
      filterDataCache.clients = clients.map(c => ({
        value: c.id,
        label: c.nom || 'Sans nom'
      }));
    }

    // Load categories (products)
    // This might come from a dedicated endpoint or embedded in data
    
    // Load machines (with auth token via api() helper)
    const machines = await api('/api/machines');
    if (machines) {
      filterDataCache.machines = machines.map(m => ({
        value: m.id,
        label: m.nom || 'Sans nom'
      }));
    }

    // Load operators (with auth token via api() helper)
    const operators = await api('/api/operateurs');
    if (operators) {
      filterDataCache.operators = operators.map(o => ({
        value: o.id,
        label: o.prenom + ' ' + o.nom || 'Sans nom'
      }));
    }

    console.log('[filterSetup] Dynamic filter data loaded:', filterDataCache);
  } catch (error) {
    console.error('[filterSetup] Error loading filter data:', error);
  }
}

/**
 * Get filter configuration for a specific module
 */
function getFilterConfig(moduleName) {
  // Ensure FILTER_CONFIGS is defined
  if (typeof FILTER_CONFIGS === 'undefined') {
    console.error('[filterSetup] FATAL: FILTER_CONFIGS is not defined! Ensure filterConfigs.js is loaded before filterSetup.js');
    return [];
  }
  
  const config = FILTER_CONFIGS[moduleName];
  if (!config) {
    console.warn(`[filterSetup] No filter config found for module: ${moduleName}`);
    return [];
  }
  return config;
}

/**
 * Create dynamic filter config with actual data
 */
function createDynamicFilterConfig(baseConfig) {
  return baseConfig.map(filter => {
    // Replace empty options with cached data based on filter name
    if (filter.options && filter.options.length === 0) {
      if (filter.name === 'fournisseur' || filter.name === 'supplier') {
        filter.options = filterDataCache.suppliers;
      } else if (filter.name === 'client') {
        filter.options = filterDataCache.clients;
      } else if (filter.name === 'machine') {
        filter.options = filterDataCache.machines;
      } else if (filter.name === 'operateur' || filter.name === 'operator') {
        filter.options = filterDataCache.operators;
      } else if (filter.name === 'categorie' || filter.name === 'categoria') {
        filter.options = filterDataCache.categories;
      } else if (filter.name === 'departement') {
        filter.options = filterDataCache.departments;
      } else if (filter.name === 'qualification') {
        filter.options = filterDataCache.qualifications;
      }
    }
    return filter;
  });
}

/**
 * Setup filter bar for a specific module with data loading integration
 */
function setupModuleFilter(moduleName, containerId, dataLoadFunction) {
  const baseConfig = getFilterConfig(moduleName);
  if (!baseConfig || baseConfig.length === 0) {
    console.warn(`[filterSetup] No filter config found for module: ${moduleName}`);
    return;
  }

  const dynamicConfig = createDynamicFilterConfig([...baseConfig]);
  
  console.log(`[filterSetup.setupModuleFilter] Setting up for ${moduleName}, dataLoadFunction type:`, typeof dataLoadFunction, 'function name:', dataLoadFunction?.name);
  
  const onFilterChange = async (filterState) => {
    console.log(`[filterSetup] ${moduleName} filters changed:`, filterState);
    
    // Convert filter state to query parameters
    const params = new URLSearchParams();
    Object.entries(filterState).forEach(([key, value]) => {
      if (Array.isArray(value)) {
        value.forEach(v => params.append(key, v));
      } else {
        params.append(key, value);
      }
    });
    
    const queryString = params.toString();
    console.log(`[filterSetup] ${moduleName} queryString built:`, queryString);
    console.log(`[filterSetup] ${moduleName} dataLoadFunction exists:`, !!dataLoadFunction);
    console.log(`[filterSetup] ${moduleName} dataLoadFunction is function:`, typeof dataLoadFunction === 'function');
    
    // Call the module's data load function with filter params
    if (dataLoadFunction && typeof dataLoadFunction === 'function') {
      console.log(`[filterSetup] ${moduleName} calling dataLoadFunction with:`, queryString);
      await dataLoadFunction(queryString);
    } else {
      console.error(`[filterSetup] ${moduleName} ERROR: dataLoadFunction not available!`);
    }
  };

  // Initialize the filter bar
  const filterBar = initFilterBar(containerId, dynamicConfig, onFilterChange);
  
  console.log(`✓ Filter initialized for ${moduleName}`);
  return filterBar;
}

/**
 * Wrap page loader functions to auto-initialize filters
 */
function wrapPageLoader(originalLoader, moduleName, filterContainerId) {
  return async function wrappedLoader(filters = '') {
    // Call original loader
    const result = await originalLoader(filters);
    
    // Initialize filter bar if it doesn't exist yet
    const filterContainer = document.getElementById(filterContainerId);
    if (filterContainer && !filterContainer.querySelector('.filter-bar')) {
      // Filter bar hasn't been initialized yet, do it now
      setupModuleFilter(moduleName, filterContainerId, originalLoader);
    }
    
    return result;
  };
}

/**
 * Initialize all module filters
 */
async function initializeAllFilters() {
  // First load dynamic data for filter options (WAIT for completion)
  console.log('[filterSetup] Loading dynamic filter data...');
  await loadFilterData();
  console.log('[filterSetup] ✓ Dynamic filter data loaded:', filterDataCache);

  // Now create configs with populated data
  console.log('[filterSetup] ========== INITIALIZING FILTERS ==========');

  // PROCUREMENT (Achats) Filters
  setupModuleFilter('da', 'filter-bar-da', loadDA);
  setupModuleFilter('bc', 'filter-bar-bc', loadBC);
  setupModuleFilter('br', 'filter-bar-br', loadBR);
  setupModuleFilter('fa', 'filter-bar-fa', loadFA);

  // MANAGEMENT Filters  
  setupModuleFilter('inventory', 'filter-bar-inventory', loadInventory);
  setupModuleFilter('materials', 'filter-bar-materials', loadMaterials);
  setupModuleFilter('products', 'filter-bar-products', loadProducts);
  setupModuleFilter('clients', 'filter-bar-clients', loadClients);
  setupModuleFilter('operators', 'filter-bar-operators', loadOperators);

  // MANUFACTURING Filters
  setupModuleFilter('bl', 'filter-bar-bl', loadBL);
  setupModuleFilter('monitor', 'filter-bar-monitor', loadMonitor);

  // QUALITY Filters
  setupModuleFilter('qualite', 'filter-bar-qualite', loadQualite);
  setupModuleFilter('nc', 'filter-bar-nc', loadNC);

  // EQUIPMENT Filters
  setupModuleFilter('machines', 'filter-bar-machines', loadMachines);
  setupModuleFilter('maintenance', 'filter-bar-maintenance', loadMaintenance);
  setupModuleFilter('planning', 'filter-bar-planning', loadPlanning);

  // SUPPLIERS Filters
  setupModuleFilter('fournisseurs', 'filter-bar-fournisseurs', loadFournisseurs);

  // FINANCE Filters (Trésorerie)
  setupModuleFilter('tresorerie', 'filter-bar-tresorerie', loadTresorerieList);

  console.log('[filterSetup] ✓ All filters initialized');
}

/**
 * Auto-initialize filters when page is ready
 */
function startFilterInitialization() {
  // Check if FILTER_CONFIGS is available
  if (typeof FILTER_CONFIGS === 'undefined') {
    console.warn('[filterSetup] FILTER_CONFIGS not yet available, retrying in 100ms...');
    setTimeout(startFilterInitialization, 100);
    return;
  }
  
  console.log('[filterSetup] ✓ FILTER_CONFIGS is available, initializing filters...');
  initializeAllFilters();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', startFilterInitialization);
} else {
  // DOM is already ready
  startFilterInitialization();
}

console.log('[filterSetup.js] ✓ Filter setup script loaded');
