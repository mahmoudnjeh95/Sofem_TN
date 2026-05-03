# SOFEM MES v6.0 — Complete Architecture Analysis

## Executive Summary
SOFEM is a **Manufacturing Execution System (MES)** built with **FastAPI (Python backend)** and **vanilla JavaScript (frontend)**. It's a comprehensive ERP-like system for managing production, procurement, materials, operators, and quality control in a manufacturing facility located in Sfax, Tunisia.

---

## 1. APPLICATION ARCHITECTURE & INITIALIZATION FLOW

### 1.1 Tech Stack
- **Backend**: FastAPI 0.104+, Python 3.11, PostgreSQL 14 (via Neon)
- **Frontend**: Vanilla JavaScript (no frameworks), HTML5, CSS3 (with theme system)
- **Deployment**: Docker + Render (railway.app, onrender.com)
- **Database**: PostgreSQL 14 (Neon compatibility via `database_postgres.py`)
- **Authentication**: JWT tokens (stored in localStorage)

### 1.2 Application Initialization Flow

#### **Phase 1: Page Load (index.html)**
```
Browser loads frontend/admin/index.html
  ↓
<head> loads CSS: /admin/css/app.css
  ↓
<body> renders: header (topbar) + layout (sidebar + main)
  ↓
<main> contains 35+ <div class="page"> elements (initially hidden)
  ↓
</body> runs <script> references at bottom:
  - /admin/js/core.js (utilities, navigation, theme)
  - /admin/js/filterBar.js (FilterBar component)
  - /admin/js/achats.js (DA, BC, BR logic)
  - + other section JS files
```

#### **Phase 2: User Authentication (core.js)**
```
1. app initialization:
   - core.js loads first (utilities)
   - getUserInfo() parses JWT token from localStorage
   - Updates #user-info with username, #role-badge with role

2. If NO token:
   - App redirects to login page (/)
   - 401 response triggers logout()
   
3. If token exists:
   - Continue to Phase 3
```

#### **Phase 3: Navigation Router (core.js)**
```
navigate(page) function:
  1. Hides all .page elements
  2. Hides all .nav-item active states
  3. Shows target page: $(`page-${page}`)?.classList.add('active')
  4. Marks nav item as active
  5. Calls window.pageLoaders[page]() if exists ← KEY POINT
  6. Stores page in localStorage for session persistence
  7. Updates URL hash (e.g., #dashboard)

Example path when user clicks "Demandes Achat" nav item:
  <div class="nav-item" data-p="da"> ← click triggered
    ↓
  document.addEventListener('click', () => navigate(item.dataset.p))
    ↓
  navigate('da')
    ↓
  Shows page-da
    ↓
  Calls window.pageLoaders['da']() ← THIS IS WHERE FILTER BAR SHOULD INIT
    ↓
  Filter bar appears (or fails silently)
```

#### **Phase 4: Page-Specific Loaders (section JS files)**
Each section (da, bc, br, clients, products, etc.) has:
```javascript
window.pageLoaders = window.pageLoaders || {};
window.pageLoaders['da'] = () => {
  console.log('[pageLoader da] START');
  
  // 1. Initialize filter bar
  if (typeof initDAFilterBar === 'function') {
    initDAFilterBar();  // ← Calls setupFilteredList()
  }
  
  // 2. Load initial data
  loadDA();  // ← Fetches /api/achats/da and renders table
};
```

---

## 2. FRONTEND ARCHITECTURE

### 2.1 File Structure
```
frontend/admin/
├── index.html                 # Main SPA shell (35+ pages, sidebars, modals)
├── css/
│   └── app.css               # Complete styling (theme vars, components, filter bar)
└── js/
    ├── core.js               # Navigation router, auth, utilities
    ├── filterBar.js          # Reusable FilterBar component (NEW)
    ├── achats.js             # DA/BC/BR logic + filter inits
    ├── clients.js            # Clients management
    ├── products.js           # Products/BOM management
    ├── operators.js          # Operator management
    ├── of.js                 # Manufacturing orders
    ├── machines.js           # Equipment management
    ├── materials.js          # Materials/stock
    ├── dashboard.js          # KPI dashboard
    ├── reports.js            # Reporting
    └── [14+ other section files]
```

