# Phase 1 Implementation - Before & After Code Examples

## How to Apply Decorators - Visual Guide

---

## Example 1: Creation Function (HIGH PRIORITY)

### File: `backend/routes/achats/da.py`

#### BEFORE (Current Code - No Logging)
```python
from fastapi import APIRouter, Depends, Request
from backend.database import get_db

router = APIRouter(prefix="/api/achats/da", tags=["achats"])

@router.post("", status_code=201)
def create_da(data: DACreate, user=Depends(get_current_user), db=Depends(get_db)):
    """Create a new purchase request"""
    numero = finalize_number(db, "demandes_achat", "numero", None, "DA", datetime.now().year)
    da_id = exe(db, """
        INSERT INTO demandes_achat (numero, materiau_id, of_id, demandeur_id, created_at)
        VALUES (%s, %s, %s, %s, NOW())
    """, (numero, data.materiau_id, data.of_id, user["id"]))
    
    return {"id": da_id, "da_numero": numero, "message": "Demande créée"}


@router.put("/{da_id}")
def update_da(da_id: int, data: DAUpdate, user=Depends(get_current_user), db=Depends(get_db)):
    """Update a purchase request"""
    exe(db, "UPDATE demandes_achat SET materiau_id=%s, quantity=%s WHERE id=%s",
        (data.materiau_id, data.quantity, da_id))
    
    return {"message": "Demande mise à jour"}


@router.delete("/{da_id}")
def cancel_da(da_id: int, user=Depends(get_current_user), db=Depends(get_db)):
    """Cancel a purchase request"""
    exe(db, "UPDATE demandes_achat SET statut='CANCELLED' WHERE id=%s", (da_id,))
    
    return {"message": "Demande annulée"}
```

#### AFTER (With Activity Logging)
```python
from fastapi import APIRouter, Depends, Request
from backend.database import get_db
from backend.activity_logger import (
    log_database_operation,
    log_with_data,
    log_delete
)

router = APIRouter(prefix="/api/achats/da", tags=["achats"])

@router.post("", status_code=201)
@log_database_operation(action="CREATE", entity_type="DA")
def create_da(data: DACreate, user=Depends(get_current_user), db=Depends(get_db), request: Request = None):
    """Create a new purchase request"""
    numero = finalize_number(db, "demandes_achat", "numero", None, "DA", datetime.now().year)
    da_id = exe(db, """
        INSERT INTO demandes_achat (numero, materiau_id, of_id, demandeur_id, created_at)
        VALUES (%s, %s, %s, %s, NOW())
    """, (numero, data.materiau_id, data.of_id, user["id"]))
    
    # ← Decorator automatically logs this as CREATE action
    return {"id": da_id, "da_numero": numero, "message": "Demande créée"}


@router.put("/{da_id}")
@log_with_data(action="UPDATE", entity_type="DA", entity_id_param="da_id")
def update_da(da_id: int, data: DAUpdate, user=Depends(get_current_user), db=Depends(get_db), request: Request = None):
    """Update a purchase request"""
    exe(db, "UPDATE demandes_achat SET materiau_id=%s, quantity=%s WHERE id=%s",
        (data.materiau_id, data.quantity, da_id))
    
    # ← Decorator automatically logs before/after data
    return {"message": "Demande mise à jour"}


@router.delete("/{da_id}")
@log_delete(entity_type="DA")
def cancel_da(da_id: int, user=Depends(get_current_user), db=Depends(get_db), request: Request = None):
    """Cancel a purchase request"""
    exe(db, "UPDATE demandes_achat SET statut='CANCELLED' WHERE id=%s", (da_id,))
    
    # ← Decorator automatically logs this as DELETE action
    return {"message": "Demande annulée"}
```

**What Changed:**
- ✅ Added 3 decorators (lines 2-5)
- ✅ Added `request: Request = None` parameter to all functions
- ✅ Applied 3 decorators above @router lines
- ✅ No other code changes needed

**What Decorator Does:**
- `@log_database_operation`: Extracts user, IP, captures NEW data
- `@log_with_data`: Captures OLD and NEW data for comparison
- `@log_delete`: Marks action as DELETE in audit trail

