# Activity Logging Guide - SOFEM

## Overview
The `activity_logger.py` module provides a centralized way to log any activity from any function in the SOFEM application.

## Quick Start

### Basic Usage
```python
from activity_logger import ActivityLogger, log_event
from database import get_db

# Simple one-liner logging
log_event(
    db,
    action="CREATE",
    entity_type="INVOICE",
    entity_id=123,
    entity_numero="INV-2024-001",
    user=current_user,
    summary="Invoice created",
    ip_address=request.client.host
)
```

---

## Helper Methods

### 1. Log Creation
```python
ActivityLogger.log_create(
    db,
    entity_type="CLIENT",
    entity_id=45,
    entity_numero="CLI-001",
    user_id=user.get("id"),
    user_email=user.get("email"),
    user_role=user.get("role"),
    new_value={"name": "ACME Corp"},
    summary="New client created",
    module="clients"
)
```

### 2. Log Update
```python
ActivityLogger.log_update(
    db,
    entity_type="ORDER",
    entity_id=789,
    entity_numero="ORD-2024-100",
    user_id=user.get("id"),
    user_email=user.get("email"),
    user_role=user.get("role"),
    old_value={"status": "PENDING"},
    new_value={"status": "PROCESSING"},
    summary="Order status changed",
    module="orders"
)
```

### 3. Log Status Change
```python
ActivityLogger.log_status_change(
    db,
    entity_type="OF",
    entity_id=42,
    entity_numero="OF-2024-001",
    old_status="DRAFT",
    new_status="APPROVED",
    user_id=user.get("id"),
    user_email=user.get("email"),
    user_role=user.get("role"),
    reason="Stock verified",
    module="production"
)
```

### 4. Log Stock Movement
```python
ActivityLogger.log_stock_movement(
    db,
    material_id=5,
    material_name="Steel Sheet",
    quantity=-50,
    stock_before=200,
    stock_after=150,
    unit="kg",
    of_id=42,
    user_id=user.get("id"),
    user_email=user.get("email"),
    user_role=user.get("role"),
    reason="Production started",
    ip_address=request.client.host
)
```

### 5. Log Approval
```python
ActivityLogger.log_approval(
    db,
    entity_type="PURCHASE_ORDER",
    entity_id=100,
    entity_numero="PO-2024-050",
    user_id=user.get("id"),
    user_email=user.get("email"),
    user_role=user.get("role"),
    details={"approved_by_manager": True},
    reason="Budget approved",
    ip_address=request.client.host
)
```

### 6. Log Rejection
```python
ActivityLogger.log_rejection(
    db,
    entity_type="INVOICE",
    entity_id=234,
    entity_numero="INV-2024-050",
    user_id=user.get("id"),
    user_email=user.get("email"),
    user_role=user.get("role"),
    reason="Missing documentation",
    ip_address=request.client.host
)
```

### 7. Log Export
```python
ActivityLogger.log_export(
    db,
    entity_type="REPORT",
    entity_id=567,
    entity_numero="RPT-2024-001",
    export_format="PDF",
    user_id=user.get("id"),
    user_email=user.get("email"),
    user_role=user.get("role"),
    ip_address=request.client.host
)
```

---

## Using with FastAPI RouteHandlers

### Method 1: Using log_event (Simplest)
```python
from fastapi import APIRouter, Depends
from activity_logger import log_event
from database import get_db

@router.post("/items")
def create_item(data: ItemCreate, request: Request,
                user=Depends(get_current_user), db=Depends(get_db)):
    # Create item
    item_id = db.execute(...)
    
    # Log the activity
    log_event(
        db,
        action="CREATE",
        entity_type="ITEM",
        entity_id=item_id,
        entity_numero=data.code,
        user=user,
        summary=f"Item {data.code} created",
        new_value=data.dict(),
        ip_address=request.client.host
    )
    
    return {"id": item_id, "message": "Item created"}
```

### Method 2: Using ActivityLogger (More Control)
```python
from fastapi import APIRouter, Depends
from activity_logger import ActivityLogger
from database import get_db

@router.put("/items/{item_id}")
def update_item(item_id: int, data: ItemUpdate, request: Request,
                user=Depends(get_current_user), db=Depends(get_db)):
    # Get old values
    old = get_item(db, item_id)
    
    # Update item
    db.execute(...)
    
    # Extract user info once
    user_id, user_email, user_role = ActivityLogger.extract_user_info(user)
    
    # Log the activity
    ActivityLogger.log_update(
        db,
        entity_type="ITEM",
        entity_id=item_id,
        entity_numero=old.get("code"),
        user_id=user_id,
        user_email=user_email,
        user_role=user_role,
        old_value=old.dict(),
        new_value=data.dict(),
        summary=f"Item {old.get('code')} updated",
        module="inventory",
        ip_address=request.client.host
    )
    
    return {"message": "Item updated"}
```

---

## Logging from Utility Functions