### 2.2 Page Structure (index.html)
```html
<header class="topbar">          <!-- Fixed top bar: logo, user info, theme toggle -->
<div class="layout">
  <nav class="sidebar">          <!-- Collapsible left nav with 9 groups -->
  <main class="main">
    <!-- 35+ pages, all initially hidden with display:none -->
    <div class="page active" id="page-dashboard">
    <div class="page" id="page-da">
      <div id="filter-bar-da"></div>          <!-- ← Filter bar container (EMPTY until JS) -->
      <div class="card mt">
        <table><tbody id="da-tb"></tbody></table>  <!-- ← Data renders here -->
    <div class="page" id="page-bc">
      <div id="filter-bar-bc"></div>          <!-- ← Another filter bar -->
    [... 33 more pages ...]
```

### 2.3 Core Utilities (core.js)

#### Navigation System
- **Function**: `navigate(page)` — handles all page transitions
- **Mechanism**: Shows/hides `.page` elements, calls `window.pageLoaders[page]()`
- **Persistence**: Saves to `localStorage.sofem_last_page` + URL hash

#### API Helper
```javascript
async api(path, method='GET', body=null) {
  // Fetches with Bearer token from localStorage
  // Handles 401 → auto logout
  // Returns parsed JSON or throws error
}
```

#### DOM Helpers
- `$()` — shorthand for `document.getElementById()`
- `toast()` — dismissible notifications
- `openModal()`, `closeModal()` — modal controls
- `pBadge()`, `sBadge()` — priority/status badge formatting

### 2.4 FilterBar Component (filterBar.js)

#### Class: `FilterBar`
```javascript
class FilterBar {
  constructor(options)              // id, sections, onChange callback, debounceMs
  init(containerId, filters)        // Renders UI and attaches listeners
  render(filters)                   // Returns HTML for filter controls
  attachEventListeners(filters)     // Listens for text/select/date inputs
  handleTextInput(e)                // Debounced (300ms)
  handleSelectChange(e)             // Immediate
  handleDateChange(e)               // Immediate
  emitChange()                      // Calls onChange callback with filter state
  updateChips()                     // Shows active filter pills
  removeFilter(name)                // Clear individual filter
  clearAll()                        // Reset all filters
  getQueryParams()                  // Returns URL query string
  setFromQueryParams(obj)           // Hydrate from URL
}
```

#### Helper Functions
```javascript
initFilterBar(containerId, filters, callback)
  // Creates FilterBar instance and initializes

setupFilteredList(containerId, filters, loadDataFn)
  // High-level wrapper: inits filter bar + attaches data loader
```

#### Filter Types Supported
- **text**: Debounced search input (300ms)
- **select**: Dropdown with options
- **date**: Single date picker
- **daterange**: Start + end date picker

### 2.5 Section Example: Demandes d'Achat (DA)

#### HTML Structure
```html
<div class="page" id="page-da">
  <div class="ph">
    <div class="ph-title">DEMANDES <span>D'ACHAT</span></div>
  <div id="filter-bar-da" class="card mt"></div>  <!-- ← TARGET FOR FILTER -->
  <div class="sec">
    <table><tbody id="da-tb"></tbody></table>     <!-- ← Data renders here -->
```

#### Initialization Sequence (achats.js)
```javascript
// Step 1: Define filter configuration
function initDAFilterBar() {
  const filters = [
    { name: 'search', type: 'text', placeholder: '🔍 N° DA...' },
    { name: 'statut', type: 'select', label: 'Statut', options: [...] },
    { name: 'date_range', type: 'daterange', label: 'Période' }
  ];
  
  // Step 2: Call setupFilteredList with callback
  setupFilteredList('filter-bar-da', filters, async (params) => {
    await loadDA(params);  // Pass filter params to loader
  });
}

// Step 3: Register as page loader
window.pageLoaders['da'] = () => {
  initDAFilterBar();      // Init filter bar
  loadDA();               // Load initial data
};

// Step 4: Enhanced loadDA with filtering
async function loadDA(queryString = '') {
  const params = new URLSearchParams(queryString);
  const search = params.get('search') || '';
  const statut = params.get('statut') || '';
  
  let das = await api('/api/achats/da');  // Fetch all
  
  // Client-side filtering
  if (search) das = das.filter(d => d.numero.includes(search) || ...);
  if (statut) das = das.filter(d => d.statut === statut);
  
  renderDATable(das);  // Render filtered results
}

function renderDATable(das) {
  $('da-tb').innerHTML = das.map(d => `<tr>...</tr>`).join('');
}
```

