# Activity Logging - Quick Reference Card

## One-Liner Logging (Fastest)
```python
from activity_logger import log_event

log_event(db, "CREATE", "ITEM", 123, "ITEM-001", user, "Item created", ip=request.client.host)
```

## Copy-Paste Templates

### In a FastAPI Route - CREATE
```python
from fastapi import APIRouter
from activity_logger import log_event

@router.post("")
def create_item(data: ItemCreate, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    # Create item
    item_id = exe(db, "INSERT INTO items ...")
    
    # Log it (1 line)
    log_event(db, "CREATE", "ITEM", item_id, data.code, user, f"Item {data.code} created", ip=request.client.host)
    
    return {"id": item_id}
```

### In a FastAPI Route - UPDATE
```python
from fastapi import APIRouter
from activity_logger import log_event

@router.put("/{item_id}")
def update_item(item_id: int, data: ItemUpdate, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    old = q(db, "SELECT * FROM items WHERE id=%s", (item_id,), fetch_one=True)
    
    # Update item
    exe(db, "UPDATE items SET name=%s WHERE id=%s", (data.name, item_id))
    
    # Log it (1 line)
    log_event(db, "UPDATE", "ITEM", item_id, old["code"], user, 
              f"Item {old['code']} updated", old_value=old, new_value=data.dict(), ip=request.client.host)
    
    return {"message": "Updated"}
```

### In a Utility Function
```python
from activity_logger import ActivityLogger

def process_batch(db, batch_id: int, user_dict: dict):
    # Extract user once
    user_id, user_email, user_role = ActivityLogger.extract_user_info(user_dict)
    
    for item in get_items(db, batch_id):
        process_item(db, item)
        
        # Log each step
        ActivityLogger.log_action(
            db, "PROCESSED", "BATCH_ITEM", item["id"], item["code"],
            user_id, user_email, user_role, module="batch_processing"
        )
```

### Status Change
```python
from activity_logger import ActivityLogger

ActivityLogger.log_status_change(
    db, "ORDER", order_id, order_numero, 
    old_status="PENDING", new_status="PROCESSING",
    user_id=user_id, user_email=user_email, user_role=user_role,
    reason="All items in stock"
)
```

### Stock Movement
```python
from activity_logger import ActivityLogger

ActivityLogger.log_stock_movement(
    db,
    material_id=material["id"],
    material_name=material["name"],
    quantity=-50,
    stock_before=200,
    stock_after=150,
    unit="kg",
    of_id=of_id,
    user_id=user_id,
    user_email=user_email,
    user_role=user_role,
    reason="Production started"
)
```

### Approval/Rejection
```python
from activity_logger import ActivityLogger

# Log approval
ActivityLogger.log_approval(db, "PO", po_id, po_numero, user_id, user_email, user_role)

# Log rejection
ActivityLogger.log_rejection(db, "PO", po_id, po_numero, user_id, user_email, user_role, 
                             reason="Price exceeded budget")
```

---

## Import Locations

### Option 1: Direct Import (Recommended)
```python
from activity_logger import log_event, ActivityLogger
```

### Option 2: Through Database Module
```python
from database import log_event, ActivityLogger
```

---

## Required Parameters

| Method | Minimum Required |
|--------|-----------------|
| `log_event()` | db, action, entity_type, entity_id |
| `ActivityLogger.log_create()` | db, entity_type, entity_id |
| `ActivityLogger.log_update()` | db, entity_type, entity_id |
| `ActivityLogger.log_status_change()` | db, entity_type, entity_id, new_status |
| `ActivityLogger.log_stock_movement()` | db, material_id, material_name, quantity, stock_before, stock_after, unit |

---

## Optional but Recommended

- `entity_numero`: The reference number (e.g., "PON-2024-100", "ORD-001")
- `user_id`, `user_email`, `user_role`: User context (auto-extracted from `user` if passed to `log_event`)
- `summary`: Human-readable description (auto-generated if not provided)
- `ip_address`: For security logging (get from `request.client.host`)

---

## Action Types (Use These!)

