> **Historical document.** The level-based helpers described below (`require_roles_or_higher_decorator`, `require_role_decorator`, `check_role_access`) had no caller and were removed. The current model is in `docs/ARCHITECTURE.md` ("Roles") and `docs/ACCESS_MATRIX.md`.

# SOFEM MES v6.0 — Backend RBAC Implementation Guide

## Phase 1 Status: ✅ COMPLETE
Frontend RBAC layer implemented with role-based nav visibility and page access checks.

## Phase 2: Backend Permission Checks (Next Steps)

This guide shows how to add role-based permission checks to FastAPI endpoints using decorators.

---

## Adding Role Checks to Endpoints

### 1. Update `auth.py` with New Role Validators

Add these new decorators to `backend/auth.py`:

```python
from functools import wraps
from typing import List

# ── RBAC Role Definitions (Phase 2) ───────────────────────
RBAC_ROLES = {
    "ADMIN": {"label": "Administrator", "can_access": lambda role: True},
    "MANAGER": {"label": "Responsable", "can_access": lambda role: role in ["ADMIN", "MANAGER"]},
    "CHEF_ATELIER": {"label": "Chef Atelier", "can_access": lambda role: role in ["ADMIN", "MANAGER", "CHEF_ATELIER"]},
    "WAREHOUSE_MANAGER": {"label": "Chef Magasin", "can_access": lambda role: role in ["ADMIN", "MANAGER", "WAREHOUSE_MANAGER"]},
    "QUALITY_MANAGER": {"label": "Chef Qualité", "can_access": lambda role: role in ["ADMIN", "MANAGER", "QUALITY_MANAGER"]},
    "FINANCE": {"label": "Finance", "can_access": lambda role: role in ["ADMIN", "MANAGER", "FINANCE"]},
    "OPERATOR": {"label": "Opérateur", "can_access": lambda role: role in ["ADMIN", "OPERATOR"]},
}

def require_role(allowed_role: str):
    """
    Decorator to require a specific role.
    Usage: @require_role("CHEF_ATELIER")
    """
    def decorator(func):
        @wraps(func)
        async def wrapper(*args, user=None, **kwargs):
            if not user or user.get("role") != allowed_role:
                raise HTTPException(403, f"Accès refusé. Rôle requis: {allowed_role}")
            return await func(*args, user=user, **kwargs)
        return wrapper
    return decorator

def require_roles(allowed_roles: List[str]):
    """
    Decorator to require one of multiple roles.
    Usage: @require_roles(["ADMIN", "MANAGER"])
    """
    def decorator(func):
        @wraps(func)
        async def wrapper(*args, user=None, **kwargs):
            if not user or user.get("role") not in allowed_roles:
                role_list = ", ".join(allowed_roles)
                raise HTTPException(403, f"Accès refusé. Rôles requis: {role_list}")
            return await func(*args, user=user, **kwargs)
        return wrapper
    return decorator

def require_roles_or_higher(min_role: str):
    """
    Decorator to require a role at a certain level or higher.
    Role hierarchy: ADMIN > MANAGER > (others at same level)
    Usage: @require_roles_or_higher("MANAGER")  # Allows ADMIN and MANAGER
    """
    role_hierarchy = {
        "ADMIN": 5,
        "MANAGER": 4,
        "CHEF_ATELIER": 3,
        "WAREHOUSE_MANAGER": 3,
        "QUALITY_MANAGER": 3,
        "FINANCE": 3,
        "OPERATOR": 1,
    }
    
    def decorator(func):
        @wraps(func)
        async def wrapper(*args, user=None, **kwargs):
            user_role = user.get("role") if user else None
            min_level = role_hierarchy.get(min_role, 0)
            user_level = role_hierarchy.get(user_role, -1)
            
            if user_level < min_level:
                raise HTTPException(403, f"Accès refusé. Niveau requis: {min_role}")
            return await func(*args, user=user, **kwargs)
        return wrapper
    return decorator

def check_role_access(user_role: str, required_role: str) -> bool:
    """
    Helper to check if a user can access a resource.
    Returns True if user has required role, False otherwise.
    """
    if not user_role or user_role not in RBAC_ROLES:
        return False
    return required_role in [user_role, "ADMIN", "MANAGER"]
```

