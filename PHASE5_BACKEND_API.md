# PHASE 5: Backend API Implementation Guide

## Overview
Backend enhancements required to support:
1. Activity logging and persistence
2. Stock management and automatic deduction
3. Real-time workflow updates

## API Endpoints to Implement

### 1. Activity Logging Endpoints

#### Create Activity Log Entry
```http
POST /api/activities
Content-Type: application/json

{
  "userId": "USER123",
  "action": "CREATE",
  "entity": "ORDER",
  "entityId": "ORD001",
  "entityName": "Order #2024-001",
  "details": {
    "materialsCount": 3,
    "totalAmount": 5000
  },
  "changes": {
    "before": {},
    "after": { "status": "CREATED" }
  },
  "timestamp": "2026-04-10T14:30:00Z"
}
```

**Response (201)**
```json
{
  "id": "ACT-1712761800000-abc12def",
  "timestamp": "2026-04-10T14:30:00Z",
  "status": "SUCCESS",
  "...": "rest of activity object"
}
```

#### Retrieve Activities (Paginated)
```http
GET /api/activities?page=1&limit=50&action=CREATE&entity=ORDER&startDate=2026-04-01&endDate=2026-04-10
```

**Response (200)**
```json
{
  "data": [
    {
      "id": "ACT-...",
      "timestamp": "...",
      "userId": "USER123",
      "action": "CREATE",
      "entity": "ORDER",
      "status": "SUCCESS"
    }
  ],
  "total": 150,
  "page": 1,
  "limit": 50,
  "pages": 3
}
```

#### Get Activity Summary
```http
GET /api/activities/summary?timeRange=24h
```

**Response (200)**
```json
{
  "total": 145,
  "success": 143,
  "errors": 2,
  "byAction": {
    "CREATE": 45,
    "UPDATE": 78,
    "DELETE": 22
  },
  "byEntity": {
    "ORDER": 85,
    "MATERIAL": 60
  },
  "topUsers": [
    { "name": "Ahmad Hassan", "count": 45 },
    { "name": "Fatima Ali", "count": 38 }
  ]
}
```

### 2. Stock Management Endpoints

#### Get Material Stock
```http
GET /api/materials/MAT001/stock
```

**Response (200)**
```json
{
  "materialId": "MAT001",
  "materialName": "Steel Rod 12mm",
  "available": 245,
  "reserved": 50,
  "total": 295,
  "reorderPoint": 100,
  "criticalPoint": 30,
  "unit": "kg",
  "supplier": "SUPPLIER001"
}
```

#### Deduct Stock (Atomic Operation)
```http
POST /api/materials/MAT001/deduct
Content-Type: application/json

{
  "quantity": 10,
  "reason": "OF_START",
  "referenceId": "OF-2026-001",
  "userId": "USER123"
}
```

**Response (200)**
```json
{
  "transactionId": "TXN-1712761800000-xyz789",
  "materialId": "MAT001",
  "quantityDeducted": 10,
  "previousStock": 245,
  "newStock": 235,
  "timestamp": "2026-04-10T14:30:00Z",
  "status": "COMPLETED"
}
```

**Error Response (400)**
```json
{
  "error": "INSUFFICIENT_STOCK",
  "message": "Not enough stock. Available: 5, Requested: 10",
  "available": 5,
  "requested": 10
}
```

#### Bulk Deduct for Manufacturing Order
```http
POST /api/stock/deduct-for-order
Content-Type: application/json

{
  "orderId": "ORD-001",
  "orderNumber": "2024-001",
  "materials": [
    { "materialId": "MAT001", "quantity": 10 },
    { "materialId": "MAT002", "quantity": 5 }
  ],
  "userId": "USER123"
}
```

**Response (200)**
```json
{
  "orderId": "ORD-001",
  "success": true,
  "deductedCount": 2,
  "transactions": [
    {
      "materialId": "MAT001",
      "quantityDeducted": 10,
      "newStock": 235
    },
    {
      "materialId": "MAT002",
      "quantityDeducted": 5,
      "newStock": 145
    }
  ],
  "timestamp": "2026-04-10T14:30:00Z"
}
```

#### Get Low Stock Items
```http
GET /api/materials/stock/low-stock
```

**Response (200)**
```json
{
  "data": [
    {
      "id": "MAT001",
      "name": "Steel Rod 12mm",
      "available": 25,
      "reorderPoint": 100,
      "criticalPoint": 30,
      "supplierId": "SUPPLIER001",
      "unitPrice": 50,
      "reorderQuantity": 500
    }
  ],
  "count": 3,
  "criticalCount": 1
}
```