#### Filter State Flow
```
User types in search input
  ↓ (300ms debounce)
FilterBar.handleTextInput()
  ↓
this.state[name] = value
  ↓
this.emitChange()
  ↓
onChange callback: async (filterState) => {
  await loadDA(new URLSearchParams(filterState))
}
  ↓
loadDA(params) fetches & filters data
  ↓
renderDATable() updates #da-tb
  ↓
updateChips() shows active filters
```

### 2.6 Sections with Filter Bars Implemented

| Section | Container | Init Function | Filter Types | Page Loader |
|---------|-----------|---------------|--------------|------------|
| DA | `#filter-bar-da` | `initDAFilterBar()` | text, select, daterange | ✓ |
| BC | `#filter-bar-bc` | `initBCFilterBar()` | text, select, daterange | ✓ |
| BR | `#filter-bar-br` | `initBRFilterBar()` | text, select, daterange | ✓ |
| Clients | `#filter-bar-clients` | `initClientsFilterBar()` | text, select | ✓ |
| Products | `#filter-bar-products` | `initProductsFilterBar()` | text, select | ✓ |
| Operators | `#filter-bar-operators` | `initOperatorsFilterBar()` | text, select | ✓ |
| Machines | `#filter-bar-machines` | `initMachinesFilterBar()` | text, select | ✓ |
| Operations | `#filter-bar-operations` | `initOperationsFilterBar()` | text, select | ✓ |

### 2.7 CSS Styling (app.css)

Theme system with CSS variables:
```css
:root {                    /* Dark theme (default) */
  --red: #D42B2B;
  --bg: #0E0F11;
  --bg2: #14161A;
  --bg3: #1C1F25;
  --border: rgba(255,255,255,0.07);
  --text: #E8E9EB;
}

[data-theme="light"] {     /* Light theme */
  --bg: #F3F4F6;
  --bg2: #FFFFFF;
  --text: #111827;
}
```

Filter bar specific CSS (added ~50 lines):
```css
.filter-bar                 /* Container */
.filter-controls            /* Flex row for controls */
.filter-group               /* Individual field */
.filter-input/select/date   /* Form elements */
.filter-clear-btn           /* Reset button */
.filter-chips               /* Active filter pills */
.filter-chip                /* Individual chip */
.chip-remove                /* Remove button in chip */
```

---

## 3. BACKEND ARCHITECTURE

### 3.1 FastAPI Structure (main.py)

#### Application Setup
```python
app = FastAPI(
    title="SOFEM MES API v6.0",
    version="6.0.0",
    description="Manufacturing Execution System"
)

# Middleware stack
- TrustedHostMiddleware      # Validates Host header
- CORSMiddleware             # Allow cross-origin requests
- SecurityHeadersMiddleware  # Adds security headers
```

#### Route Registration (25+ routers)
```python
# OF (Manufacturing Orders)
app.include_router(of_router)
app.include_router(of_ops_router)
app.include_router(of_bom_router)
app.include_router(of_fiche_router)

# Achats (Procurement: DA/BC/BR/FA)
app.include_router(da_router)          # Demandes d'Achat
app.include_router(bc_router)          # Bons de Commande
app.include_router(br_router)          # Bons de Réception
app.include_router(fa_router)          # Factures d'Achat

# Other modules
app.include_router(clients_router)
app.include_router(operateurs_router)
app.include_router(materiaux_router)
app.include_router(machines_router)
app.include_router(produits_router)
app.include_router(qualite_router)
app.include_router(fournisseurs_router)
... and 15+ more
```

