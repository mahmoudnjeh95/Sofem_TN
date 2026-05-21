# SOFEM MES v6.0 — Role-Based Access Control (RBAC) Matrix

## Overview
SOFEM MES implements role-based UI and API access. Each user role has a specific set of visible pages, editable data, and API permissions. This document defines the complete RBAC structure.

---

## Role Definitions

| Role | Purpose | Use Case |
|------|---------|----------|
| **ADMIN** | Full system access | System administrators, company leadership |
| **MANAGER** | Production & finance oversight | Supervisors, operations managers |
| **CHEF_ATELIER** | Workshop production | Production floor supervisors, line managers |
| **WAREHOUSE_MANAGER** | Inventory & procurement | Warehouse staff, stock controllers |
| **QUALITY_MANAGER** | Quality assurance & non-conformities | Quality engineers, inspectors |
| **FINANCE** | Invoicing & financial reporting | Accountants, finance staff |
| **OPERATOR** | Assigned operations only | Factory floor workers |

---

## PAGE VISIBILITY & ACCESS MATRIX

```
┌────────────────────┬───────┬─────────┬──────────────┬──────────────┬────────────┬─────────┬──────────┐
│ Page               │ ADMIN │ MANAGER │ CHEF_ATELIER │ WAREHOUSE    │ QUALITY    │ FINANCE │ OPERATOR │
├────────────────────┼───────┼─────────┼──────────────┼──────────────┼────────────┼─────────┼──────────┤
│ Dashboard          │ ✓ ALL │ ✓ ALL   │ ✓ PROD ONLY  │ ✓ STOCK      │ ✓ QC       │ ✓ FIN   │ ✓ OPS    │
│ OF / Monitoring    │ ✓ RW  │ ✓ RW    │ ✓ RW FULL    │ —            │ —          │ —       │ —        │
│ BL / Delivery      │ ✓ RW  │ ✓ RW    │ ✓ RW         │ ✓ RW         │ ✓ INSPECT  │ —       │ —        │
│ Stock / Inventory  │ ✓ RW  │ ✓ RW    │ ✓ VIEW       │ ✓ RW FULL    │ —          │ —       │ —        │
│ DA (Purchase Req)  │ ✓ RW  │ ✓ RW    │ ✓ CREATE     │ ✓ MANAGE     │ —          │ —       │ —        │
│ Factures & Invoice │ ✓ RW  │ ✓ RW    │ —            │ —            │ —          │ ✓ RW    │ —        │
│ Analytics & Reports│ ✓ RW  │ ✓ RW    │ —            │ —            │ ✓ QA       │ ✓ FIN   │ —        │
│ Activity & Audit   │ ✓ RW  │ ✓ VIEW  │ —            │ —            │ —          │ —       │ —        │
│ Settings           │ ✓ RW  │ VIEW    │ —            │ —            │ —          │ —       │ —        │
│ Trésorerie         │ ✓ RW  │ ✓ RW    │ —            │ —            │ —          │ —       │ —        │
│ Maintenance        │ ✓ RW  │ ✓ RW    │ ✓ VIEW       │ —            │ —          │ —       │ —        │
│ NC / Quality Plan  │ ✓ RW  │ ✓ RW    │ —            │ —            │ ✓ RW       │ —       │ —        │
│ Planning           │ ✓ RW  │ ✓ RW    │ ✓ VIEW       │ —            │ —          │ —       │ —        │
│ Clients            │ ✓ RW  │ ✓ RW    │ —            │ —            │ —          │ ✓ VIEW  │ —        │
│ Products           │ ✓ RW  │ ✓ RW    │ —            │ ✓ VIEW       │ —          │ —       │ —        │
│ Users & Operators  │ ✓ RW  │ —       │ —            │ —            │ —          │ —       │ —        │
└────────────────────┴───────┴─────────┴──────────────┴──────────────┴────────────┴─────────┴──────────┘

Legend:  ✓ = Visible  —  = Hidden  | RW = Read/Write | VIEW = Read-only | CREATE = Can create only | MANAGE = Full manage
```

---

## PAGE PERMISSIONS DETAIL

### CHEF_ATELIER (Production Supervisor)
**Visible Pages:**
- Dashboard (production KPIs only)
- OF / Monitoring (full read/write — create, edit, advance status)
- BL / Delivery (read/write)
- Stock / Inventory (read-only view)
- DA / Purchase Requests (create new DAs)
- Maintenance (read-only, can log tasks)

**Hidden Pages:**
- Factures, Analytics, Audit Logs, Settings, Trésorerie, NC/Quality, Planning, Clients, Products, Users

