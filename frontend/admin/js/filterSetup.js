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
    // Load suppliers
    const suppliersRes = await fetch('/api/fournisseurs');
    if (suppliersRes.ok) {
      const suppliers = await suppliersRes.json();
      filterDataCache.suppliers = suppliers.map(s => ({
        value: s.id,
        label: s.nom || 'Sans nom'
      }));
    }

    // Load clients
    const clientsRes = await fetch('/api/clients');
    if (clientsRes.ok) {
      const clients = await clientsRes.json();
      filterDataCache.clients = clients.map(c => ({
        value: c.id,
        label: c.nom || 'Sans nom'
      }));
    }

    // Load categories (products)
    // This might come from a dedicated endpoint or embedded in data
    
    // Load machines
    const machinesRes = await fetch('/api/machines');
    if (machinesRes.ok) {
      const machines = await machinesRes.json();
      filterDataCache.machines = machines.map(m => ({
        value: m.id,
        label: m.nom || 'Sans nom'
      }));
    }

    // Load operators
    const operatorsRes = await fetch('/api/operateurs');
    if (operatorsRes.ok) {
      const operators = await operatorsRes.json();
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
    
    // Call the module's data load function with filter params
    if (dataLoadFunction && typeof dataLoadFunction === 'function') {
      await dataLoadFunction(params.toString());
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
function initializeAllFilters() {
  // First load dynamic data for filter options
  loadFilterData();

  // Sleep to ensure data is loaded before creating configs
  setTimeout(() => {
    console.log('[filterSetup] ========== INITIALIZING FILTERS ==========');

    // PROCUREMENT (Achats) Filters
    setupModuleFilter('da', 'filter-bar-da', loadDA);
    setupModuleFilter('bc', 'filter-bar-bc', loadBC);
    setupModuleFilter('br', 'filter-bar-br', loadBR);
    setupModuleFilter('fa', 'filter-bar-fa', loadFA);

    // MANAGEMENT Filters  
    setupModuleFilter('materials', 'filter-bar-materials', loadMaterials);
    setupModuleFilter('products', 'filter-bar-products', loadProducts);
    setupModuleFilter('clients', 'filter-bar-clients', loadClients);
    setupModuleFilter('operators', 'filter-bar-operators', loadOperators);

    // MANUFACTURING Filters
    setupModuleFilter('orders', 'filter-bar-orders', loadOrders);
    setupModuleFilter('bl', 'filter-bar-bl', loadBL);
    setupModuleFilter('calendar', 'filter-bar-calendar', loadCalendar);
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

    console.log('[filterSetup] ✓ All filters initialized');
  }, 500);
}

/**
 * Auto-initialize filters when page is ready
 */
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initializeAllFilters);
} else {
  // DOM is already ready
  initializeAllFilters();
}

console.log('[filterSetup.js] ✓ Filter setup script loaded');
