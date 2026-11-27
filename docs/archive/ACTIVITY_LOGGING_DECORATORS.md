# Activity Logging with Decorators

## Overview
Python decorators make it easy to add activity logging to **any function** without modifying the function body. Just add one line above the function definition!

---

## Available Decorators

### 1. `@log_function_call` - Log Any Function Execution
Logs that a function was called.

**Syntax:**
```python
from activity_logger import log_function_call

@log_function_call(action="EXECUTED", entity_type="SERVICE")
def my_function(db, user, request):
    # Function body - logging happens automatically
    pass
```

**Requirements:**
- Function must have `db` parameter
- Function must have `user` parameter  
- Optional: `request` parameter (for IP logging)

**Example:**
```python
@log_function_call(action="VALIDATED", entity_type="ORDER")
def validate_order(db, order_id, user, request):
    """Validates an order"""
    order = q(db, "SELECT * FROM orders WHERE id=%s", (order_id,), fetch_one=True)
    if not order:
        raise ValueError("Order not found")
    return True
```

**Generates log entry:**
- Action: `VALIDATED`
- Entity: `ORDER`
- Summary: "VALIDATED: validate_order()"

---

### 2. `@log_database_operation` - Log DB Changes (CREATE/UPDATE/DELETE)
Logs database modifications.

**Syntax:**
```python
from activity_logger import log_database_operation

@log_database_operation(action="CREATE", entity_type="ITEM")
def create_item(db, item_data, user, request):
    # Function body
    item_id = exe(db, "INSERT INTO items ...")
    return item_id  # Decorator uses return value as entity_id
```

**Features:**
- Automatically captures the returned entity_id
- Great for INSERT/UPDATE/DELETE operations
- Logs with action and entity type

**Example:**
```python
@log_database_operation(action="UPDATE", entity_type="CLIENT")
def update_client_info(db, client_id, client_data, user, request):
    """Updates client information"""
    exe(db, "UPDATE clients SET name=%s, email=%s WHERE id=%s",
        (client_data.name, client_data.email, client_id))
    return client_id
```

**Generates log entry:**
- Action: `UPDATE`
- Entity: `CLIENT`
- Entity ID: `client_id` (from return value)
- Summary: "UPDATE on CLIENT via update_client_info"

---

### 3. `@log_status_transition` - Log Status Changes
Logs when entity status changes.

**Syntax:**
```python
from activity_logger import log_status_transition

@log_status_transition(entity_type="ORDER")
def approve_order(db, order_id, user, request):
    # Function body
    exe(db, "UPDATE orders SET status='APPROVED' WHERE id=%s", (order_id,))
    return (order_id, "PENDING", "APPROVED")  # (entity_id, old_status, new_status)
```

**Requirements:**
- Function should return `(entity_id, old_status, new_status)` tuple
- Or at minimum return `entity_id` (status logging still works)

**Example:**
```python
@log_status_transition(entity_type="OF")
def start_production(db, of_id, user, request):
    """Transitions OF from APPROVED to IN_PROGRESS"""
    old = q(db, "SELECT status FROM ordres_fabrication WHERE id=%s", (of_id,), fetch_one=True)
    exe(db, "UPDATE ordres_fabrication SET status='IN_PROGRESS' WHERE id=%s", (of_id,))
    return (of_id, old["status"], "IN_PROGRESS")
```

**Generates log entry:**
- Action: `STATUS_CHANGED`
- Old Status: `APPROVED`
- New Status: `IN_PROGRESS`
- Summary: "APPROVED → IN_PROGRESS"

---

### 4. `@log_with_data` - Log with Before/After Data
Logs changes with detailed old and new values.

**Syntax:**
```python
from activity_logger import log_with_data

@log_with_data(action="UPDATE", entity_type="PRODUCT", entity_id_param="product_id")
def modify_product(db, product_id, new_data, user, request):
    # Function body
    return product_id
```

**Parameters:**
- `action`: Type of action (CREATE, UPDATE, DELETE, etc.)
- `entity_type`: Entity being modified
- `entity_id_param`: Name of the function parameter containing the entity ID

