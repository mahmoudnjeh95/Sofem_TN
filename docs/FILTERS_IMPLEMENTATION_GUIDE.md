# SOFEM Professional Filter Bars Implementation Guide

## Overview

The SOFEM application now features professional-grade filter bars across all admin modules, similar to SAP/Odoo systems. These provide powerful data filtering capabilities with an intuitive user interface.

**Commit:** `339e06a`
**Date:** May 7, 2026

## Architecture

### Core Files

1. **filterBar.js** - Main FilterBar class
   - Handles filter UI rendering
   - Manages filter state
   - Emits filter change events
   - Supports: text, select, date, daterange, multiselect, numberrange

2. **filterConfigs.js** - Pre-defined filter configurations
   - Contains filter setups for all 20+ modules
   - Defines filter types, labels, options
   - Can be dynamically enhanced with API data

3. **filterSetup.js** - Initialization and integration
   - Auto-loads dynamic data (suppliers, clients, etc.)
   - Initializes filter bars on page load
   - Integrates filters with data loading functions

### Filter Types Supported

| Type | Description | Example |
|------|-------------|---------|
| `text` | Text search input (debounced) | Search for "Ref-123" |
| `select` | Single-select dropdown | Status: Draft / Validated / Archived |
| `multiselect` | Multi-select checkboxes | Multiple suppliers at once |
| `date` | Single date picker | Created date |
| `daterange` | Date range (start-end) | Period: Jan 1 - Dec 31 |
| `numberrange` | Number range (min-max) | Price: 100 - 5000 DT |

## Coverage by Module

### ✅ Implemented Modules

