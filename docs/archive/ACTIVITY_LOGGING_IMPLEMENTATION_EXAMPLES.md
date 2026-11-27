# Activity Logging - Implementation Examples

## How to Add Decorators to Existing Functions

This guide shows exactly where and how to add activity logging decorators to your existing code.

---

## Example 1: Adding to OF Module

### File: `backend/routes/of/of.py`

#### Step 1: Import Decorators
```python
# After existing imports, add:
from activity_logger import log_database_operation, log_status_transition, log_function_call
```

#### Step 2: Add Decorators to Functions

**Before (no logging):**
```python
@router.post("")
def create_of(data: OFCreate, user=Depends(get_current_user), db=Depends(get_db)):
    # Create OF logic
    of_id = exe(db, "INSERT INTO ordres_fabrication ...")
    return {"id": of_id}
```

**After (with logging):**
```python
@router.post("")
@log_database_operation(action="CREATE", entity_type="OF")
def create_of(data: OFCreate, user=Depends(get_current_user), db=Depends(get_db), request: Request = None):
    # Create OF logic (unchanged)
    of_id = exe(db, "INSERT INTO ordres_fabrication ...")
    return {"id": of_id}
```

**Status Change Functions:**
```python
@router.put("/{of_id}")
@log_status_transition(entity_type="OF")
def update_of(of_id: int, data: OFUpdate, user=Depends(require_any_role), db=Depends(get_db), request: Request = None):
    old_status = of["statut"]
    new_status = data.statut
    # Status update logic
    exe(db, "UPDATE ordres_fabrication SET statut=%s WHERE id=%s", (new_status, of_id))
    # Must return (entity_id, old_status, new_status) for decorator
    return (of_id, old_status, new_status)
```

---

## Example 2: Adding to Clients Module

### File: `backend/routes/clients.py`

#### Step 1: Import
```python
from activity_logger import log_database_operation, log_with_data
```

#### Step 2: Decorate Functions

**Create Client:**
```python
@router.post("")
@log_database_operation(action="CREATE", entity_type="CLIENT")
def create_client(data: ClientCreate, user=Depends(get_current_user), db=Depends(get_db), request: Request):
    code = next_code(db)
    cid = exe(db, "INSERT INTO clients (...) VALUES (...)", (...))
    return {"id": cid, "code": code}
```

**Update Client:**
```python
@router.put("/{cid}")
@log_with_data(action="UPDATE", entity_type="CLIENT", entity_id_param="cid")
def update_client(cid: int, data: ClientUpdate, user=Depends(get_current_user), db=Depends(get_db), request: Request):
    exe(db, "UPDATE clients SET ... WHERE id=%s", (..., cid))
    return {"message": "Client updated"}
```

---

## Example 3: Adding to Purchase Module

### File: `backend/routes/achats/da.py`

#### Import Decorators
```python
from activity_logger import log_database_operation, log_status_transition
```

#### Decorate Purchase Requests
```python
@router.post("")
@log_database_operation(action="CREATE", entity_type="DA")
def create_da(data: DACreate, user=Depends(get_current_user), db=Depends(get_db), request: Request):
    numero = temp_numero("DA", db)
    da_id = exe(db, "INSERT INTO demandes_achat (...) VALUES (...)", (...))
    return {"id": da_id, "numero": numero}


@router.put("/{da_id}")
@log_status_transition(entity_type="DA")
def update_da_status(da_id: int, data: DAUpdate, user=Depends(get_current_user), db=Depends(get_db), request: Request):
    old = q(db, "SELECT statut FROM demandes_achat WHERE id=%s", (da_id,), fetch_one=True)
    exe(db, "UPDATE demandes_achat SET statut=%s WHERE id=%s", (data.statut, da_id))
    return (da_id, old["statut"], data.statut)
```

---

## Example 4: Adding to Inventory Module

### File: `backend/routes/stock.py` (new or existing)

```python
from activity_logger import log_function_call

@router.post("/movements")
@log_function_call(action="ADJUSTED", entity_type="STOCK")
def adjust_stock(
    db: Connection,
    material_id: int,
    quantity_change: float,
    reason: str,
    user: dict = Depends(get_current_user),
    request: Request = None
):
    """Adjust stock for a material"""
    exe(db, """
        UPDATE materiaux 
        SET stock_actuel = stock_actuel + %s 
        WHERE id=%s
    """, (quantity_change, material_id))
    
    return {"message": f"Stock adjusted by {quantity_change}", "success": True}
```

---

## Example 5: Adding to Reports Module

### File: `backend/routes/reports.py`

```python
from activity_logger import log_function_call

@router.post("/export")
@log_function_call(action="EXPORTED", entity_type="REPORT")
def export_report(
    report_type: str,
    date_from: str,
    date_to: str,
    user: dict = Depends(get_current_user),
    db: Connection = Depends(get_db),
    request: Request = None
):
    """Generate and export a report"""
    # Generate report
    file_path = generate_report(db, report_type, date_from, date_to)
    
    return {"file": file_path, "exported": True}
```

---

## Applying Decorators - Step by Step