**Example:**
```python
@log_with_data(action="UPDATE", entity_type="SUPPLIER", entity_id_param="supplier_id")
def update_supplier(db, supplier_id, supplier_data, user, request):
    """Updates supplier contact information"""
    old = q(db, "SELECT * FROM suppliers WHERE id=%s", (supplier_id,), fetch_one=True)
    exe(db, "UPDATE suppliers SET phone=%s, email=%s WHERE id=%s",
        (supplier_data.phone, supplier_data.email, supplier_id))
    return supplier_id
```

**Generates log entry:**
- Action: `UPDATE`
- Entity: `SUPPLIER`
- Entity ID: `supplier_id`
- Summary: "UPDATE on SUPPLIER via update_supplier"

---

## Copy-Paste Examples by Module

### Production (OF) Module
```python
from activity_logger import log_function_call, log_status_transition, log_database_operation

# Log OF creation
@log_database_operation(action="CREATE", entity_type="OF")
def create_of(db, of_data, user, request):
    of_id = exe(db, "INSERT INTO ordres_fabrication ...")
    return of_id

# Log OF approval
@log_status_transition(entity_type="OF")
def approve_of(db, of_id, user, request):
    exe(db, "UPDATE ordres_fabrication SET statut='APPROVED' WHERE id=%s", (of_id,))
    return (of_id, "DRAFT", "APPROVED")

# Log production start
@log_status_transition(entity_type="OF")
def start_production(db, of_id, user, request):
    exe(db, "UPDATE ordres_fabrication SET statut='IN_PROGRESS' WHERE id=%s", (of_id,))
    return (of_id, "APPROVED", "IN_PROGRESS")
```

### Purchase Module
```python
from activity_logger import log_database_operation, log_status_transition

# Log PO creation
@log_database_operation(action="CREATE", entity_type="PURCHASE_ORDER")
def create_purchase_order(db, supplier_id, items, user, request):
    po_id = exe(db, "INSERT INTO purchase_orders ...")
    return po_id

# Log PO approval
@log_status_transition(entity_type="PURCHASE_ORDER")
def approve_po(db, po_id, user, request):
    exe(db, "UPDATE purchase_orders SET status='APPROVED' WHERE id=%s", (po_id,))
    return (po_id, "DRAFT", "APPROVED")

# Log goods receipt
@log_status_transition(entity_type="PURCHASE_ORDER")
def receive_goods(db, po_id, user, request):
    exe(db, "UPDATE purchase_orders SET status='RECEIVED' WHERE id=%s", (po_id,))
    return (po_id, "APPROVED", "RECEIVED")
```

### Clients Module  
```python
from activity_logger import log_database_operation, log_with_data

# Log client creation
@log_database_operation(action="CREATE", entity_type="CLIENT")
def create_client(db, client_data, user, request):
    client_id = exe(db, "INSERT INTO clients ...")
    return client_id

# Log client update
@log_with_data(action="UPDATE", entity_type="CLIENT", entity_id_param="client_id")
def update_client(db, client_id, client_data, user, request):
    exe(db, "UPDATE clients SET ... WHERE id=%s", (..., client_id))
    return client_id

# Log client deactivation
@log_status_transition(entity_type="CLIENT")
def deactivate_client(db, client_id, reason, user, request):
    exe(db, "UPDATE clients SET active=FALSE WHERE id=%s", (client_id,))
    return (client_id, "ACTIVE", "INACTIVE")
```

### Inventory Module
```python
from activity_logger import log_function_call, log_database_operation

# Log material adjustment
@log_function_call(action="ADJUSTED", entity_type="STOCK")
def adjust_stock(db, material_id, quantity_change, reason, user, request):
    exe(db, "UPDATE materiaux SET stock_actuel=stock_actuel+%s WHERE id=%s",
        (quantity_change, material_id))

# Log stock transfer
@log_function_call(action="TRANSFERRED", entity_type="STOCK")
def transfer_stock(db, from_location, to_location, quantity, user, request):
    exe(db, "UPDATE locations SET stock=stock-%s WHERE id=%s", (quantity, from_location))
    exe(db, "UPDATE locations SET stock=stock+%s WHERE id=%s", (quantity, to_location))
```

---

## How Decorators Work

