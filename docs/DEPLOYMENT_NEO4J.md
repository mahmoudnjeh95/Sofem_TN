# Neo4j Integration - Complete Guide

## Overview

This guide shows how to integrate Neo4j graph database with your SOFEM MES for:
- Supply chain analytics
- Impact analysis ("what if material price changes?")
- Material criticality detection
- Supplier risk assessment
- Cost driver analysis

---

## Setup Steps

### Step 1: Create Neo4j Account

1. Go to https://console.neo4j.org
2. Sign up (free account)
3. Create new database → Free tier
4. Save connection details:
   ```
   URI: neo4j+s://your-hash.databases.neo4j.io:7687
   User: neo4j
   Password: YOUR_PASSWORD
   ```

### Step 2: Add to Environment Variables

```bash
# .env or Render environment:
NEO4J_URI=neo4j+s://your-hash.databases.neo4j.io:7687
NEO4J_USER=neo4j
NEO4J_PASSWORD=your_password
```

### Step 3: Update requirements.txt

```
neo4j==5.13.0
```

### Step 4: Initialize Neo4j in Backend

Update `backend/main.py`:

```python
from database_neo4j import init_neo4j, full_sync_to_graph

@app.on_event("startup")
async def startup():
    init_db()  # MySQL
    init_neo4j()  # Neo4j (optional)
```

### Step 5: Sync Data (First Time)

```python
# One-time admin endpoint:
@app.post("/admin/sync-neo4j")
def sync_neo4j_data(db=Depends(get_db), user=Depends(require_admin)):
    result = full_sync_to_graph(db)
    return {"success": result}
```

Call it once:
```bash
curl -X POST https://sofem-backend.onrender.com/admin/sync-neo4j \
  -H "Authorization: Bearer YOUR_ADMIN_TOKEN"
```

---

## Graph Schema

```
Entities:
  Product ──REQUIRES──> Material
     ↓
    OF ──PRODUCES──> Product
     ↓
    OF ──CONSUMES──> Material

Supplier ──SUPPLIES──> Material
```

### Node Types

```cypher
:Product {id, code, nom}
:Material {id, code, nom, unite, stock}
:OF {id, numero, client, quantity, revenue}
:Supplier {id, nom, email, code}
```

### Relationship Types

```
REQUIRES: Product --qty--> Material (BOM)
PRODUCES: OF ---------> Product
CONSUMES: OF -qty---> Material (actual)
SUPPLIES: Supplier ----> Material
```

---

## Pre-Built Queries

### Query 1: Products Using a Material

```python
from database_neo4j import get_products_using_material

products = get_products_using_material(material_id=5)
# Returns: [{"id": 1, "nom": "Bracket A", "qty": 2.5}, ...]
```

### Query 2: MaterialSupply Chain

```python
from database_neo4j import get_product_supply_chain

chain = get_product_supply_chain(product_id=1)
# Returns: {"product": "Bracket A", "materials": [...]}
```

### Query 3: Impact Analysis (What-If)

```python
from database_neo4j import get_of_impact_if_material_changes

# If steel price increases 20%, impact on OFs:
impact = get_of_impact_if_material_changes(material_id=3, price_change_pct=20)
# Returns: [{"of_numero": "OF-100", "revenue": 5000, "impact": 120}, ...]
```

### Query 4: Cost Drivers

```python
from database_neo4j import analyze_cost_drivers

costs = analyze_cost_drivers()
# Returns: [{"material": "Steel", "total_cost": 50000}, ...]
```

### Query 5: Supplier Risk Detection

```python
from database_neo4j import detect_supplier_risks

risks = detect_supplier_risks()
# Returns: [{"material": "Steel", "sole_supplier": "ACME Corp"}]
# ^^^ RED FLAG: Only one supplier for critical material!
```

---

## Using Neo4j Browser

Access Neo4j visual query interface:

1. In Render → Environment → NEO4J_URI
2. Extract domain: `your-hash.databases.neo4j.io`
3. Go to https://browser.neo4j.io
4. Connect with your credentials
5. Run queries:

```cypher
# Find all materials in a product:
MATCH (p:Product {id: 1})-[r:REQUIRES]->(m:Material)
RETURN m.nom, r.quantity

# Find materials used in highest-revenue OFs:
MATCH (o:OF)-[r:CONSUMES]->(m:Material)
RETURN m.nom, SUM(o.revenue) as total_revenue
ORDER BY total_revenue DESC
LIMIT 20

# Supply chain: Show all suppliers for a material:
MATCH (s:Supplier)-[:SUPPLIES]->(m:Material {id: 3})
RETURN s.nom, s.email

# Find single-sourced critical materials (risk!):
MATCH (m:Material)<-[:REQUIRES]-(products)
WITH m, COUNT(products) as num_products
MATCH (m)<-[:SUPPLIES]-(suppliers)
WITH m, num_products, COUNT(suppliers) as num_suppliers
WHERE num_products > 3 AND num_suppliers = 1
RETURN m.nom, num_products, num_suppliers
```

---

## Integration with API

Add Neo4j endpoints to backend:

```python
# backend/routes/analytics/supply_chain.py

from fastapi import APIRouter
from database_neo4j import *

router = APIRouter(prefix="/api/analytics", tags=["supply-chain"])

@router.get("/material/{id}/products")
def products_using_material(id: int):
    """What products use this material?"""
    return get_products_using_material(id)

@router.get("/product/{id}/supply-chain")
def product_supply_chain(id: int):
    """Complete supply chain for a product"""
    return get_product_supply_chain(id)

@router.get("/what-if/material/{id}/price-change")
def impact_if_price_changes(id: int, change_pct: float):
    """What OFs are affected if material price changes X%?"""
    return get_of_impact_if_material_changes(id, change_pct)

@router.get("/dashboard/cost-drivers")
def cost_drivers():
    """What are the biggest cost drivers?"""
    return analyze_cost_drivers()

@router.get("/alerts/supply-chain-risks")
def supply_risks():
    """Detect supply chain risks"""
    return {
        "critical_materials": check_material_criticality(),
        "single_sourced": detect_supplier_risks()
    }
```