#### Get Stock Transaction History
```http
GET /api/stock-transactions?materialId=MAT001&page=1&limit=50&startDate=2026-04-01
```

**Response (200)**
```json
{
  "data": [
    {
      "id": "TXN-...",
      "materialId": "MAT001",
      "quantity": -10,
      "reason": "OF_START",
      "referenceId": "OF-2026-001",
      "timestamp": "2026-04-10T14:30:00Z",
      "userId": "USER123",
      "previousStock": 245,
      "newStock": 235,
      "status": "COMPLETED"
    }
  ],
  "total": 142,
  "page": 1,
  "limit": 50
}
```

#### Generate Purchase Orders (Auto)
```http
POST /api/purchase-orders/generate-for-low-stock
Content-Type: application/json

{
  "userId": "USER123"
}
```

**Response (201)**
```json
{
  "success": true,
  "generatedCount": 2,
  "orders": [
    {
      "poNumber": "PO-2026-0042",
      "supplierId": "SUPPLIER001",
      "items": [
        { "materialId": "MAT001", "quantity": 500, "unitPrice": 50 },
        { "materialId": "MAT002", "quantity": 300, "unitPrice": 75 }
      ],
      "totalAmount": 47500,
      "createdAt": "2026-04-10T14:30:00Z",
      "status": "DRAFT"
    }
  ]
}
```

### 3. Workflow Endpoints (Enhanced)

#### Start Manufacturing Order (with auto-deduction)
```http
POST /api/workflows/:id/start
Content-Type: application/json

{
  "userId": "USER123",
  "autoDeductStock": true
}
```

**Response (200)**
```json
{
  "workflowId": "WF-2026-001",
  "status": "IN_PROGRESS",
  "startedAt": "2026-04-10T14:35:00Z",
  "stockDeductionResult": {
    "success": true,
    "deductedCount": 3,
    "transactions": []
  },
  "message": "Workflow started, 3 materials deducted from stock"
}
```

**Error Response (400)**
```json
{
  "error": "INSUFFICIENT_STOCK",
  "message": "Cannot start workflow - insufficient stock",
  "insufficientMaterials": [
    {
      "materialId": "MAT001",
      "name": "Steel Rod 12mm",
      "available": 5,
      "required": 10
    }
  ]
}
```

#### Get Workflow Status Summary
```http
GET /api/workflows/status-summary
```

**Response (200)**
```json
{
  "total": 185,
  "pending": 8,
  "inProgress": 12,
  "completed": 156,
  "failed": 2,
  "paused": 7,
  "lastUpdated": "2026-04-10T14:35:00Z"
}
```

## Database Schema Changes

### Activities Table
```sql
CREATE TABLE activities (
  id VARCHAR(50) PRIMARY KEY,
  user_id VARCHAR(50) NOT NULL,
  user_name VARCHAR(100),
  action VARCHAR(50) NOT NULL,
  entity VARCHAR(50) NOT NULL,
  entity_id VARCHAR(100),
  entity_name VARCHAR(200),
  details JSON,
  changes JSON,
  status VARCHAR(20) DEFAULT 'SUCCESS',
  error_message TEXT,
  ip_address VARCHAR(45),
  user_agent TEXT,
  duration INT,
  timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_user_timestamp (user_id, timestamp),
  INDEX idx_entity_timestamp (entity, entity_id, timestamp),
  INDEX idx_action (action),
  FULLTEXT INDEX ft_entity_name (entity_name)
);

-- Partitioning by month for performance
ALTER TABLE activities PARTITION BY RANGE (YEAR(timestamp) * 100 + MONTH(timestamp)) (
  PARTITION p202601 VALUES LESS THAN (202602),
  PARTITION p202602 VALUES LESS THAN (202603),
  PARTITION p202603 VALUES LESS THAN (202604),
  PARTITION p202604 VALUES LESS THAN (202605)
);
```

### Stock Transactions Table
```sql
CREATE TABLE stock_transactions (
  id VARCHAR(50) PRIMARY KEY,
  material_id VARCHAR(50) NOT NULL,
  quantity DECIMAL(10, 2) NOT NULL,
  reason VARCHAR(50) NOT NULL,
  reference_id VARCHAR(100),
  user_id VARCHAR(50),
  previous_stock DECIMAL(10, 2),
  new_stock DECIMAL(10, 2),
  status VARCHAR(20) DEFAULT 'COMPLETED',
  timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_material_timestamp (material_id, timestamp),
  INDEX idx_reason (reason),
  INDEX idx_reference_id (reference_id),
  FOREIGN KEY (material_id) REFERENCES materials(id)
);
```

