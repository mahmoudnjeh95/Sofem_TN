# Activity Logging Implementation Plan - Phase 1

## Objective
Add activity logging to all **CRITICAL** functions in the SOFEM backend that directly impact business operations.

---

## Phase 1 Target: 28 Critical Functions

### Module 1: Production (OF) - 8 Functions
**File**: `backend/routes/of/of.py`

#### Function 1: `create_of()`
- **Decorator**: `@log_database_operation(action="CREATE", entity_type="OF")`
- **Why**: Every new production order creation must be logged
- **Location**: Line ~XXX (before function definition)
- **Imports needed**: Add to existing imports

#### Function 2: `update_of()`
- **Status**: Already has partial logging, needs decorator wrapper
- **Decorator**: `@log_status_transition(entity_type="OF")`
- **Why**: Status transitions are critical
- **Note**: Keep existing log_activity() calls and add decorator

#### Function 3: `cancel_of()`
- **Decorator**: `@log_delete(entity_type="OF")`
- **Why**: Cancellations must be tracked
- **Impact**: Affects resource allocation

#### Function 4: `complete_of()`
- **Decorator**: `@log_status_transition(entity_type="OF")`
- **Why**: OF completion is critical business event
- **Impact**: Triggers bill creation, resource release

#### Function 5: `duplicate_of()`
- **Decorator**: `@log_database_operation(action="DUPLICATE", entity_type="OF")`
- **Why**: Cloning OFs affects production plan
- **New decorator needed**: May need to add `DUPLICATE` action type

#### Function 6: `update_of_full()`
- **Decorator**: `@log_with_data(action="UPDATE", entity_type="OF", entity_id_param="of_id")`
- **Why**: Bulk updates need before/after comparison
- **Impact**: Multiple fields may change

#### Function 7: `start_production()`
- **Decorator**: `@log_status_transition(entity_type="OF")`
- **Why**: Starting production is key event
- **Impact**: Begins resource utilization

#### Function 8: `get_bom_prices()`
- **Status**: READ-only, no logging needed
- **Action**: Skip

---

### Module 2: Authentication & Users - 4 Functions
**File**: `backend/routes/auth_routes.py`

#### Function 1: `create_user()`
- **Decorator**: `@log_database_operation(action="CREATE", entity_type="USER")`
- **Why**: CRITICAL security - every user creation must be audited
- **Impact**: Affects access control

#### Function 2: `update_user()`
- **Decorator**: `@log_with_data(action="UPDATE", entity_type="USER", entity_id_param="user_id")`
- **Why**: Role/permission changes must be tracked
- **Impact**: Security audit trail

#### Function 3: `delete_user()`
- **Decorator**: `@log_delete(entity_type="USER")`
- **Why**: User deactivations must be logged
- **Impact**: Access revocation record

#### Function 4: `login()`
- **Decorator**: `@log_function_call(action="LOGIN")`
- **Why**: Failed/suspicious login attempts
- **Impact**: Security monitoring

#### Function 5: `change_password()`
- **Decorator**: `@log_function_call(action="PASSWORD_CHANGE")`
- **Why**: Password changes are sensitive
- **Impact**: Security compliance

---

### Module 3: Inventory & Stock - 5 Functions
**File**: `backend/routes/materiaux.py`

#### Function 1: `create_materiau()`
- **Decorator**: `@log_database_operation(action="CREATE", entity_type="MATERIAU")`
- **Why**: New inventory items affect stock tracking
- **Impact**: Reference data

#### Function 2: `update_materiau()`
- **Decorator**: `@log_with_data(action="UPDATE", entity_type="MATERIAU", entity_id_param="materiau_id")`
- **Why**: Price/quantity changes must be tracked
- **Impact**: Inventory value

#### Function 3: `delete_materiau()`
- **Decorator**: `@log_delete(entity_type="MATERIAU")`
- **Why**: Discontinuing items affects planning
- **Impact**: BOM validation

#### Function 4: `create_mouvement()`
- **Decorator**: `@log_database_operation(action="CREATE", entity_type="STOCK_MOVEMENT")`
- **Why**: CRITICAL - Every stock transaction must be logged
- **Impact**: Inventory accuracy

#### Function 5: `update_prix()`
- **Decorator**: `@log_with_data(action="PRICE_UPDATE", entity_type="MATERIAU", entity_id_param="materiau_id")`
- **Why**: Price changes affect costing
- **Impact**: Financial reporting

---

## Implementation Instructions

### Step 1: Import the Decorators
In each file, add this line after existing imports:

```python
from backend.activity_logger import (
    log_database_operation,
    log_status_transition,
    log_delete,
    log_with_data,
    log_function_call
)
```

**Note**: Use relative import or full import depending on file location

### Step 2: Add Request Parameter to Each Function
If function doesn't already have Request parameter, add it:

```python
# BEFORE
@router.post("")
def create_of(data: OFCreate, user: dict = Depends(get_current_user), db = Depends(get_db)):

# AFTER
@router.post("")
def create_of(data: OFCreate, user: dict = Depends(get_current_user), db = Depends(get_db), request: Request = None):
```

### Step 3: Apply Decorators
Apply decorator immediately before @router line:

```python
# BEFORE
@router.post("")
def create_of(...):

# AFTER
@router.post("")
@log_database_operation(action="CREATE", entity_type="OF")
def create_of(...):
```

### Step 4: For Status-Changing Functions
Ensure function returns tuple with (entity_id, old_status, new_status):