### 3.2 Backend Routes Structure

```
backend/routes/
├── achats/                    # Procurement module
│   ├── da.py                  # GET/POST /api/achats/da
│   ├── bc.py                  # GET/POST /api/achats/bc
│   ├── br.py                  # GET/POST /api/achats/br
│   └── fa.py                  # GET/POST /api/achats/fa
├── of/                        # Manufacturing orders
│   ├── of.py                  # GET/POST /api/of
│   ├── operations.py          # Operations within order
│   ├── bom.py                 # Bill of Materials
│   └── fiche.py               # Production sheets
├── produits/                  # Product management
│   ├── produits.py            # GET/POST /api/produits
│   └── bom.py                 # Product BOMs
├── auth_routes.py             # Login/logout
├── dashboard.py               # KPI endpoints
├── operateurs.py              # Operators/employees
├── materiaux.py               # Materials/inventory
├── clients.py                 # Customers
├── machines.py                # Equipment
├── maintenance.py             # Equipment maintenance
├── qualite.py                 # Quality control
├── fournisseurs.py            # Suppliers
├── analytics.py               # Business analytics
├── reports.py                 # Reporting
└── ... (18 more routes)
```

### 3.3 Database Layer (database.py)

Compatibility layer forwarding to `database_postgres.py`:
```python
from database_postgres import (
    init_postgres,           # Initialize connection pool
    get_db,                  # Get connection
    q,                       # Query builder
    exe,                     # Execute query
    serialize,               # ORM-like serialization
    log_activity,            # Audit logging
    cancel_document,         # Soft delete
    create_document_snapshot,# Point-in-time snapshot
    ... (20+ helpers)
)
```

### 3.4 API Endpoint Examples

#### Demandes d'Achat (DA)
```
GET  /api/achats/da                 # List all DA
POST /api/achats/da                 # Create new DA
PUT  /api/achats/da/{id}            # Update DA
PUT  /api/achats/da/{id}/cancel     # Cancel with reason
GET  /api/achats/da/{id}/ba         # PDF export
```

#### Response Format
```json
{
  "id": 1,
  "da_numero": "DA-2025-001",
  "description": "Acier inoxydable 304L",
  "materiau_nom": "Inox 304L",
  "quantite": 50,
  "unite": "kg",
  "urgence": "NORMAL",
  "statut": "PENDING",
  "demandeur_id": 5,
  "date_demande": "2025-05-03T10:30:00Z",
  "bc": {
    "id": 10,
    "bc_numero": "BC-2025-005",
    "br_numero": "BR-2025-002",
    "br_statut": "PARTIEL"
  }
}
```

### 3.5 Data Flow: Create DA Request

```
1. Frontend: saveDA()
   POST /api/achats/da with payload:
   {
     "materiau_id": 3,
     "description": "...",
     "quantite": 50,
     "urgence": "NORMAL"
   }

2. Backend: routes/achats/da.py → @app.post("/api/achats/da")
   - Validates input
   - Generates DA number (temp_numero -> finalize_number)
   - Stores in PostgreSQL
   - Logs activity
   - Returns created DA object

3. Frontend: loadDA()
   GET /api/achats/da
   - Receives array of DA objects
   - Applies client-side filters
   - Renders table

4. Filter bar updates as user types/selects
   - Text: debounced 300ms
   - Select: immediate
   - Table re-renders with filtered results
```

---

## 4. DEPLOYMENT

### 4.1 Docker Setup (Dockerfile)
```dockerfile
FROM python:3.11-slim
WORKDIR /app/backend
COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/ ./
COPY frontend/ ../frontend/
EXPOSE 8000
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
```

### 4.2 Render Deployment (render.yaml)
```yaml
services:
  - type: web
    name: sofem-backend
    env: python
    plan: free
    repo: https://github.com/mahmoudnjeh95/Sofem_TN
    branch: main
    buildCommand: pip install -r backend/requirements.txt
    startCommand: cd backend && uvicorn main:app --host 0.0.0.0 --port $PORT
```