### Material Stock View (Real-time)
```sql
CREATE VIEW material_stock_view AS
SELECT 
  m.id,
  m.name,
  m.unit,
  m.supplier_id,
  m.reorder_point,
  m.critical_point,
  COALESCE(m.quantity, 0) as available,
  COALESCE(mr.reserved_qty, 0) as reserved,
  COALESCE(m.quantity, 0) - COALESCE(mr.reserved_qty, 0) as usable,
  COALESCE(m.quantity, 0) + COALESCE(mr.reserved_qty, 0) as total,
  m.unit_price
FROM materials m
LEFT JOIN material_reservations mr ON m.id = mr.material_id AND mr.status = 'ACTIVE';
```

## Implementation Checklist

### Backend Services
- [ ] Create Activity Logger service (save/query activities)
- [ ] Create Stock Manager service (deduct, reserve, query)
- [ ] Create Workflow service (integrate stock deduction)
- [ ] Add transaction handling (rollback on failure)
- [ ] Add caching layer (Redis) for stock queries
- [ ] Add event publishing (for real-time updates)

### API Endpoints
- [ ] POST /api/activities (create)
- [ ] GET /api/activities (list/search)
- [ ] GET /api/activities/summary (stats)
- [ ] GET /api/materials/:id/stock
- [ ] POST /api/stock/deduct-for-order
- [ ] GET /api/materials/stock/low-stock
- [ ] GET /api/stock-transactions
- [ ] POST /api/purchase-orders/generate-for-low-stock
- [ ] POST /api/workflows/:id/start (with auto-deduction)
- [ ] GET /api/workflows/status-summary

### Security & Validation
- [ ] Add role-based authorization (only MANAGER can start orders)
- [ ] Add input validation (quantities, material IDs)
- [ ] Add audit logging for sensitive operations
- [ ] Encrypt sensitive data in transit
- [ ] Rate limit activity queries (prevent data dumps)

### Performance
- [ ] Add database indexes on frequently queried columns
- [ ] Implement caching for stock queries
- [ ] Add pagination for activity/transaction queries
- [ ] Use database partitioning for large tables
- [ ] Add query optimization and monitoring

### Testing
- [ ] Unit tests for stock deduction logic
- [ ] Integration tests for workflow + stock interaction
- [ ] Error handling tests (insufficient stock, etc)
- [ ] Concurrency tests (simultaneous deductions)
- [ ] Performance tests (large activity/transaction volumes)

## Error Handling

### Common Errors

#### Insufficient Stock
```json
{
  "code": "INSUFFICIENT_STOCK",
  "status": 400,
  "message": "Not enough stock",
  "details": {
    "materialId": "MAT001",
    "available": 5,
    "requested": 10,
    "shortage": 5
  }
}
```

#### Unauthorized
```json
{
  "code": "UNAUTHORIZED",
  "status": 403,
  "message": "User does not have permission to start workflows"
}
```

#### Invalid Material
```json
{
  "code": "INVALID_MATERIAL",
  "status": 404,
  "message": "Material MAT999 not found"
}
```

#### Transaction Failure
```json
{
  "code": "TRANSACTION_FAILED",
  "status": 500,
  "message": "Failed to process stock deduction",
  "details": {
    "reason": "Database connection lost",
    "retryable": true
  }
}
```

## Monitoring & Alerts

### Key Metrics to Track
1. Activity log volume (per hour)
2. Stock transaction success rate
3. Low stock items count
4. Workflow start times (with stock deduction)
5. API response times
6. Error rates by type

### Alerts to Set Up
- [ ] Low stock critical items
- [ ] High error rate on stock operations
- [ ] Slow activity log queries
- [ ] Workflow start failures
- [ ] Stock discrepancies

## Documentation Links
- See Frontend Integration: [PHASE5_INTEGRATION_GUIDE.md](./PHASE5_INTEGRATION_GUIDE.md)
- See Testing Guide: [PHASE5_TESTING.md](./PHASE5_TESTING.md)
- See Deployment: [DEPLOYMENT_VERIFICATION.md](./DEPLOYMENT_VERIFICATION.md)