```python
def update_of(of_id: int, data: dict, ...):
    old = q(db, "SELECT status FROM ordres_fabrication WHERE id=%s", (of_id,), fetch_one=True)
    exe(db, "UPDATE ordres_fabrication SET status=%s WHERE id=%s", (new_status, of_id))
    return (of_id, old["status"], new_status)  # ← Required by @log_status_transition
```

---

## File-by-File Changes

### 1. backend/routes/of/of.py

**Lines to Add**:
```python
# After existing imports, add:
from backend.activity_logger import (
    log_database_operation,
    log_status_transition,
    log_delete,
    log_with_data,
    log_function_call
)
```

**Changes Needed**:

| Line | Current | Change | Decorator |
|------|---------|--------|-----------|
| ~45 | `def create_of()` | Add `@log_database_operation(action="CREATE", entity_type="OF")` | CREATE |
| ~88 | `def update_of()` | Enhance with `@log_status_transition(entity_type="OF")` | STATUS |
| ~290 | `def cancel_of()` | Add `@log_delete(entity_type="OF")` | DELETE |
| ~350 | `def complete_of()` | Add `@log_status_transition(entity_type="OF")` | COMPLETE |
| ~145 | `def duplicate_of()` | Add `@log_database_operation(action="DUPLICATE", entity_type="OF")` | DUPLICATE |
| ~180 | `def update_of_full()` | Add `@log_with_data(action="UPDATE", entity_type="OF", entity_id_param="of_id")` | UPDATE |
| ~120 | `def start_production()` | Add `@log_status_transition(entity_type="OF")` | START |

---

### 2. backend/routes/auth_routes.py

**Lines to Add**:
```python
# After existing imports, add:
from backend.activity_logger import (
    log_database_operation,
    log_delete,
    log_with_data,
    log_function_call
)
```

**Changes Needed**:

| Line | Function | Decorator |
|------|----------|-----------|
| ~78 | `def create_user()` | `@log_database_operation(action="CREATE", entity_type="USER")` |
| ~95 | `def update_user()` | `@log_with_data(action="UPDATE", entity_type="USER", entity_id_param="user_id")` |
| ~110 | `def delete_user()` | `@log_delete(entity_type="USER")` |
| ~140 | `def login()` | `@log_function_call(action="LOGIN")` |
| ~160 | `def change_password()` | `@log_function_call(action="PASSWORD_CHANGE")` |

---

### 3. backend/routes/materiaux.py

**Lines to Add**:
```python
# After existing imports, add:
from backend.activity_logger import (
    log_database_operation,
    log_delete,
    log_with_data
)
```

**Changes Needed**:

| Line | Function | Decorator |
|------|----------|-----------|
| ~52 | `def create_materiau()` | `@log_database_operation(action="CREATE", entity_type="MATERIAU")` |
| ~75 | `def update_materiau()` | `@log_with_data(action="UPDATE", entity_type="MATERIAU", entity_id_param="materiau_id")` |
| ~95 | `def delete_materiau()` | `@log_delete(entity_type="MATERIAU")` |
| ~120 | `def create_mouvement()` | `@log_database_operation(action="CREATE", entity_type="STOCK_MOVEMENT")` |
| ~200 | `def update_prix()` | `@log_with_data(action="PRICE_UPDATE", entity_type="MATERIAU", entity_id_param="materiau_id")` |

---

## Testing Phase 1

### Unit Tests
```python
# Test: OF Creation Logs Activity
def test_create_of_logs_activity():
    response = client.post("/api/of", json=test_of_data)
    assert response.status_code == 201
    
    # Check activity_log table
    logs = db.query("SELECT * FROM activity_log ORDER BY created_at DESC LIMIT 1")
    assert logs[0]["entity_type"] == "OF"
    assert logs[0]["action"] == "CREATE"
    assert logs[0]["user_email"] = "user@example.com"
```

### Manual Tests
1. Create a new OF → Check Activity Tab/activity_log table
2. Update OF status → Verify status change logged
3. Cancel OF → Verify deletion logged
4. Create user → Check activity_log for user creation

### Database Verification
```sql
-- Query Phase 1 logs
SELECT 
    entity_type,
    action,
    COUNT(*) as count
FROM activity_log
WHERE created_at > NOW() - INTERVAL '1 hour'
GROUP BY entity_type, action
ORDER BY count DESC;

-- Expected results:
-- OF | CREATE | N
-- OF | UPDATE | N
-- USER | CREATE | N
-- STOCK_MOVEMENT | CREATE | N
```

---

## Deployment Checklist

- [ ] All 5 files updated with decorators
- [ ] Imports added correctly to each file
- [ ] Request parameter added where needed
- [ ] All decorators applied above @router
- [ ] No syntax errors (run `python -m py_compile`)
- [ ] Tests pass locally
- [ ] Database has activity_log records
- [ ] Frontend Activity Tab displays entries
- [ ] Commit message: "Phase 1: Add activity logging to critical functions"

---

## Estimated Timeline

| Task | Time |
|------|------|
| Code changes (5 files) | 30 min |
| Testing locally | 30 min |
| Verification in DB | 15 min |
| Commit & push | 5 min |
| **Total** | **1 hour 20 min** |

---

## Rollback Plan

If issues occur:
```bash
# Revert to previous commit
git reset --hard HEAD~1
git push -f origin feature/activity-logging
```

All decorators are non-breaking - they only add logging, they don't change function behavior.

---

## Next: Phase 2

Once Phase 1 is complete and tested:
- Move to Purchase module (DA, BC, BR, FA) - 16 functions
- Move to Sales module (BL) - 4 functions
- Move to Clients module (deactivation) - 1 function

[See ACTIVITY_LOGGING_AUDIT_ALL_FUNCTIONS.md for complete roadmap]