---

## Example Endpoint Implementations

### Example 1: CHEF_ATELIER Can View/Edit OF, But Not Invoices

```python
from auth import require_role, require_roles

# ── OF ENDPOINT (CHEF_ATELIER can access) ─────────────────

@router.get("/{of_id}")
@require_roles(["ADMIN", "MANAGER", "CHEF_ATELIER"])
def get_of(of_id: int, user=Depends(require_any_role), db=Depends(get_db)):
    """
    Get OF by ID.
    Accessible to: ADMIN, MANAGER, CHEF_ATELIER
    """
    of = q(db, "SELECT * FROM ordres_fabrication WHERE id=%s", (of_id,), fetch_one=True)
    if not of:
        raise HTTPException(404, "OF non trouvé")
    return serialize(of)

@router.put("/{of_id}")
@require_roles(["ADMIN", "MANAGER", "CHEF_ATELIER"])
def update_of(of_id: int, data: dict, user=Depends(require_any_role), db=Depends(get_db)):
    """
    Update OF status.
    Accessible to: ADMIN, MANAGER, CHEF_ATELIER
    """
    exe(db, "UPDATE ordres_fabrication SET statut=%s WHERE id=%s", (data["statut"], of_id))
    return {"statut": data["statut"]}

# ── FACTURE ENDPOINT (CHEF_ATELIER CANNOT access) ────────────

@router.get("/factures/{of_id}")
@require_roles(["ADMIN", "MANAGER", "FINANCE"])  # CHEF_ATELIER cannot see!
def get_facture(of_id: int, user=Depends(require_any_role), db=Depends(get_db)):
    """
    Get invoice for OF.
    Accessible to: ADMIN, MANAGER, FINANCE only
    """
    facture = q(db, "SELECT * FROM factures WHERE of_id=%s", (of_id,), fetch_one=True)
    if not facture:
        raise HTTPException(404, "Facture non trouvée")
    return serialize(facture)
```

### Example 2: WAREHOUSE_MANAGER Can Manage Stock

```python
@router.patch("/api/stock/{material_id}")
@require_roles(["ADMIN", "MANAGER", "WAREHOUSE_MANAGER"])
def update_stock(material_id: int, qty: float, user=Depends(require_any_role), db=Depends(get_db)):
    """
    Update material stock quantity.
    Accessible to: ADMIN, MANAGER, WAREHOUSE_MANAGER
    
    CHEF_ATELIER can view but cannot modify (no PUT/PATCH).
    """
    exe(db, "UPDATE materiaux SET stock_actuel=%s WHERE id=%s", (qty, material_id))
    log_activity(db, user, f"Stock updated: material {material_id} → {qty}")
    return {"stock_actuel": qty}
```

### Example 3: Only ADMIN Can Modify Settings

```python
@router.get("/api/settings")
@require_any_role  # Everyone can read settings
def get_settings(db=Depends(get_db)):
    """Get all settings."""
    settings = q(db, "SELECT * FROM settings")
    return serialize(settings)

@router.put("/api/settings/{key}")
@require_role("ADMIN")  # Only ADMIN can edit
def update_setting(key: str, value: str, user=Depends(require_any_role), db=Depends(get_db)):
    """
    Update a setting.
    Accessible to: ADMIN only
    """
    exe(db, "UPDATE settings SET value=%s WHERE key=%s", (value, key))
    log_activity(db, user, f"Setting updated: {key} = {value}")
    return {"key": key, "value": value}
```

### Example 4: Quality Manager Can Create NC

```python
@router.post("/api/nc")
@require_roles(["ADMIN", "MANAGER", "QUALITY_MANAGER"])
def create_nc(data: NCCreate, user=Depends(require_any_role), db=Depends(get_db)):
    """
    Create a Non-Conformity report.
    Accessible to: ADMIN, MANAGER, QUALITY_MANAGER
    """
    nc_row = q(db, """
        INSERT INTO non_conformites (of_id, description, severity)
        VALUES (%s, %s, %s)
        RETURNING id
    """, (data.of_id, data.description, data.severity), fetch_one=True)
    
    log_activity(db, user, f"NC created: {data.description}")
    return {"id": nc_row["id"], "status": "created"}
```