**Key Actions:**
- ✓ Create, edit, and advance OFs to next status
- ✓ View and manage BLs linked to OFs
- ✓ Request materials via DA (without approval override)
- ✓ View current stock levels
- ✗ Cannot see billing-related items (Factures, Fiche, Internal Rapport)

---

### WAREHOUSE_MANAGER (Inventory Manager)
**Visible Pages:**
- Dashboard (stock & supply chain KPIs only)
- Stock / Inventory (full read/write — adjust stock, manage locations)
- DA / Purchase Requests (full management — approve, reject, track)
- BL / Delivery (read/write — inspect & receive)

**Hidden Pages:**
- OF, Analytics, Audit Logs, Settings, Factures, Trésorerie, NC/Quality, Planning, Clients, Products, Users

**Key Actions:**
- ✓ Manage stock levels and reorder points
- ✓ Create, edit, and approve purchase requests
- ✓ Receive and inspect deliveries
- ✓ Manage warehouse locations and stock movements

---

### QUALITY_MANAGER (Quality Assurance)
**Visible Pages:**
- Dashboard (quality KPIs only)
- NC / Non-Conformities (full read/write)
- Analytics -> Quality Reports (quality metrics & trends)
- BL / Delivery (read-only, can inspect & mark pass/fail)

**Hidden Pages:**
- OF, Stock, DA, Factures, Audit Logs, Settings, Trésorerie, Planning, Clients, Products, Users

**Key Actions:**
- ✓ Create and manage non-conformity reports
- ✓ View quality analytics and trends
- ✓ Inspect and approve deliveries for quality
- ✓ Generate quality reports

---

### FINANCE (Accounting / Finance)
**Visible Pages:**
- Dashboard (financial KPIs only)
- Factures / Invoices (full read/write — generate, export, manage)
- Analytics -> Financial Reports (revenue, margins, costs)
- Trésorerie (cash management, payments)
- Settings (finance settings, FODEC, TVA rates) — read-only

**Hidden Pages:**
- OF, Stock, DA, Audit Logs, NC/Quality, Planning, Maintenance, Users

**Key Actions:**
- ✓ Generate and manage invoices
- ✓ View financial analytics and margins
- ✓ Manage cash flow and payments
- ✓ View (not edit) company settings

---

### OPERATOR (Factory Worker)
**Visible Pages:**
- Dashboard (only assigned operations)
- OF / Monitoring (view assigned operations, can log time & status)

**Hidden Pages:**
- All others

**Key Actions:**
- ✓ View assigned operations only
- ✓ Log operation start/end times
- ✓ Update operation status (COMPLETED, etc.)

---

### MANAGER (General Supervisor)
**Visible Pages:**
- All pages (full read/write where applicable)
- Cannot edit system settings or user roles

**Hidden Pages:**
- None

**Key Actions:**
- ✓ Full access to OF, Stock, DA, BL, Analytics, Trésorerie
- ✗ Cannot modify Settings (admin only)
- ✗ Cannot create/delete users (admin only)

---

### ADMIN (System Administrator)
**Visible Pages:**
- All pages with full read/write access

**Key Actions:**
- ✓ Manage users and roles
- ✓ Edit all settings
- ✓ View audit logs
- ✓ System administration

---

## API ENDPOINT PERMISSIONS

All API endpoints use the following permission decorators:

```python
@require_any_role                    # All authenticated users
@require_manager_or_admin            # Manager+
@require_admin                       # Admin only
@require_role("CHEF_ATELIER")        # Specific role
@require_roles(["WAREHOUSE", "MANAGER"])  # Multiple roles
```

### Common Endpoint Patterns

| Endpoint | Method | ADMIN | MANAGER | CHEF_ATELIER | WAREHOUSE | QUALITY | FINANCE | OPERATOR |
|----------|--------|-------|---------|--------------|-----------|---------|---------|----------|
| `/api/of` | GET | ✓ | ✓ | ✓ | — | — | — | — |
| `/api/of` | POST | ✓ | ✓ | ✓ | — | — | — | — |
| `/api/stock` | GET | ✓ | ✓ | ✓ | ✓ | — | — | — |
| `/api/stock` | PUT | ✓ | ✓ | — | ✓ | — | — | — |
| `/api/da` | POST | ✓ | ✓ | ✓ | ✓ | — | — | — |
| `/api/facture` | GET | ✓ | ✓ | — | — | — | ✓ | — |
| `/api/settings` | GET | ✓ | ✓ | — | — | — | ✓ | — |
| `/api/settings` | PUT | ✓ | — | — | — | — | — | — |