---

## Example 2: Status-Changing Function (CRITICAL)

### File: `backend/routes/achats/bc.py`

#### BEFORE (Current Code - No Logging)
```python
@router.put("/{bc_id}/statut")
def update_bc_statut(bc_id: int, statut: str, db=Depends(get_db)):
    """Update BC status"""
    exe(db, "UPDATE bons_commande SET statut=%s WHERE id=%s", (statut, bc_id))
    return {"message": "Statut mis à jour"}
```

#### AFTER (With Activity Logging)
```python
from backend.activity_logger import log_status_transition

@router.put("/{bc_id}/statut")
@log_status_transition(entity_type="BC")
def update_bc_statut(bc_id: int, statut: str, db=Depends(get_db), request: Request = None):
    """Update BC status"""
    # Get old status for logging
    old = q(db, "SELECT statut FROM bons_commande WHERE id=%s", (bc_id,), fetch_one=True)
    
    exe(db, "UPDATE bons_commande SET statut=%s WHERE id=%s", (statut, bc_id))
    
    # Return tuple (entity_id, old_status, new_status)
    return (bc_id, old["statut"], statut)
```

**What Changed:**
- ✅ Added import for `log_status_transition`
- ✅ Added decorator before function
- ✅ Added `request: Request = None` parameter
- ✅ Modified function to return tuple (id, old_status, new_status)
- ✅ Decorated function captures status transitions in audit table

**What Decorator Does:**
- Logs old vs new status
- Records timestamp of transition
- Stores user who made change
- Adds IP address
- Marks ISO 9001 audit trail with WHO/WHEN/WHAT/BEFORE/AFTER

---

## Example 3: User Management (CRITICAL SECURITY)

### File: `backend/routes/auth_routes.py`

#### BEFORE (Current Code - No Logging)
```python
@router.post("/users", dependencies=[Depends(require_admin)])
def create_user(data: UserCreate, db=Depends(get_db)):
    """Create new user"""
    hashed_password = hash_password(data.password)
    user_id = exe(db, """
        INSERT INTO operateurs (nom, prenom, email, password_hash, role)
        VALUES (%s, %s, %s, %s, %s)
    """, (data.nom, data.prenom, data.email, hashed_password, data.role))
    
    return {"id": user_id, "email": data.email}
```

#### AFTER (With Activity Logging)
```python
from backend.activity_logger import log_database_operation

@router.post("/users", dependencies=[Depends(require_admin)])
@log_database_operation(action="CREATE", entity_type="USER")
def create_user(data: UserCreate, db=Depends(get_db), request: Request = None):
    """Create new user"""
    hashed_password = hash_password(data.password)
    user_id = exe(db, """
        INSERT INTO operateurs (nom, prenom, email, password_hash, role)
        VALUES (%s, %s, %s, %s, %s)
    """, (data.nom, data.prenom, data.email, hashed_password, data.role))
    
    # ← Decorator automatically logs: WHO created, WHEN, IP address, new user details
    return {"id": user_id, "email": data.email}
```

**What Changed:**
- ✅ Added decorator (1 line)
- ✅ Added `request: Request = None` parameter
- ✅ No other changes needed

**What Decorator Does:**
- CRITICAL: Logs every user creation for compliance
- Captures admin who created user
- Records timestamp
- Captures IP address
- Stores new user role/email (data)
- Required for ISO 9001 audit trail

---

## Example 4: Inventory Stock Movement (CRITICAL)

### File: `backend/routes/materiaux.py`

#### BEFORE (Current Code - No Logging)
```python
@router.post("/mouvement")
def create_mouvement(data: MouvementCreate, db=Depends(get_db)):
    """Create stock movement"""
    mouvement_id = exe(db, """
        INSERT INTO mouvements_stock (materiau_id, type, quantite, notes)
        VALUES (%s, %s, %s, %s)
    """, (data.materiau_id, data.type, data.quantite, data.notes))
    
    return {"id": mouvement_id, "message": "Mouvement créé"}
```