---

## Dashboard Examples

### Supply Chain Risk Dashboard

```
┌─────────────────────────────────────────┐
│ SUPPLY CHAIN RISK ASSESSMENT            │
├─────────────────────────────────────────┤
│ CRITICAL ALERTS:                        │
│                                         │
│ 🔴 Steel (S235 3mm)                    │
│    Used in: 8 products                  │
│    Suppliers: 1 only! ← RISK            │
│    Stock: 3.2m²                         │
│    Action: Find backup supplier         │
│                                         │
│ 🟡 Welding Wire                        │
│    Used in: 5 products                  │
│    Suppliers: 2                         │
│    Stock: 42 kg (low!)                  │
│    Action: Reorder soon                 │
└─────────────────────────────────────────┘
```

### Cost Driver Analysis

```
┌─────────────────────────────────────────┐
│ COST DRIVERS (Top 20)                   │
├─────────────────────────────────────────┤
│ 1. Steel (50%)         ▓░░░░░░░░░░░░░░░ │
│    Used: 156 times, Total: $50,000      │
│                                         │
│ 2. Labor (30%)         ▓▓▓▓░░░░░░░░░░░░ │
│    1248 hours, Total: $30,000           │
│                                         │
│ 3. Aluminum (15%)      ▓▓░░░░░░░░░░░░░░ │
│    Used: 89 times, Total: $15,000       │
│                                         │
│ 4. Welding (5%)        ░░░░░░░░░░░░░░░░ │
│    Wire consumed: $5,000                │
└─────────────────────────────────────────┘
```

### "What-If" Impact Analysis

```
Scenario: Steel price increases 20%

┌─────────────────────────────────────────┐
│ IMPACT ON ONGOING OFs                   │
├─────────────────────────────────────────┤
│ OF-2025-042 (High margin) Impact: $500  │
│   → Margin reduces from 40% to 35%      │
│   → Revenue: $5,000                     │
│                                         │
│ OF-2025-043 Budget: $3,000              │
│   → Now $300 over budget!               │
│   → Margin: -5% (LOSS!)                 │
│                                         │
│ OF-2025-041 Buffer: $1,200              │
│   → Still profitable                    │
│   → Margin: 25%                         │
│                                         │
│ Total Impact: $1,200 revenue loss       │
│ Recommendation: Renegotiate price       │
└─────────────────────────────────────────┘
```

---

## Maintenance

### Sync Data Periodically

```python
# Cron job: Daily sync (Render doesn't have cron, but you can)
# Option 1: Trigger via API endpoint
# Option 2: Use scheduler library

from apscheduler.schedulers.background import BackgroundScheduler

scheduler = BackgroundScheduler()

@scheduler.scheduled_job('interval', hours=24)
def daily_neo4j_sync():
    from database_neo4j import full_sync_to_graph
    full_sync_to_graph(db)
    logger.info("✓ Daily Neo4j sync completed")

scheduler.start()
```

### Monitor Neo4j in Aura Dashboard

1. Go to https://console.neo4j.org
2. Click your instance → **Monitoring**
3. View:
   - Query performance
   - Memory usage
   - Connections

---

## Troubleshooting

### "Neo4j Connection Failed"
```
Solution:
1. Verify NEO4J_URI, NEO4J_USER, NEO4J_PASSWORD in env vars
2. Check Neo4j instance is running: https://console.neo4j.org
3. Ensure firewall allows connection to 7687
4. Test connection: `neo4j test`
```

### "Graph Empty After Sync"
```
Solution:
1. Check if MySQL query returned data
2. Verify constraints were created
3. Run full_sync_to_graph() again
4. Check Neo4j logs in Aura dashboard
```

### "Queries Returning Empty"
```
Solution:
1. Verify sync_of_completed_to_graph() was called
2. Check if OF_COMPLETED has data: 
   SELECT COUNT(*) FROM of_completed;
3. Re-sync: DELETE ALL data in Neo4j, re-run full_sync
```

---

## Cost

- **Neo4j Aura Free**: $0/month (small datasets)
- **Neo4j Aura Professional**: $99/month (production)
- **Self-hosted Docker**: $0 (but manage yourself)

Free tier limits:
- 200GB storage
- 50K rows
- No support

---

## Next Steps

1. ✅ Create Neo4j Aura account
2. ✅ Add NEO4J_* env vars to Render
3. ✅ Deploy backend/database_neo4j.py
4. ✅ Run `/admin/sync-neo4j` once
5. ✅ Add supply chain analytics endpoints
6. ✅ Build Neo4j dashboards for stakeholders

---

## Advanced: Custom Cypher Queries

Write custom Neo4j queries directly:

```python
# backend/queries_neo4j.py

def supplier_reliability_score(supplier_id: int) -> float:
    """
    Score supplier: 0-100
    Based on: on-time delivery %, quality %, price competitiveness
    """
    with neo4j_driver.session() as session:
        result = session.run("""
            MATCH (s:Supplier {id: $id})
            RETURN (s.on_time_pct * 0.4 + s.quality_score * 0.4 + s.price_competitiveness * 0.2) as score
        """, id=supplier_id)
        
        records = list(result)
        return records[0]['score'] if records else 0

# Usage:
score = supplier_reliability_score(5)
# Returns: 82.5 (decent supplier)
```

This enables **AI-powered procurement**: "Recommend best supplier for Material X based on reliability score"
