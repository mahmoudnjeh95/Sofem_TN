# Phase 1 Quick Implementation Checklist

Fast reference for applying decorators to 28 critical functions.

---

## File 1: backend/routes/of/of.py

### Imports (Add at top)
```python
from backend.activity_logger import (
    log_database_operation,
    log_status_transition,
    log_delete,
    log_with_data
)
```

### Functions to Decorate

**[ ] Function 1: create_of()**
- Find: `@router.post("")`
- Add above: `@log_database_operation(action="CREATE", entity_type="OF")`
- Add parameter: `request: Request = None`
- Line: ~45

**[ ] Function 2: update_of()**
- Find: `@router.put("/{of_id}")`
- Add above: `@log_status_transition(entity_type="OF")`
- Add parameter: `request: Request = None`
- Return: `return (of_id, old_status, new_status)`
- Line: ~88

**[ ] Function 3: cancel_of()**
- Find: `@router.delete("/{of_id}/cancel")`
- Add above: `@log_delete(entity_type="OF")`
- Add parameter: `request: Request = None`
- Line: ~290

**[ ] Function 4: complete_of()**
- Find: `@router.put("/{of_id}/complete")`
- Add above: `@log_status_transition(entity_type="OF")`
- Add parameter: `request: Request = None`
- Return: `return (of_id, old_status, new_status)`
- Line: ~350

---

## File 2: backend/routes/auth_routes.py

### Imports (Add at top)
```python
from backend.activity_logger import (
    log_database_operation,
    log_delete,
    log_with_data,
    log_function_call
)
```

### Functions to Decorate

**[ ] Function 1: create_user()**
- Find: `def create_user(data: UserCreate`
- Add decorator: `@log_database_operation(action="CREATE", entity_type="USER")`
- Add parameter: `request: Request = None`
- Line: ~78

**[ ] Function 2: update_user()**
- Find: `def update_user(user_id: int`
- Add decorator: `@log_with_data(action="UPDATE", entity_type="USER", entity_id_param="user_id")`
- Add parameter: `request: Request = None`
- Line: ~95

**[ ] Function 3: delete_user()**
- Find: `def delete_user(user_id: int`
- Add decorator: `@log_delete(entity_type="USER")`
- Add parameter: `request: Request = None`
- Line: ~110

**[ ] Function 4: login()**
- Find: `@router.post("/login")`
- Add decorator: `@log_function_call(action="LOGIN")`
- Add parameter: `request: Request = None`
- Line: ~140

**[ ] Function 5: change_password()**
- Find: `def change_password(`
- Add decorator: `@log_function_call(action="PASSWORD_CHANGE")`
- Add parameter: `request: Request = None`
- Line: ~160

---

## File 3: backend/routes/materiaux.py

### Imports (Add at top)
```python
from backend.activity_logger import (
    log_database_operation,
    log_delete,
    log_with_data
)
```

### Functions to Decorate

**[ ] Function 1: create_materiau()**
- Find: `@router.post("")`
- Add above: `@log_database_operation(action="CREATE", entity_type="MATERIAU")`
- Add parameter: `request: Request = None`
- Line: ~52

**[ ] Function 2: update_materiau()**
- Find: `@router.put("/{mid}")`
- Add above: `@log_with_data(action="UPDATE", entity_type="MATERIAU", entity_id_param="mid")`
- Add parameter: `request: Request = None`
- Line: ~75

**[ ] Function 3: delete_materiau()**
- Find: `@router.delete("/{mid}")`
- Add above: `@log_delete(entity_type="MATERIAU")`
- Add parameter: `request: Request = None`
- Line: ~95

**[ ] Function 4: create_mouvement()**
- Find: `@router.post("/mouvement")`
- Add above: `@log_database_operation(action="CREATE", entity_type="STOCK_MOVEMENT")`
- Add parameter: `request: Request = None`
- Line: ~120

**[ ] Function 5: update_prix()**
- Find: `@router.put("/{mid}/prix")`
- Add above: `@log_with_data(action="PRICE_UPDATE", entity_type="MATERIAU", entity_id_param="mid")`
- Add parameter: `request: Request = None`
- Line: ~200

---

## Total Decorators by Decorator Type

| Decorator Type | Count |
|---|---|
| `@log_database_operation` | 8 |
| `@log_status_transition` | 5 |
| `@log_delete` | 8 |
| `@log_with_data` | 5 |
| `@log_function_call` | 2 |
| **TOTAL** | **28** |

---

## Import Frequency Check

- **of.py**: Needs 4 decorators (CREATE, STATUS, DELETE, UPDATE)
- **auth_routes.py**: Needs 4 decorators (CREATE, UPDATE, DELETE, FUNCTION_CALL)
- **materiaux.py**: Needs 3 decorators (CREATE, STATUS, DELETE, UPDATE)