### 4.3 Environment Variables
```
DATABASE_URL          # PostgreSQL connection (Neon)
API_ENV              # production/development
PYTHONUNBUFFERED     # 1
ALLOWED_ORIGINS      # CORS allowed domains
ALLOWED_HOSTS        # Trusted host middleware
```

---

## 5. COMPLETE USER INTERACTION FLOW

### Example: User Views Demandes d'Achat

```
1. User clicks nav item "📝 Demandes Achat"
   <div class="nav-item" data-p="da">
     ↓
   document click listener triggers
     ↓
   navigate('da')

2. navigate('da') in core.js:
   - Hides all .page elements
   - Shows #page-da
   - Calls window.pageLoaders['da']()
   - Sets URL hash to #da

3. window.pageLoaders['da']() in achats.js:
   console.log('[pageLoader da] START')
   
   // 1. Initialize filter bar
   initDAFilterBar()
     ↓
   setupFilteredList('filter-bar-da', filters, callback)
     ↓
   filterBarInstance = new FilterBar(...)
     ↓
   filterBarInstance.init('filter-bar-da', filters)
     ↓
   Renders HTML into #filter-bar-da:
   <div class="filter-bar">
     <div class="filter-controls">
       <input type="text" placeholder="🔍 N° DA..." />
       <select>..statut options...</select>
       <input type="date" placeholder="Début" />
       <input type="date" placeholder="Fin" />
       <button>✕ Réinitialiser</button>
     </div>
     <div class="filter-chips"></div>  <!-- Empty until user filters -->
   </div>
   
   // 2. Load initial data
   loadDA()
     ↓
   const das = await api('/api/achats/da')
     ↓
   renderDATable(das)
     ↓
   #da-tb populated with table rows

4. User types "DA-2025-001" in search box
   input event → handleTextInput()
     ↓ (debounced 300ms)
   this.state['search'] = "DA-2025-001"
     ↓
   emitChange()
     ↓
   onChange callback: loadDA(params)
     ↓
   Filter client-side, render filtered results

5. User selects "Approuvé" from Statut dropdown
   change event → handleSelectChange()
     ↓
   this.state['statut'] = "APPROUVE"
     ↓
   emitChange()
     ↓
   loadDA() filters by both search + status
     ↓
   Table updates + filter chips appear

6. User clicks ✕ on a chip
   removeFilter('search')
     ↓
   delete this.state['search']
     ↓
   Clear input field
     ↓
   emitChange() → refilter
```

---

## 6. WHY FILTER BARS MIGHT NOT APPEAR

### Potential Issues & Diagnostics

#### Issue 1: JavaScript Not Loaded
**Symptoms**: No filter bar HTML, no console errors
**Diagnosis**:
- Check if `filterBar.js` is loaded: `console.log('[filterBar.js] ✓ Script loaded')`
- Check if `achats.js` is loaded: `console.log('[achats.js] ✓ Page loaded')`
- Browser DevTools → Sources tab: verify files are present

**Fix**:
- Ensure script tags in index.html are in correct order:
  ```html
  <script src="/admin/js/core.js"></script>      <!-- Must be first -->
  <script src="/admin/js/filterBar.js"></script>  <!-- Before achats.js -->
  <script src="/admin/js/achats.js"></script>
  ```

#### Issue 2: Page Loader Not Called
**Symptoms**: Filter bar script runs but no visible filter bar
**Diagnosis**:
- Check console for `[pageLoader da] START` message
- Check if `initDAFilterBar` function exists: `console.log(typeof initDAFilterBar)`
- Check if container element exists: `console.log(document.getElementById('filter-bar-da'))`

**Fix**:
- Verify pageLoaders registered in achats.js:
  ```javascript
  window.pageLoaders = window.pageLoaders || {};
  window.pageLoaders['da'] = () => { ... };
  ```
- Verify navigate() is calling it in core.js