---

## API Permission Matrix

| Endpoint | Method | ADMIN | MANAGER | CHEF | WAREHOUSE | QUALITY | FINANCE | OPERATOR |
|----------|--------|-------|---------|------|-----------|---------|---------|----------|
| `/api/of` | GET | ✓ | ✓ | ✓ | — | — | — | — |
| `/api/of` | POST | ✓ | ✓ | ✓ | — | — | — | — |
| `/api/of/{id}` | PUT | ✓ | ✓ | ✓ | — | — | — | — |
| `/api/stock` | GET | ✓ | ✓ | ✓ | ✓ | — | — | — |
| `/api/stock` | PUT | ✓ | ✓ | — | ✓ | — | — | — |
| `/api/da` | GET | ✓ | ✓ | ✓ | ✓ | — | — | — |
| `/api/da` | POST | ✓ | ✓ | ✓ | ✓ | — | — | — |
| `/api/factures` | GET | ✓ | ✓ | — | — | — | ✓ | — |
| `/api/factures` | POST | ✓ | ✓ | — | — | — | ✓ | — |
| `/api/nc` | POST | ✓ | ✓ | — | — | ✓ | — | — |
| `/api/settings` | GET | ✓ | ✓ | — | — | — | ✓ | — |
| `/api/settings` | PUT | ✓ | — | — | — | — | — | — |
| `/api/users` | POST | ✓ | — | — | — | — | — | — |

---

## Testing Role-Based Access

### 1. Test with Invalid Role

```bash
# Try to access factures as CHEF_ATELIER (should fail with 403)
curl -X GET http://localhost/api/factures/1 \
  -H "Authorization: Bearer TOKEN_WITH_CHEF_ATELIER_ROLE"

# Expected response:
# {"detail": "Accès refusé. Rôles requis: ADMIN, MANAGER, FINANCE"}
```

### 2. Test with Valid Role

```bash
# Access factures as FINANCE (should succeed)
curl -X GET http://localhost/api/factures/1 \
  -H "Authorization: Bearer TOKEN_WITH_FINANCE_ROLE"

# Expected response:
# {facture data...}
```

### 3. Automated Test (pytest)

```python
# tests/test_rbac.py
import pytest
from fastapi.testclient import TestClient
from main import app

client = TestClient(app)

def test_chef_atelier_can_see_of():
    """CHEF_ATELIER can view OF"""
    token = get_test_token("CHEF_ATELIER")
    res = client.get("/api/of/1", headers={"Authorization": f"Bearer {token}"})
    assert res.status_code == 200

def test_chef_atelier_cannot_see_factures():
    """CHEF_ATELIER cannot view factures"""
    token = get_test_token("CHEF_ATELIER")
    res = client.get("/api/factures/1", headers={"Authorization": f"Bearer {token}"})
    assert res.status_code == 403
    assert "Accès refusé" in res.json()["detail"]

def test_finance_can_see_factures():
    """FINANCE can view factures"""
    token = get_test_token("FINANCE")
    res = client.get("/api/factures/1", headers={"Authorization": f"Bearer {token}"})
    assert res.status_code == 200
```

---

## Migration Path: Adding Role Checks

### Step 1: Add Decorators to `auth.py` (This document)
```bash
# Already provided above
```

### Step 2: Update Critical Endpoints
Start with the most sensitive endpoints:
1. Factures (FINANCE only)
2. Settings (ADMIN only)
3. Users (ADMIN only)

### Step 3: Expand to All Endpoints
Work section by section:
- OF routes
- Stock/Inventory routes
- DA/BC/BR routes
- Quality routes
- Analytics routes

### Step 4: Add Tests
For each role-protected endpoint, add pytest tests to verify:
- Authorized role can access (200)
- Unauthorized role gets 403
- Unauthenticated gets 401

---

## Timeline

- **Phase 1 (DONE):** Frontend RBAC UI layer ✅
- **Phase 2 (Next):** Backend permission decorators (this guide)
- **Phase 3:** Full endpoint protection rollout
- **Phase 4:** E2E testing & refinement

---

**Branch:** `feature/rbac-ui-roles`  
**Status:** Phase 1 Complete, Phase 2 Ready  
**Last Updated:** May 21, 2026