#### AFTER (With Activity Logging)
```python
from backend.activity_logger import log_database_operation

@router.post("/mouvement")
@log_database_operation(action="CREATE", entity_type="STOCK_MOVEMENT")
def create_mouvement(data: MouvementCreate, db=Depends(get_db), request: Request = None):
    """Create stock movement"""
    mouvement_id = exe(db, """
        INSERT INTO mouvements_stock (materiau_id, type, quantite, notes)
        VALUES (%s, %s, %s, %s)
    """, (data.materiau_id, data.type, data.quantite, data.notes))
    
    # ← Decorator logs: materiau_id, type (IN/OUT), quantite, notes, WHO did it, WHEN, IP
    return {"id": mouvement_id, "message": "Mouvement créé"}
```

**What Changed:**
- ✅ Added decorator (1 line)
- ✅ Added `request: Request = None` parameter
- ✅ No other changes needed

**What Decorator Does:**
- Logs every stock in/out transaction
- Captures quantity changes
- Records reason/notes
- Tracks who made change
- Required for inventory reconciliation

---

## Example 5: OF Production Order (ALREADY PARTIALLY DONE)

### File: `backend/routes/of/of.py`

#### BEFORE (Current - Status Needs Update)
```python
@router.put("/{of_id}")
def update_of(of_id: int, data: dict, user=Depends(get_current_user), db=Depends(get_db)):
    """Update OF details"""
    
    # Get user info
    u = q(db, "SELECT email, role FROM operateurs WHERE id=%s", (user["id"],), fetch_one=True)
    user_email = u["email"] if u else user.get("email", "unknown")
    
    # ... existing code ...
    
    # Existing log calls scattered throughout
    if status_changed:
        log_activity(db, ... )  # ← Already present but scattered
    
    return {"message": "OF updated"}
```

#### AFTER (Enhanced with Decorator)
```python
from backend.activity_logger import log_status_transition

@router.put("/{of_id}")
@log_status_transition(entity_type="OF")
def update_of(of_id: int, data: dict, user=Depends(get_current_user), db=Depends(get_db), request: Request = None):
    """Update OF details"""
    
    # Get old status
    old = q(db, "SELECT status FROM ordres_fabrication WHERE id=%s", (of_id,), fetch_one=True)
    old_status = old["status"] if old else None
    
    # ... existing update code ...
    
    # Keep existing log_activity calls - decorator wraps them
    if status_changed:
        log_activity(db, ... )  # ← Still works, decorator adds context
    
    # IMPORTANT: Return tuple (id, old_status, new_status)
    return (of_id, old_status, new_status)
```

**What Changed:**
- ✅ Added decorator import
- ✅ Added decorator above function
- ✅ Added `request: Request = None` parameter
- ✅ Modified return to be tuple (id, old, new)
- ✅ Keep all existing log_activity() calls - they still work!

**Result:**
- Decorator wraps existing logging
- Standardizes logging format
- Captures IP address automatically
- No duplicate logging - decorator enhances existing calls

---

## Step-by-Step Application Recipe

### For CREATE Functions:
```python
# Step 1: Add import
from backend.activity_logger import log_database_operation

# Step 2: Add decorator
@router.post("/endpoint")
@log_database_operation(action="CREATE", entity_type="ENTITY_TYPE")
def create_entity(data: DataModel, db=Depends(get_db), request: Request = None):
    # Step 3: Execute function normally - no changes needed
    entity_id = exe(db, "INSERT INTO ...", (...))
    return {"id": entity_id, ...}
```

### For UPDATE Functions:
```python
# Step 1: Add import
from backend.activity_logger import log_with_data

# Step 2: Add decorator
@router.put("/entity/{id}")
@log_with_data(action="UPDATE", entity_type="ENTITY_TYPE", entity_id_param="id")
def update_entity(id: int, data: DataModel, db=Depends(get_db), request: Request = None):
    # Step 3: Execute function normally - decorator captures before/after
    exe(db, "UPDATE ... WHERE id=%s", (..., id))
    return {"message": "Updated"}
```