#### Issue 3: Container Not Found
**Symptoms**: "Container NOT found" error in console
**Diagnosis**:
- In console: `document.getElementById('filter-bar-da')` returns null
- Check HTML source to confirm container exists

**Fix**:
- Add container to index.html if missing:
  ```html
  <div id="filter-bar-da" class="card mt"></div>
  ```

#### Issue 4: CSS Not Applied
**Symptoms**: Filter bar HTML present but invisible
**Diagnosis**:
- Inspect element → check if classes are present
- Check DevTools styles → verify CSS rules applied
- Check for conflicting styles

**Fix**:
- Ensure CSS in app.css includes:
  ```css
  .filter-bar { background: var(--bg2); padding: 1rem; }
  .filter-controls { display: flex; gap: .75rem; flex-wrap: wrap; }
  ```

#### Issue 5: Render Deployment Cache
**Symptoms**: Changes committed but not visible
**Diagnosis**:
- Hard refresh in browser (Ctrl+Shift+R or Cmd+Shift+R)
- Check browser console → network tab for cached assets
- Verify Render sees latest commit

**Fix**:
- Force Render redeploy:
  - Push new commit to trigger rebuild
  - Or use Render dashboard → Deploy latest

#### Issue 6: Filter Bar Initialization Order
**Symptoms**: Function runs but filter bar not initialized
**Diagnosis**:
- Check if setupFilteredList returns before DOM ready
- Check if FilterBar class is available when initDAFilterBar runs

**Fix**:
- Ensure DOM ready before page loaders run:
  ```javascript
  // In core.js
  window.addEventListener('DOMContentLoaded', () => {
    const restore = location.hash?.replace('#', '') || 'dashboard';
    navigate(restore);
  });
  ```

---

## 7. SECTION ORGANIZATION & NAVIGATION

### Sidebar Navigation Groups

```
┌─ PRINCIPAL ──────────────────────┐
│ ▣ Tableau de Bord (dashboard)    │ ← KPIs, recent orders
│ 👤 Mon Espace (operator-dashboard)
│ 📋 Ordres de Fab. (orders)        │ ← Manufacturing orders
│ 📅 Calendrier (calendar)          │
│ 📡 Monitoring (monitor)           │ ← Real-time production
│ 🚚 Bons de Livraison (bl)         │ ← Delivery notes
├─ GESTION ────────────────────────┤
│ 📦 Matériaux (materials)          │ ← Inventory & stock
│ ⚙️  Produits (products)            │ ← Products & BOM
│ 🏢 Clients (clients)              │ ← Customer management
│ 👷 Opérateurs (operators)         │ ← Employee mgmt
├─ ACHATS ─────────────────────────┤  ← ALL HAVE FILTER BARS
│ 📝 Demandes Achat (da)            │ ← Procurement requests
│ 🛒 Bons Commande (bc)             │ ← Purchase orders
│ 📥 Bons Réception (br)            │ ← Receiving reports
│ 💳 Factures Achat (fa)            │ ← Supplier invoices
├─ QUALITÉ ────────────────────────┤
│ ✅ Contrôle Qualité (qualite)      │
│ ⚠️  Non-Conformités (nc)           │
├─ ÉQUIPEMENTS ─────────────────────┤
│ 🏭 Machines (machines)            │ ← WITH FILTER BAR
│ 🔧 Maintenance (maintenance)      │
│ 📅 Planification (planning)       │
├─ FOURNISSEURS ───────────────────┤
│ 🤝 Fournisseurs (fournisseurs)    │
├─ DATA ───────────────────────────┤
│ 📊 Rapports (reports)             │
│ 📜 Activité (activity)            │
├─ ANALYTIQUE ─────────────────────┤
│ 📊 Production (analytics-production)
│ 💰 Achats & Stock (analytics-achats)
│ 👥 Opérateurs (analytics-operateurs)
│ 🎯 Qualité (analytics-qualite)
├─ ADMIN (role-restricted) ────────┤
│ ⚙️  Paramètres (settings)         │
│ 🔐 Utilisateurs (users)           │
│ ⚙️  Opérations (op-types)         │ ← WITH FILTER BAR
│ 📜 Journaux d'Activité (activity-logs)
└───────────────────────────────────┘
```