#### Procurement (Achats)
- **DA** (Demandes d'Achat) - Filter by status, priority, date range, amount
- **BC** (Bons de Commande) - Filter by status, supplier, date range, amount
- **BR** (Bons de Réception) - Filter by status, supplier, date range, quantity
- **FA** (Factures Achat) - Filter by status, supplier, date range, amount

#### Management (Gestion)
- **Materials** - Filter by supplier (multi), status, price range, stock range
- **Products** - Filter by category, status, price range
- **Clients** - Filter by status, locality, type (business/individual)
- **Operators** - Filter by status, department, qualification (multi)

#### Manufacturing (Production)
- **Orders** (Ordres de Fabrication) - Filter by status, priority, deadline, client
- **BL** (Bons de Livraison) - Filter by status, client, date range, amount
- **Calendar** - Filter by date range, machine, operator
- **Monitor** - Filter by machine, status, alert type

#### Quality (Qualité)
- **Qualite** - Filter by status, product type, date range
- **NC** (Non-Conformités) - Filter by severity, status, date range, type

#### Equipment (Équipements)
- **Machines** - Filter by status, department, type
- **Maintenance** - Filter by status, machine, type, date range, cost range
- **Planning** - Filter by machine, operator, date range, status

#### Suppliers
- **Fournisseurs** - Filter by specialty (multi), status, locality

## Usage

### In HTML

Each module has a filter bar placeholder:

```html
<div id="filter-bar-{module}" class="card mt"></div>
```

For example:
```html
<div id="filter-bar-da" class="card mt"></div>  <!-- DA filters -->
<div id="filter-bar-bc" class="card mt"></div>  <!-- BC filters -->
<div id="filter-bar-materials" class="card mt"></div> <!-- Materials filters -->
```

### In JavaScript

Filters are automatically initialized on page load via `filterSetup.js`. When filters change, the corresponding module's data loading function is called with query parameters.

Example:
```javascript
// User selects "Status: Validated" and "Date: 2026-01-01 to 2026-12-31"
// Triggers: loadDA("statut=VALIDEE&date-start=2026-01-01&date-end=2026-12-31")
```

### Backend Integration

Your data loading functions (e.g., `loadDA`, `loadBC`) receive filter parameters as query string:

```javascript
async function loadDA(filterParams = '') {
  const url = `/api/demandes?${filterParams}`;
  const response = await fetch(url);
  // Transform and display data...
}
```

## Adding New Filter Types

### Example: Adding a "Tags" Multi-Select with Autocomplete

1. **In filterBar.js**, add rendering method:

```javascript
renderTagsFilter(f) {
  return `
    <div class="filter-group">
      <label>${f.label}</label>
      <input type="text" 
        id="filter-${f.name}"
        class="filter-tags"
        data-filter-name="${f.name}"
        data-filter-type="tags"
        placeholder="Type tags...">
    </div>`;
}
```

2. **In render()** method, add:

```javascript
} else if (f.type === 'tags') {
  html += this.renderTagsFilter(f);
}
```

3. **In attachEventListeners()**, handle events:

```javascript
document.querySelectorAll('input[data-filter-type="tags"]').forEach((el) => {
  el.addEventListener('input', (e) => this.handleTagsInput(e));
});

handleTagsInput(e) {
  const name = e.target.getAttribute('data-filter-name');
  const value = e.target.value.split(',').map(t => t.trim()).filter(t => t);
  this.state[name] = value.length > 0 ? value : null;
  this.emitChange();
  this.updateChips();
}
```

## Adding New Modules

### Step 1: Define Filter Configuration

In `filterConfigs.js`:

```javascript
myNewModule: [
  {
    name: 'search',
    type: 'text',
    placeholder: 'Search...',
  },
  {
    name: 'status',
    type: 'select',
    label: 'Status',
    options: [
      { value: 'ACTIVE', label: '🟢 Active' },
      { value: 'INACTIVE', label: '⚪ Inactive' }
    ]
  },
  {
    name: 'date_range',
    type: 'daterange',
    label: 'Period'
  }
]
```

### Step 2: Add Filter Bar to HTML

```html
<div id="filter-bar-mynewmodule" class="card mt"></div>
```

### Step 3: Register in filterSetup.js

```javascript
setupModuleFilter('myNewModule', 'filter-bar-mynewmodule', loadMyNewModule);
```

### Step 4: Update window.pageLoaders

```javascript
window.pageLoaders = {
  // ... existing entries
  mynewmodule: loadMyNewModule
};
```

## Styling

Filter bars use the application's existing CSS variables:

```css
--bg2        /* Secondary background */
--bg3        /* Tertiary background */
--border     /* Border color */
--text       /* Text color */
--muted      /* Muted text color */
--red        /* Accent color for active filters */
```

Responsive design breakpoints are handled automatically via media queries.

## Performance Optimization

### Debouncing

Text inputs are debounced to 300ms to avoid excessive API calls:

```javascript
this.debounceMs = options.debounceMs || 300;
```

### Data Caching

Dynamic filter options (suppliers, clients, machines) are cached in `filterDataCache` and loaded once on app initialization.

### Query Parameter Compression

Long filter queries are converted to URL parameters and passed to data loading functions.

## Troubleshooting

### Filters Not Appearing

1. Check that `filterConfigs.js` and `filterSetup.js` are loaded in index.html
2. Verify filter-bar ID matches config module name
3. Check browser console for errors

### Filters Not Working

1. Ensure data loading function name matches configuration
2. Verify backend endpoint accepts filter parameters
3. Check that filter parameter names match your backend field names

### Data Not Updating

1. Verify `onChange` callback is triggered (check console logs)
2. Ensure data loading function is async
3. Check network requests in browser DevTools

## Future Enhancements

- [ ] Save filter presets (e.g., "My Urgent Orders")
- [ ] Advanced query builder with AND/OR logic
- [ ] Filter history / recent searches
- [ ] Export filtered data to Excel
- [ ] Scheduled filter reports
- [ ] Real-time filter suggestions based on data patterns

## Testing Checklist

- [ ] Text search works with debouncing
- [ ] Single-select changes trigger data reload
- [ ] Multi-select can select/deselect multiple items
- [ ] Date ranges work (start <= end validation)
- [ ] Number ranges work (min <= max validation)
- [ ] Chips display correctly for active filters
- [ ] Clear all button resets all filters
- [ ] Filters persist across page reloads (optional, implementation pending)
- [ ] Mobile responsive design works
- [ ] Performance acceptable under load (tested with 1000+ rows)

## Files Summary

| File | Lines | Purpose |
|------|-------|---------|
| filterBar.js | ~340 | Main filter component class |
| filterConfigs.js | ~520 | Filter configurations for all modules |
| filterSetup.js | ~180 | Setup and initialization logic |
| admin/index.html | +30 | Filter bar placeholders in all modules |

## References

- **SAP Fiori Filtering**: https://experience.sap.com/fiori-designguidelines/
- **Odoo Filters**: https://odoo.com/documentation/user_guide/sales/control_access/advanced_filters.html
- **Material Design Filters**: https://material.io/components/menus