### Creating a Logging-Aware Utility Function
```python
# In a utility service module
from activity_logger import ActivityLogger
from database import get_db

def process_order(db, order_id: int, user_dict: dict, ip: str = None):
    """Process an order and log all activities"""
    
    # Extract user info once
    user_id, user_email, user_role = ActivityLogger.extract_user_info(user_dict)
    
    # Process order items
    items = get_order_items(db, order_id)
    for item in items:
        # Process each item
        process_item(db, item)
        
        # Log each item processing
        ActivityLogger.log_action(
            db,
            action="PROCESSED",
            entity_type="ORDER_ITEM",
            entity_id=item["id"],
            user_id=user_id,
            user_email=user_email,
            user_role=user_role,
            summary=f"Order item {item['code']} processed",
            module="fulfillment",
            ip_address=ip
        )
    
    # Log the final order status
    ActivityLogger.log_status_change(
        db,
        entity_type="ORDER",
        entity_id=order_id,
        old_status="PENDING",
        new_status="COMPLETED",
        user_id=user_id,
        user_email=user_email,
        user_role=user_role,
        reason="All items processed",
        module="fulfillment"
    )
```

---

## Common Parameters

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `db` | Connection | ✓ | Database connection |
| `action` | str | ✓ | Action type (CREATE, UPDATE, DELETE, etc.) |
| `entity_type` | str | ✓ | Entity type (OF, CLIENT, INVOICE, etc.) |
| `entity_id` | int | ✓ | Entity ID |
| `entity_numero` | str | ✗ | Entity reference number |
| `user_id` | int | ✗ | User ID performing action |
| `user_email` | str | ✗ | User email |
| `user_role` | str | ✗ | User role |
| `summary` | str | ✗ | Activity summary (auto-generated if not provided) |
| `old_value` | dict | ✗ | Previous values (for updates) |
| `new_value` | dict | ✗ | New values |
| `reason` | str | ✗ | Reason for action |
| `module` | str | ✗ | Application module (auto-derived if not provided) |
| `ip_address` | str | ✗ | User IP address |

---

## ISO 9001 Compliance

All logging calls automatically record:
- **WHO**: user_id, user_email, user_role
- **WHEN**: Automatic timestamp
- **WHAT**: action, entity_type, changes_summary
- **WHERE**: application_module, entity_id
- **WHY**: reason field

---

## Database Recording

All activities are stored in the `audit_log` table with full audit trail:

```sql
SELECT id, action_type, entity_type, entity_id, changes_summary, 
       user_email, timestamp_utc
FROM audit_log
ORDER BY id DESC
LIMIT 10;
```

---

## Best Practices

1. **Always include user context**: Pass `user` object or extract user info
2. **Use meaningful summaries**: Helps with troubleshooting and compliance
3. **Include before/after for updates**: Provides full audit trail
4. **Log sensitive operations**: Approvals, rejections, cancellations
5. **Use consistent entity types**: INVOICE, ORDER, CLIENT, etc. (uppercase)
6. **Include IP address** when available: Security and troubleshooting

---

## Examples by Module

### Orders/Production (OF)
```python
from activity_logger import ActivityLogger

# Log OF creation
ActivityLogger.log_create(db, "OF", of_id, of_numero, user_id, user_email, user_role,
                          summary=f"OF {of_numero} created for product {product_code}")

# Log OF approval
ActivityLogger.log_approval(db, "OF", of_id, of_numero, user_id, user_email, user_role,
                            reason="Stock verified and allocated")

# Log status change
ActivityLogger.log_status_change(db, "OF", of_id, of_numero, "DRAFT", "APPROVED",
                                 user_id, user_email, user_role)

# Log production start with stock movements
for material in materials:
    ActivityLogger.log_stock_movement(db, material.id, material.name, -qty, before, after,
                                      material.unit, of_id, user_id, user_email, user_role)
```

### Purchases
```python
from activity_logger import ActivityLogger

# Log purchase order creation
ActivityLogger.log_create(db, "PO", po_id, po_numero, user_id, user_email, user_role,
                          summary="Purchase order created")

# Log vendor approval
ActivityLogger.log_approval(db, "PO", po_id, po_numero, user_id, user_email, user_role,
                            reason="Vendor confirmed delivery date")

# Log receipt
ActivityLogger.log_status_change(db, "PO", po_id, po_numero, "ORDERED", "RECEIVED",
                                 user_id, user_email, user_role)
```

### Clients
```python
from activity_logger import ActivityLogger

# Log client update
old_data = get_client(db, client_id)
ActivityLogger.log_update(db, "CLIENT", client_id, client_code, user_id, user_email, user_role,
                          old_value=old_data, new_value=new_data,
                          summary=f"Client {client_code} contact info updated")
```

---

## Troubleshooting

**Q: I'm getting "module not found" error**
- Ensure `activity_logger.py` is in the `backend/` directory
- Import correctly: `from activity_logger import ActivityLogger`

**Q: User info not being logged**
- Check that `user` object is being passed correctly
- Use `ActivityLogger.extract_user_info(user)` to debug

**Q: Activity not appearing in Activity Tab**
- Verify `audit_log` table has data: `SELECT COUNT(*) FROM audit_log;`
- Check frontend is querying the correct table

---

## See Also
- [INTEGRATION_FIXES_SUMMARY.md](./INTEGRATION_FIXES_SUMMARY.md) - Core logging implementation
- [ISO9001_AUDIT_IMPLEMENTATION.md](./docs/ISO9001_AUDIT_IMPLEMENTATION.md) - Compliance details