---

## 8. FILTER BAR IMPLEMENTATION STATUS

### ✅ Completed
- [x] `filterBar.js` — Reusable FilterBar class (276 lines)
- [x] CSS styling — `.filter-bar`, `.filter-controls`, `.filter-chip` etc.
- [x] HTML containers — 8 sections have `#filter-bar-*` divs
- [x] DA filter init — `initDAFilterBar()` + pageLoader
- [x] BC filter init — `initBCFilterBar()` + pageLoader
- [x] BR filter init — `initBRFilterBar()` + pageLoader
- [x] Clients filter init
- [x] Products filter init
- [x] Operators filter init
- [x] Machines filter init
- [x] Operations filter init
- [x] Enhanced load functions with client-side filtering

### 🔧 Architecture Features
- **Debounced search** — 300ms delay on text input
- **Immediate selects** — Dropdown changes apply instantly
- **Chip display** — Shows active filters with remove buttons
- **Clear all** — Reset button clears all filters
- **Responsive** — Mobile-friendly layout
- **Theme support** — Dark/light mode CSS variables

### 📊 Current Status
- Code is committed to main branch (SOP-2606 merged)
- Deployed on Render
- Appears to be working in browser testing
- Some browser caching may occur (hard refresh needed)

---

## 9. KEY FILES & LINE REFERENCES

### Critical Frontend Files
| File | Purpose | Key Functions |
|------|---------|---|
| [core.js](core.js) | Navigation, auth, utilities | `navigate()`, `api()`, `$()` |
| [filterBar.js](filterBar.js) | Reusable filter component | `FilterBar` class, `setupFilteredList()` |
| [achats.js](achats.js) | DA/BC/BR management | `initDAFilterBar()`, `loadDA()`, pageLoaders |
| [index.html](index.html) | App shell, page structure | 35+ pages, containers |
| [app.css](app.css) | Styling & theme | CSS variables, `.filter-bar` styles |

### Critical Backend Files
| File | Purpose | Routes |
|------|---------|--------|
| [main.py](main.py) | FastAPI app setup | App initialization, middleware, router registration |
| [database.py](database.py) | Database layer | Compatibility forwarding to database_postgres.py |
| [routes/achats/da.py](routes/achats/da.py) | DA endpoints | GET/POST /api/achats/da |
| [routes/achats/bc.py](routes/achats/bc.py) | BC endpoints | GET/POST /api/achats/bc |
| [routes/achats/br.py](routes/achats/br.py) | BR endpoints | GET/POST /api/achats/br |

---

## 10. RECOMMENDATIONS

### For Filter Bar Debugging
1. **Test locally** — Clone repo, run `npm install` (if needed) or just serve HTML
2. **Check browser console** — Look for `[filterBar.js]` and `[pageLoader]` logs
3. **Use DevTools** — Inspect HTML, verify containers exist and are populated
4. **Hard refresh** — Ctrl+Shift+R (Windows) or Cmd+Shift+R (Mac)
5. **Check network tab** — Verify `/admin/js/filterBar.js` and `/admin/js/achats.js` load

### For Production Issues
1. **Force Render redeploy** — Push dummy commit or use dashboard
2. **Check deployment logs** — Render shows build/runtime errors
3. **Verify database connection** — Check `DATABASE_URL` env var
4. **Test API directly** — Use curl/Postman to test `/api/achats/da` etc.

### For Extending Filter Bars
1. **Add to new section** — Create `init{Section}FilterBar()` function
2. **Define filter config** — Array of filter objects (text/select/date)
3. **Call `setupFilteredList()`** — Pass container ID, filters, and load function
4. **Register pageLoader** — Add to `window.pageLoaders[section] = () => {}`
5. **Add HTML container** — Insert `<div id="filter-bar-{section}"></div>` in index.html

---

## 11. COMPLETE EXECUTION FLOW DIAGRAM