---

## FRONTEND IMPLEMENTATION

### Core RBAC Config (core.js)
```javascript
const RBAC_CONFIG = {
  ADMIN: { label: 'Admin', pages: ['all'] },
  MANAGER: { label: 'Responsable', pages: ['all_except_settings_edit'] },
  CHEF_ATELIER: { label: 'Chef Atelier', pages: ['of', 'bl', 'stock_view', 'da_create', 'monitoring', 'maintenance_view'] },
  WAREHOUSE_MANAGER: { label: 'Chef Magasin', pages: ['stock', 'da', 'bl', 'dashboard_stock'] },
  QUALITY_MANAGER: { label: 'Chef Qualité', pages: ['nc', 'analytics_quality', 'bl_inspect', 'dashboard_quality'] },
  FINANCE: { label: 'Finance', pages: ['factures', 'analytics_finance', 'tresorerie', 'settings_view'] },
  OPERATOR: { label: 'Opérateur', pages: ['of_assigned'] }
};
```

### Nav Item Hiding
```javascript
// Check role before showing nav item
function isPageVisible(page, userRole) {
  const config = RBAC_CONFIG[userRole];
  if (!config) return false;
  if (config.pages.includes('all')) return true;
  return config.pages.includes(page);
}

// In HTML: data-role-required attribute
<a class="nav-item" data-page="factures" data-role-required="FINANCE,ADMIN,MANAGER">
  📄 Factures
</a>
```

### Grayed-out Effect for Hidden Pages
```css
.nav-item[data-hidden="true"] {
  opacity: 0.5;
  cursor: not-allowed;
  pointer-events: none;
}

.nav-item[data-hidden="true"]::after {
  content: " (accès refusé)";
  font-size: 9px;
  color: var(--red);
}
```

---

## BACKEND IMPLEMENTATION

### Permission Decorators (auth.py)
```python
def require_role(role):
    """Require specific role"""
    def decorator(func):
        async def wrapper(*args, **kwargs):
            user = kwargs.get('user')
            if not user or user.get('role') != role:
                raise HTTPException(403, "Accès refusé")
            return await func(*args, **kwargs)
        return wrapper
    return decorator

def require_roles(allowed_roles):
    """Require one of multiple roles"""
    def decorator(func):
        async def wrapper(*args, **kwargs):
            user = kwargs.get('user')
            if not user or user.get('role') not in allowed_roles:
                raise HTTPException(403, "Accès refusé")
            return await func(*args, **kwargs)
        return wrapper
    return decorator
```

---

## ROLE ASSIGNMENT & TESTING

### Assigning Roles to Users
Roles are assigned via `/api/users/{user_id}` PUT endpoint (ADMIN only):

```bash
curl -X PUT http://localhost/api/users/5 \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"role": "CHEF_ATELIER"}'
```

### Testing Role-Based UI
1. Log in as ADMIN → See all pages
2. Switch to CHEF_ATELIER role → Refresh page → Should hide Factures, Analytics, Settings
3. Try direct URL `/admin/index.html?page=factures` → Should be blocked or redirected
4. Check browser console → Verify nav items are hidden with `data-hidden="true"`

---

## GRADUAL ROLLOUT PLAN

**Phase 1 (Current Branch):** UI visibility layer
- Hide/show nav items based on role
- Gray out forbidden items with tooltip
- No backend changes yet

**Phase 2 (Follow-up PR):** Backend permission checks
- Add @require_role decorators to all endpoints
- Return 403 Forbidden for unauthorized roles

**Phase 3 (Follow-up PR):** Testing & refinement
- E2E tests for each role
- Fine-tune dashboard KPIs per role

---

## FAQ

**Q: Can a user have multiple roles?**
A: Not in this design. Each user has a single primary role. If needed in future, implement role arrays.

**Q: What about "view-only" vs "can create/edit"?**
A: Controlled via page visibility (e.g., CHEF_ATELIER sees Stock but read-only). Backend still enforces via API.

**Q: How do we handle cross-role collaboration?**
A: E.g., CHEF_ATELIER requests stock via DA → WAREHOUSE_MANAGER approves. Same page, different buttons visible.

**Q: What if a role needs to see a page but not edit?**
A: Use "VIEW" permission level. Page is visible but all edit buttons are hidden/disabled.

---

**Created:** May 21, 2026  
**Branch:** `feature/rbac-ui-roles`  
**Status:** Phase 1 (UI Layer)