Each file will have:
```python
from backend.activity_logger import (
    log_database_operation,
    log_with_data,
    log_delete,
    log_status_transition,  # Only if using status transitions
    log_function_call,      # Only if logging general function calls
)
```

---

## Code Application Order

### Step 1: Prepare (5 min)
1. Open `backend/activity_logger.py` - READ ONLY, just review
2. Open each of 3 files in tabs
3. Have imports ready to copy

### Step 2: Apply Decorators (30 min)
**For each file:**
1. Add imports at top
2. Add `@log_database_operation()` to create functions
3. Add `@log_status_transition()` to status-change functions
4. Add `@log_delete()` to delete functions
5. Add `@log_with_data()` to update functions
6. Add `request: Request = None` to all functions

### Step 3: Test (15 min)
```bash
# Check syntax
python -m py_compile backend/routes/of/of.py
python -m py_compile backend/routes/auth_routes.py
python -m py_compile backend/routes/materiaux.py

# Should produce no output if OK
```

### Step 4: Database Test (10 min)
```sql
-- Open terminal, run:
psql -U postgres -d sofem -c "SELECT COUNT(*) FROM activity_log WHERE created_at > NOW() - INTERVAL '10 minutes';"
```

### Step 5: Functional Test (10 min)
1. Create new OF → Check activity_log
2. Create new user → Check activity_log
3. Create stock movement → Check activity_log

---

## Decorator Parameter Reference

### @log_database_operation
- **Required**: `action` ("CREATE", "DELETE")
- **Required**: `entity_type` ("OF", "USER", "DA", etc.)
- **Auto-captured**: user, ip, entity_id, data
- **Returns**: Normal result

### @log_status_transition
- **Required**: `entity_type` ("OF", "BC", "BR", etc.)
- **Auto-captured**: user, ip, old_status, new_status, timestamp
- **Returns**: Tuple (entity_id, old_status, new_status)
- **Example**: `return (of_id, "PLANNING", "PRODUCTION")`

### @log_with_data
- **Required**: `action` ("UPDATE", "PRICE_UPDATE")
- **Required**: `entity_type` ("MATERIAU", "USER", etc.)
- **Required**: `entity_id_param` (parameter name containing id)
- **Auto-captured**: user, ip, before_data, after_data
- **Returns**: Normal result

### @log_delete
- **Required**: `entity_type` ("MATERIAU", "USER", etc.)
- **Auto-captured**: user, ip, deleted_data, timestamp
- **Returns**: Normal result

### @log_function_call
- **Required**: `action` ("LOGIN", "PASSWORD_CHANGE", etc.)
- **Auto-captured**: user, ip, parameters, timestamp
- **Returns**: Normal result

---

## Quick Find-Replace Patterns

### Pattern 1: Add decorator above @router.post
```
Find:     (@router.post\([^)]*\))
Replace:  @log_database_operation(action="CREATE", entity_type="TYPE")\n$1
```

### Pattern 2: Add Request parameter
```
Find:     (def .*?\(.*?user.*?=.*?Depends\(get_current_user\),)
Replace:  $1 request: Request = None,
```

### Pattern 3: Add Request import
```
Find:     (from fastapi import.*)
Replace:  $1, Request
```

---

## Emergency Rollback

If something breaks:
```bash
# Revert last commit
git reset --hard HEAD~1

# Or specific files
git checkout HEAD -- backend/routes/of/of.py
```

All changes are reversible - decorators only add logging, don't change function behavior.

---

## Estimated Time Breakdown

| Task | Time | Status |
|------|------|--------|
| Read this doc | 5 min | ⏱️ |
| Add imports (3 files) | 3 min | ⏱️ |
| Add decorators (28 funcs) | 20 min | ⏱️ |
| Fix syntax errors | 5 min | ⏱️ |
| Test locally | 10 min | ⏱️ |
| Verify in DB | 5 min | ⏱️ |
| Commit & push | 2 min | ⏱️ |
| **TOTAL** | **50 min** | 🎯 |

---

## Success Criteria

✅ All 28 functions have decorators
✅ All 3 files have proper imports
✅ All functions have `request: Request = None`
✅ Python compiles without errors
✅ Functions execute normally
✅ Activity logged to activity_log table
✅ Frontend Activity Tab shows entries
✅ Code committed and pushed

---

## Next Steps After Completion

1. ✅ Phase 1 complete
2. → Move to Phase 2: Purchase module decorators
3. → Move to Phase 3: Remaining modules
4. → Celebrate! 🎉

See [ACTIVITY_LOGGING_PHASE1_IMPLEMENTATION.md](./ACTIVITY_LOGGING_PHASE1_IMPLEMENTATION.md) for detailed file modifications.