### For DELETE Functions:
```python
# Step 1: Add import
from backend.activity_logger import log_delete

# Step 2: Add decorator
@router.delete("/entity/{id}")
@log_delete(entity_type="ENTITY_TYPE")
def delete_entity(id: int, db=Depends(get_db), request: Request = None):
    # Step 3: Execute function normally
    exe(db, "DELETE FROM ... WHERE id=%s", (id,))
    return {"message": "Deleted"}
```

### For STATUS-CHANGE Functions:
```python
# Step 1: Add import
from backend.activity_logger import log_status_transition

# Step 2: Add decorator
@router.put("/entity/{id}/status")
@log_status_transition(entity_type="ENTITY_TYPE")
def update_status(id: int, new_status: str, db=Depends(get_db), request: Request = None):
    # Step 3: Get old status
    old = q(db, "SELECT status FROM table WHERE id=%s", (id,), fetch_one=True)
    old_status = old["status"] if old else None
    
    # Step 4: Update
    exe(db, "UPDATE table SET status=%s WHERE id=%s", (new_status, id))
    
    # Step 5: Return tuple (id, old_status, new_status)
    return (id, old_status, new_status)
```

---

## Common Issues & Solutions

### Issue 1: Function Not Logging
**Check:**
1. Import statement added? 
2. Decorator applied above @router?
3. Request parameter added?
4. Is function being called?

**Solution:**
```python
# Check if decorator is working
from backend.activity_logger import log_database_operation
print(log_database_operation)  # Should not be None
```

### Issue 2: Old Status Showing as None
**Cause:** Query didn't find record
**Solution:**
```python
# Ensure query before update
old = q(db, "SELECT status FROM table WHERE id=%s", (id,), fetch_one=True)
if old:
    old_status = old["status"]
else:
    old_status = "UNKNOWN"  # ← Fallback
```

### Issue 3: Request Parameter Causes Issues
**Solution:** Must be optional:
```python
# ✅ CORRECT
def function(..., request: Request = None):

# ❌ WRONG
def function(..., request: Request):  # This will error
```

### Issue 4: Multiple Decorators on Same Function
**Solution:** Stack them correctly:
```python
# ✅ CORRECT (outer to inner)
@router.put("/entity/{id}")
@log_status_transition(entity_type="ENTITY_TYPE")  # Outer decorator
@require_auth  # Inner decorator (runs first, then log)
def update_status(...):
```

---

## Testing Your Changes

### Test 1: Function Still Works
```bash
# Make a test request
curl -X POST http://localhost:8000/api/entity \
  -H "Content-Type: application/json" \
  -d '{"field": "value"}'

# Should return 201/200
```

### Test 2: Activity Logged
```sql
-- In database
SELECT * FROM activity_log 
WHERE entity_type = 'ENTITY_TYPE' 
ORDER BY created_at DESC 
LIMIT 1;

-- Should show:
-- entity_type | action | user_email | ip_address | entity_id | changes | created_at
```

### Test 3: Frontend Activity Tab
- Load SOFEM frontend
- Go to Activity Tab
- Should see new entries as you perform actions

---

## Summary Checklist

For EACH function in Phase 1:

- [ ] Import added at top of file
- [ ] Decorator applied above @router
- [ ] `request: Request = None` parameter added
- [ ] For status changes: return tuple (id, old, new)
- [ ] For updates: decorator parameter includes `entity_id_param="param_name"`
- [ ] Function tested and working
- [ ] Activity logged to database
- [ ] Frontend Activity Tab shows entry

---

## Next: Ready for Implementation?

Once you understand these patterns, proceed to:
1. [ACTIVITY_LOGGING_PHASE1_IMPLEMENTATION.md](./ACTIVITY_LOGGING_PHASE1_IMPLEMENTATION.md) - Specific file/line changes
2. Start applying decorators to Phase 1 files
3. Test each module
4. Commit and push
5. Move to Phase 2

Questions? See [ACTIVITY_LOGGING_GUIDE.md](./ACTIVITY_LOGGING_GUIDE.md) for full API reference.