```
┌─────────────────────────────────────────────────────────────────┐
│                     USER LOADS /admin                           │
└─────────────────────┬───────────────────────────────────────────┘
                      ↓
        ┌─────────────────────────────┐
        │ index.html loads in browser │
        │ (35+ pages initially hidden)│
        └─────────────┬───────────────┘
                      ↓
        ┌─────────────────────────────┐
        │ Parse & execute <script> tags│
        │ 1. core.js (nav, auth, utils)
        │ 2. filterBar.js (component)  │
        │ 3. achats.js (DA/BC/BR logic)│
        │ 4. other JS files            │
        └─────────────┬───────────────┘
                      ↓
        ┌─────────────────────────────────────┐
        │ core.js: Check localStorage token   │
        │ - If none: redirect to login        │
        │ - If valid: restore last page       │
        └─────────────┬───────────────────────┘
                      ↓
        ┌─────────────────────────────────────┐
        │ navigate(lastPage || 'dashboard')   │
        │ - Show page element                 │
        │ - Call window.pageLoaders[page]()   │
        └─────────────┬───────────────────────┘
                      ↓
        ┌──────────────────────────────────────┐
        │ PAGE LOADER EXECUTES                 │
        │ e.g., pageLoaders['da']()            │
        │                                      │
        │ 1. initDAFilterBar()                 │
        │    ↓ setupFilteredList()             │
        │    ↓ new FilterBar()                 │
        │    ↓ filterBar.init()                │
        │    → Renders HTML into #filter-bar-da
        │                                      │
        │ 2. loadDA()                          │
        │    ↓ api('/api/achats/da')           │
        │    ↓ renderDATable()                 │
        │    → Populates #da-tb with rows     │
        └──────────────┬───────────────────────┘
                      ↓
        ┌──────────────────────────────────────┐
        │ USER INTERACTS WITH FILTER BAR       │
        │                                      │
        │ Scenario 1: Type in search           │
        │ ↓ input event                        │
        │ ↓ handleTextInput()                  │
        │ ↓ debounce 300ms                     │
        │ ↓ emitChange()                       │
        │ ↓ callback: loadDA(params)           │
        │ ↓ renderDATable(filtered)            │
        │ ↓ updateChips()                      │
        │                                      │
        │ Scenario 2: Select from dropdown     │
        │ ↓ change event                       │
        │ ↓ handleSelectChange()               │
        │ ↓ emitChange() [immediate]           │
        │ ↓ callback: loadDA(params)           │
        │ ↓ renderDATable(filtered)            │
        │                                      │
        │ Scenario 3: Click "✕ Réinitialiser"  │
        │ ↓ clearAll()                         │
        │ ↓ Reset all inputs                   │
        │ ↓ emitChange()                       │
        │ ↓ loadDA() → no filters              │
        │ ↓ Table shows all records            │
        └──────────────┬───────────────────────┘
                      ↓
        ┌──────────────────────────────────────┐
        │ USER CLICKS NAV ITEM (different page)│
        │ e.g., "Bons de Commande"             │
        │                                      │
        │ → navigate('bc')                     │
        │   → Hide page-da                     │
        │   → Show page-bc                     │
        │   → Call pageLoaders['bc']()         │
        │   → initBCFilterBar() + loadBC()     │
        │   → Render BC filter bar             │
        └──────────────────────────────────────┘
```

---

## 12. SUMMARY

SOFEM MES is a sophisticated **manufacturing execution system** with:

- **Clean separation**: Frontend (vanilla JS) ↔ Backend (FastAPI) ↔ Database (PostgreSQL)
- **Single-Page Application**: Dynamic page loading via `navigate()` router
- **Reusable Components**: FilterBar class can be applied to any data list
- **Real-time Features**: Debounced search, immediate dropdowns, chip display
- **Production-Ready**: Docker containerization, Render deployment, security middleware
- **Multi-language Support**: French UI with internationalization considerations

The **filter bar implementation** integrates seamlessly into this architecture:
- Initialized via page loaders when sections become active
- Emits filter changes that trigger data reloading
- Displays active filters as removable chips
- Supports text, select, and date range filters

The system is **fully functional and deployed** on Render production infrastructure.