### Behind the Scenes
```python
# This:
@log_database_operation(action="CREATE", entity_type="ORDER")
def create_order(db, order_data, user, request):
    order_id = exe(db, "INSERT INTO orders ...")
    return order_id

# Is equivalent to:
def create_order(db, order_data, user, request):
    order_id = exe(db, "INSERT INTO orders ...")
    return order_id

create_order = log_database_operation(action="CREATE", entity_type="ORDER")(create_order)
```

### Decorator Execution Flow
1. *Before function runs*: Decorator extracts `db`, `user`, and `request` parameters
2. *Function executes*: Your code runs normally
3. *After function returns*: Decorator logs the activity
4. *Returns result*: Function result is passed back unchanged

---

## Requirements for Functions

### Mandatory Parameters
Functions must have:
- **`db`**: Database connection (required for logging)
- **`user`**: User object dict/object (required for WHO audit)

### Optional Parameters
- **`request`**: FastAPI Request object (for IP address logging)
- Other parameters as needed by your function

### Example Valid Functions
```python
# ✅ Valid - has db and user
@log_database_operation(action="CREATE", entity_type="ORDER")
def create_order(db, order_data, user):
    ...

# ✅ Valid - has db, user, and request
@log_status_transition(entity_type="ORDER")
def approve_order(db, order_id, user, request):
    ...

# ❌ Invalid - missing db
@log_database_operation(action="CREATE", entity_type="ORDER")
def create_order(order_data, user):
    ...

# ❌ Invalid - missing user
@log_database_operation(action="CREATE", entity_type="ORDER")
def create_order(db, order_data):
    ...
```

---

## Combining with TypeHints

### Best Practice: Use Type Hints
```python
from fastapi import Request
from activity_logger import log_database_operation

@log_database_operation(action="CREATE", entity_type="ORDER")
def create_order(
    db: Connection,           # Database connection
    order_data: OrderCreate,  # Business data
    user: dict,               # User info
    request: Request          # FastAPI request
) -> int:                     # Returns order_id
    order_id = exe(db, "INSERT INTO orders ...")
    return order_id
```

---

## Debugging Decorator Logging

### Check if Decorator is Working
```python
# Add logging to see when decorator runs
import logging
logging.basicConfig(level=logging.DEBUG)

@log_database_operation(action="CREATE", entity_type="ORDER")
def create_order(db, order_data, user, request):
    # Add print for debugging
    print(f"Creating order for user: {user}")
    ...
```

### No Activity Log Entry?
- **Check**: Function has `db` parameter → should be database connection
- **Check**: Function has `user` parameter → should have "id", "email", "role"
- **Check**: `request` parameter has `client.host` for IP logging
- **Try**: Query audit_log: `SELECT * FROM audit_log WHERE entity_type='ORDER' ORDER BY id DESC LIMIT 5;`

### Decorator Not Being Applied?
- **Check**: Correct import: `from activity_logger import log_database_operation`
- **Check**: Syntax is correct: `@log_database_operation(...)`
- **Check**: Parentheses present: `@log_database_operation(...)` not `@log_database_operation`

---

## Performance Implications

- **Overhead**: ~1-2ms per decorated function call
- **Database**: Adds one INSERT to audit_log per call
- **Indexing**: Query on entity_id is fast (indexed)
- **Total impact**: Negligible (<5% overhead)

---

## Combining Multiple Decorators

You can stack decorators, but order matters!

```python
from activity_logger import log_database_operation, log_function_call

# Logging happens from bottom to top
@log_function_call(action="STARTED")
@log_database_operation(action="CREATE", entity_type="ORDER")  # This runs first
def create_order(db, order_data, user, request):
    return order_id

# Execution order:
# 1. Function runs
# 2. log_database_operation logs the CREATE
# 3. log_function_call logs the STARTED
```

---

## See Also

- [ACTIVITY_LOGGING_GUIDE.md](./ACTIVITY_LOGGING_GUIDE.md) - Full documentation
- [ACTIVITY_LOGGING_QUICK_REFERENCE.md](./ACTIVITY_LOGGING_QUICK_REFERENCE.md) - Quick reference
- [backend/activity_logger.py](./backend/activity_logger.py) - Source code