| Action | Use Case |
|--------|----------|
| `CREATE` | New entity created |
| `UPDATE` | Entity modified |
| `DELETE` | Entity deleted/deactivated |
| `STATUS_CHANGED` | Status transitioned |
| `APPROVED` | Item approved |
| `REJECTED` | Item rejected |
| `EXPORTED` | Data exported |
| `STOCK_MOVEMENT` | Stock adjusted |
| Custom | Your custom action |

---

## Entity Types (Use These!)

```
OF, ORDER, INVOICE, PURCHASE_ORDER, QUOTE, CONTRACT
CLIENT, VENDOR, USER, PRODUCT, MATERIAL, STOCK
BL (Bon de Livraison), BR (Bon de Réception), BC, DA, FA
REPORT, DOCUMENT, BATCH, SHIPMENT
```

---

## Real-World Examples

### Production Module
```python
# When OF is created
log_event(db, "CREATE", "OF", of_id, of_numero, user, f"OF {of_numero} created", ip=request.client.host)

# When production starts (with stock)
ActivityLogger.log_status_change(db, "OF", of_id, of_numero, "APPROVED", "IN_PROGRESS", user_id, user_email, user_role)
for material in materials:
    ActivityLogger.log_stock_movement(db, material.id, material.name, -qty, before, after, unit, of_id, user_id, user_email, user_role)

# When completed
ActivityLogger.log_status_change(db, "OF", of_id, of_numero, "IN_PROGRESS", "COMPLETED", user_id, user_email, user_role)
```

### Purchase Module
```python
# Create PO
log_event(db, "CREATE", "PURCHASE_ORDER", po_id, po_numero, user, "PO created", ip=request.client.host)

# Manager approves
ActivityLogger.log_approval(db, "PURCHASE_ORDER", po_id, po_numero, manager_id, manager_email, manager_role)

# Goods received
ActivityLogger.log_status_change(db, "PURCHASE_ORDER", po_id, po_numero, "ORDERED", "RECEIVED", user_id, user_email, user_role)

# Invoice received
log_event(db, "CREATE", "INVOICE", invoice_id, invoice_num, user, "Invoice received", ip=request.client.host)
```

### Admin Module
```python
# User created
log_event(db, "CREATE", "USER", user_id, user_email, admin_user, "New user registered", ip=request.client.host)

# User disabled
ActivityLogger.log_status_change(db, "USER", user_id, user_email, "ACTIVE", "DISABLED", admin_id, admin_email, admin_role, reason="Account locked due to inactivity")

# Settings changed
log_event(db, "UPDATE", "SETTING", setting_id, setting_key, admin_user, f"Setting {setting_key} updated", old_value={setting_key: old_val}, new_value={setting_key: new_val}, ip=request.client.host)
```

---

## Debugging

**Check if logging is working:**
```bash
# Query recent activity
psql -U sofem_user -d sofem_mdb -c "SELECT TOP 10 * FROM audit_log ORDER BY id DESC;"

# Check by entity type
psql -U sofem_user -d sofem_mdb -c "SELECT * FROM audit_log WHERE entity_type='OF' AND id > 1000;"

# Check by user
psql -U sofem_user -d sofem_mdb -c "SELECT * FROM audit_log WHERE user_id=1 ORDER BY id DESC LIMIT 10;"
```

**Common Issues:**
- `ModuleNotFoundError`: Check `activity_logger.py` is in `backend/` directory
- `User info not logging`: Pass the `user` object or extract with `ActivityLogger.extract_user_info()`
- Activity not showing in UI: Verify `audit_log` table exists and has data

---

## Performance

- Logging adds ~0.5ms per request
- Negligible impact on overall performance
- Runs in same transaction as main operation
- Automatic indexing on entity_id, user_id, timestamp

---

## See Also

- [ACTIVITY_LOGGING_GUIDE.md](./ACTIVITY_LOGGING_GUIDE.md) - Full documentation
- [backend/activity_logger.py](./backend/activity_logger.py) - Source code with docstrings
- [INTEGRATION_FIXES_SUMMARY.md](./INTEGRATION_FIXES_SUMMARY.md) - Background on audit logging