### Step 1: Identify the Function
```python
def create_order(data: OrderData, user=Depends(...), db=Depends(...)):
    # Function body
```

### Step 2: Add One Decorator Line
```python
@log_database_operation(action="CREATE", entity_type="ORDER")  # ← Add this line
def create_order(data: OrderData, user=Depends(...), db=Depends(...)):
    # Function body (unchanged)
```

### Step 3: (Optional) Add Request Parameter
```python
@log_database_operation(action="CREATE", entity_type="ORDER")
def create_order(data: OrderData, user=Depends(...), db=Depends(...), request: Request = None):  # ← Add request
    # Function body (unchanged)
```

---

## Testing Your Decorators

### Test 1: Verify Function Still Works
```bash
curl -X POST http://localhost:8000/api/orders \
  -H "Content-Type: application/json" \
  -d '{"name":"Test Order"}'
# Should return normal response
```

### Test 2: Check Activity Log
```bash
psql -U sofem_user -d sofem_mdb -c "
  SELECT action_type, entity_type, changes_summary, user_email, timestamp_utc 
  FROM audit_log 
  WHERE entity_type='ORDER' 
  ORDER BY id DESC 
  LIMIT 5;
"
```

### Test 3: View in Activity Tab
- Ensure frontend queries `audit_log` table
- Should show new entries with action, entity, user, timestamp

---

## Checklists

### Before Adding Decorator
- [ ] Function has `db` parameter
- [ ] Function has `user` parameter (may need to add)
- [ ] Optionally add `request: Request = None` parameter for IP logging
- [ ] Imported decorator from `activity_logger`

### After Adding Decorator
- [ ] Function still executes normally
- [ ] Function returns expected results
- [ ] Entry appears in `audit_log` table
- [ ] All user info is populated (email, role, id)

---

## Common Patterns

### Pattern 1: FastAPI Route with All Logging
```python
from fastapi import APIRouter, Depends, Request, HTTPException

@router.post("/items")
@log_database_operation(action="CREATE", entity_type="ITEM")
def create_item(
    data: ItemCreate,
    user: dict = Depends(get_current_user),
    db: Connection = Depends(get_db),
    request: Request = None
) -> dict:
    """Creates a new item"""
    item_id = exe(db, "INSERT INTO items ...")
    return {"id": item_id, "message": "Item created"}
```

### Pattern 2: Status Update with Status Logging
```python
@router.put("/items/{item_id}")
@log_status_transition(entity_type="ITEM")
def approve_item(
    item_id: int,
    user: dict = Depends(get_current_user),
    db: Connection = Depends(get_db),
    request: Request = None
):
    """Approves an item"""
    old = q(db, "SELECT status FROM items WHERE id=%s", (item_id,), fetch_one=True)
    new_status = "APPROVED"
    
    exe(db, "UPDATE items SET status=%s WHERE id=%s", (new_status, item_id))
    
    # Must return tuple for status transition logging
    return (item_id, old["status"], new_status)
```

### Pattern 3: Utility Function with Logging
```python
from activity_logger import log_function_call

def transfer_stock(
    db: Connection,
    from_id: int,
    to_id: int,
    quantity: float,
    reason: str = None,
    user: dict = None
):
    """Transfer stock between locations"""
    exe(db, "UPDATE locations SET qty=qty-%s WHERE id=%s", (quantity, from_id))
    exe(db, "UPDATE locations SET qty=qty+%s WHERE id=%s", (quantity, to_id))
    return True

# In main code:
@log_function_call(action="TRANSFERRED", entity_type="STOCK")
def api_transfer_stock(
    from_id: int,
    to_id: int,
    quantity: float,
    user: dict = Depends(get_current_user),
    db: Connection = Depends(get_db),
    request: Request = None
):
    return transfer_stock(db, from_id, to_id, quantity, user=user)
```

---

## Troubleshooting

### Issue: No Activity Log Entry
**Solution:**
- Check function has `db` parameter
- Check function has `user` parameter 
- Check `user` has "id", "email", "role" keys
- Query audit_log: `SELECT COUNT(*) FROM audit_log;` (should increase)

### Issue: Import Error
**Solution:**
```python
# Correct:
from activity_logger import log_database_operation

# Wrong:
from database.activity_logger import log_database_operation
from activity_logger.decorators import log_database_operation
```

### Issue: Decorator Doesn't Apply
**Solution:**
- Check syntax has parentheses: `@log_database_operation()`
- Check import is at top of file
- Check function has required parameters
- Restart backend service after changes

---

## Next Steps

1. **Identify functions** to add logging to
2. **Import decorators** from `activity_logger`
3. **Add decorator** line above function
4. **Add request parameter** (optional but recommended)
5. **Test** function works
6. **Verify** activity log shows entries

---

## See Also

- [ACTIVITY_LOGGING_DECORATORS.md](./ACTIVITY_LOGGING_DECORATORS.md) - Decorator reference
- [ACTIVITY_LOGGING_GUIDE.md](./ACTIVITY_LOGGING_GUIDE.md) - Full logging guide
- [backend/activity_logger.py](./backend/activity_logger.py) - Source code
