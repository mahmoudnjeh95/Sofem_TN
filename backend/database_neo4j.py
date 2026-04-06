# Neo4j Integration Guide - SOFEM MES

## What is Neo4j?
"""
Neo4j is a **graph database** — instead of tables, it stores data as interconnected nodes and relationships.

**Perfect for SOFEM because:**
- ✓ Model OF → Materials → Suppliers → Prices (relationships)
- ✓ Find all products using a specific material (complex JOIN → simple query)
- ✓ Supply chain analytics & traceability
- ✓ Recommendation engine (similar products, suppliers)
- ✓ Impact analysis (if material price changes, what OFs affected?)

---

## Architecture

```
Primary Database (MySQL):
└─ Operational data (OFs, materials, invoices)
   ↓ Sync data → 
Neo4j Graph Database:
├─ Relationships (who uses what)
├─ Supply chain (material → suppliers)
├─ Product hierarchy
└─ Used for: Analytics, recommendations, reporting
```

---

## STEP 1: Create Neo4j Instance

### Option A: Neo4j Aura (Managed Cloud)

Easiest for production:

1. Go to https://console.neo4j.org
2. Click **Create New Instance**
3. Choose **Free** tier or **Pro**
4. Confirm email
5. Instance created → Get credentials:
   ```
   URI: neo4j+s://your-hash.databases.neo4j.io:7687
   User: neo4j
   Password: [auto-generated, save it!]
   ```

### Option B: Docker (Local Development)

```bash
docker run -d \
  --name neo4j \
  -p 7474:7474 -p 7687:7687 \
  -e NEO4J_AUTH=neo4j/password \
  neo4j:latest
```

---

## STEP 2: Install Python Neo4j Driver

```bash
pip install neo4j==5.13.0
```

---

## STEP 3: Create Neo4j Module

Create `backend/database_neo4j.py`:
<function_calls>
<invoke name="create_file">
<parameter name="content">
Neo4j Graph Database Integration for SOFEM MES
Used for supply chain analytics, relationships, and impact analysis
"""

import os
import logging
from neo4j import GraphDatabase
from typing import Optional, List, Dict

logger = logging.getLogger("sofem-neo4j")

# Initialize driver
neo4j_driver = None


def init_neo4j():
    """Initialize Neo4j connection"""
    global neo4j_driver
    
    uri = os.environ.get("NEO4J_URI")
    user = os.environ.get("NEO4J_USER", "neo4j")
    password = os.environ.get("NEO4J_PASSWORD")
    
    if not uri or not password:
        logger.warning("⚠️  Neo4j not configured, skipping")
        return False
    
    try:
        neo4j_driver = GraphDatabase.driver(
            uri,
            auth=(user, password),
            encrypted=True,
            trust="TRUST_SYSTEM_CA_SIGNED_CERTIFICATES"
        )
        neo4j_driver.verify_connectivity()
        logger.info("✅ Neo4j connected")
        return True
    except Exception as e:
        logger.error(f"❌ Neo4j connection failed: {e}")
        return False


# ── SCHEMA SETUP ──────────────────────────────────────────────────

def create_graph_constraints():
    """Create indexes and constraints for performance"""
    if not neo4j_driver:
        return
    
    constraints = [
        "CREATE CONSTRAINT uk_produit_id IF NOT EXISTS FOR (p:Product) REQUIRE p.id IS UNIQUE",
        "CREATE CONSTRAINT uk_materiau_id IF NOT EXISTS FOR (m:Material) REQUIRE m.id IS UNIQUE",
        "CREATE CONSTRAINT uk_fournisseur_id IF NOT EXISTS FOR (f:Supplier) REQUIRE f.id IS UNIQUE",
        "CREATE CONSTRAINT uk_of_id IF NOT EXISTS FOR (o:OF) REQUIRE o.id IS UNIQUE",
        
        # Indexes
        "CREATE INDEX idx_product_nom IF NOT EXISTS FOR (p:Product) ON (p.nom)",
        "CREATE INDEX idx_material_nom IF NOT EXISTS FOR (m:Material) ON (m.nom)",
        "CREATE INDEX idx_supplier_nom IF NOT EXISTS FOR (f:Supplier) ON (f.nom)",
        "CREATE INDEX idx_of_numero IF NOT EXISTS FOR (o:OF) ON (o.numero)",
    ]
    
    with neo4j_driver.session() as session:
        for constraint in constraints:
            try:
                session.run(constraint)
                logger.info(f"✓ {constraint.split()[0:4]}")
            except Exception as e:
                logger.debug(f"Constraint existed: {e}")


# ── POPULATE GRAPH (Sync from MySQL) ─────────────────────────────

def sync_products_to_graph(db):
    """Sync products from MySQL to Neo4j"""
    from database import q
    
    if not neo4j_driver:
        return 0
    
    products = q(db, "SELECT id, code, nom FROM produits")
    
    with neo4j_driver.session() as session:
        for product in products:
            session.run("""
                MERGE (p:Product {id: $id})
                SET p.code = $code, p.nom = $nom
            """, id=product['id'], code=product['code'], nom=product['nom'])
    
    logger.info(f"✓ Synced {len(products)} products to Neo4j")
    return len(products)


def sync_materials_to_graph(db):
    """Sync materials from MySQL to Neo4j"""
    from database import q
    
    if not neo4j_driver:
        return 0
    
    materials = q(db, """
        SELECT id, code, nom, unite, stock_actuel 
        FROM materiaux
    """)
    
    with neo4j_driver.session() as session:
        for material in materials:
            session.run("""
                MERGE (m:Material {id: $id})
                SET m.code = $code, m.nom = $nom, m.unite = $unite, m.stock = $stock
            """, 
            id=material['id'],
            code=material['code'],
            nom=material['nom'],
            unite=material['unite'],
            stock=float(material['stock_actuel'])
            )
    
    logger.info(f"✓ Synced {len(materials)} materials to Neo4j")
    return len(materials)


def sync_bom_relationships(db):
    """Sync BOM (Product → Materials) relationships"""
    from database import q
    
    if not neo4j_driver:
        return 0
    
    bom = q(db, """
        SELECT p.id produit_id, m.id materiau_id, b.quantite_par_unite
        FROM bom b
        JOIN produits p ON b.produit_id = p.id
        JOIN materiaux m ON b.materiau_id = m.id
    """)
    
    with neo4j_driver.session() as session:
        for line in bom:
            session.run("""
                MATCH (p:Product {id: $produit_id})
                MATCH (m:Material {id: $materiau_id})
                MERGE (p)-[r:REQUIRES]->(m)
                SET r.quantity = $qty
            """,
            produit_id=line['produit_id'],
            materiau_id=line['materiau_id'],
            qty=float(line['quantite_par_unite'])
            )
    
    logger.info(f"✓ Synced {len(bom)} BOM relationships to Neo4j")
    return len(bom)


def sync_of_completed_to_graph(db):
    """Sync completed OFs to Neo4j for traceability"""
    from database import q
    
    if not neo4j_driver:
        return 0
    
    ofs = q(db, """
        SELECT ofc.id, ofc.of_id, ofc.of_numero, ofc.client_nom, ofc.produit_id,
               ofc.quantite_realisee, ofc.montant_vente_ttc
        FROM of_completed ofc
    """)
    
    with neo4j_driver.session() as session:
        for of_rec in ofs:
            # Create OF node
            session.run("""
                MERGE (o:OF {id: $of_id})
                SET o.numero = $numero, o.client = $client,
                    o.quantity = $qty, o.revenue = $revenue
            """,
            of_id=of_rec['of_id'],
            numero=of_rec['of_numero'],
            client=of_rec['client_nom'],
            qty=float(of_rec['quantite_realisee']),
            revenue=float(of_rec['montant_vente_ttc'])
            )
            
            # Link to product
            session.run("""
                MATCH (o:OF {id: $of_id})
                MATCH (p:Product {id: $produit_id})
                MERGE (o)-[:PRODUCES]->(p)
            """,
            of_id=of_rec['of_id'],
            produit_id=of_rec['produit_id']
            )
    
    logger.info(f"✓ Synced {len(ofs)} OFs to Neo4j")
    return len(ofs)


def sync_of_materials_consumed(db):
    """Sync actual materials consumed in OFs"""
    from database import q
    
    if not neo4j_driver:
        return 0
    
    materials = q(db, """
        SELECT ocm.of_id, ocm.materiau_id, ocm.quantite_consommée
        FROM of_completed_materials ocm
    """)
    
    with neo4j_driver.session() as session:
        for line in materials:
            session.run("""
                MATCH (o:OF {id: $of_id})
                MATCH (m:Material {id: $materiau_id})
                MERGE (o)-[r:CONSUMES]->(m)
                SET r.quantity = $qty
            """,
            of_id=line['of_id'],
            materiau_id=line['materiau_id'],
            qty=float(line['quantite_consommée'])
            )
    
    logger.info(f"✓ Synced {len(materials)} material consumption relationships")
    return len(materials)


# ── QUERIES FOR ANALYTICS ─────────────────────────────────────────

def get_products_using_material(material_id: int) -> List[Dict]:
    """Find all products that use a specific material"""
    if not neo4j_driver:
        return []
    
    with neo4j_driver.session() as session:
        result = session.run("""
            MATCH (p:Product)-[r:REQUIRES]->(m:Material {id: $id})
            RETURN p.id, p.code, p.nom, r.quantity
            ORDER BY p.nom
        """, id=material_id)
        
        return [dict(record) for record in result]


def get_material_suppliers(material_id: int) -> List[Dict]:
    """Find all suppliers for a material and their costs over time"""
    if not neo4j_driver:
        return []
    
    with neo4j_driver.session() as session:
        result = session.run("""
            MATCH (m:Material {id: $id})<-[:SUPPLIES]-(s:Supplier)
            RETURN s.nom, s.email, s.code
            ORDER BY s.nom
        """, id=material_id)
        
        return [dict(record) for record in result]


def get_product_supply_chain(product_id: int) -> Dict:
    """Get complete supply chain for a product"""
    if not neo4j_driver:
        return {}
    
    with neo4j_driver.session() as session:
        result = session.run("""
            MATCH (p:Product {id: $id})-[req:REQUIRES]->(m:Material)
            OPTIONAL MATCH (m)<-[sup:SUPPLIES]-(f:Supplier)
            RETURN 
                p.nom as product,
                collect({
                    material: m.nom,
                    qty: req.quantity,
                    suppliers: collect(f.nom)
                }) as materials
        """, id=product_id)
        
        records = list(result)
        return records[0] if records else {}


def get_of_impact_if_material_changes(material_id: int, price_change_pct: float) -> List[Dict]:
    """
    Impact analysis: If material price changes X%, what OFs are affected?
    (Used for "what-if" analysis)
    """
    if not neo4j_driver:
        return []
    
    with neo4j_driver.session() as session:
        result = session.run("""
            MATCH (o:OF)-[:CONSUMES]->(m:Material {id: $id})
            RETURN o.numero as of_numero, o.revenue, m.nom as material,
                   o.revenue * ($price_change / 100) as impact_on_revenue
            ORDER BY impact_on_revenue DESC
        """, id=material_id, price_change=price_change_pct)
        
        return [dict(record) for record in result]


def find_material_substitutes(material_id: int) -> List[Dict]:
    """Find alternative materials used in similar products"""
    if not neo4j_driver:
        return []
    
    with neo4j_driver.session() as session:
        result = session.run("""
            MATCH (p1:Product)-[:REQUIRES]->(m1:Material {id: $id})
            MATCH (p2:Product)-[:REQUIRES]->(m2:Material)
            WHERE p1 <> p2 AND m1 <> m2
            RETURN DISTINCT m2.nom, m2.code, count(p2) as products_using
            ORDER BY products_using DESC
            LIMIT 10
        """, id=material_id)
        
        return [dict(record) for record in result]


def get_supplier_performance(supplier_id: int) -> Dict:
    """Analytics: Supplier performance (delivery time, quality, price trends)"""
    if not neo4j_driver:
        return {}
    
    with neo4j_driver.session() as session:
        result = session.run("""
            MATCH (s:Supplier {id: $id})-[r:SUPPLIES]->(m:Material)
            MATCH (o:OF)-[:CONSUMES]->(m)
            RETURN s.nom as supplier,
                   count(DISTINCT m) as materials_supplied,
                   count(DISTINCT o) as ofs_using_materials,
                   avg(r.lead_time_days) as avg_lead_time
        """, id=supplier_id)
        
        records = list(result)
        return records[0] if records else {}


def analyze_cost_drivers():
    """Dashboard: What are the biggest cost drivers across all OFs?"""
    if not neo4j_driver:
        return []
    
    with neo4j_driver.session() as session:
        result = session.run("""
            MATCH (m:Material)<-[r:CONSUMES]-(o:OF)
            RETURN m.nom as material,
                   count(o) as times_used,
                   sum(r.quantity) as total_quantity,
                   m.unit_cost * sum(r.quantity) as total_cost
            ORDER BY total_cost DESC
            LIMIT 20
        """)
        
        return [dict(record) for record in result]


# ── ALERTS & NOTIFICATIONS ────────────────────────────────────────

def check_material_criticality():
    """Alert: Materials used in many OFs (critical for supply chain)"""
    if not neo4j_driver:
        return []
    
    with neo4j_driver.session() as session:
        result = session.run("""
            MATCH (m:Material)<-[r:REQUIRES]-(p:Product)
            WITH m, count(p) as num_products
            WHERE num_products > 3
            RETURN m.nom as material, num_products, m.stock
            ORDER BY num_products DESC
        """)
        
        return [dict(record) for record in result]


def detect_supplier_risks():
    """Alert: Single-sourced materials (supply chain risk)"""
    if not neo4j_driver:
        return []
    
    with neo4j_driver.session() as session:
        result = session.run("""
            MATCH (m:Material)<-[:SUPPLIES]-(s:Supplier)
            WITH m, count(s) as num_suppliers
            WHERE num_suppliers = 1
            RETURN m.nom as material, s.nom as sole_supplier
        """)
        
        return [dict(record) for record in result]


# ── HELPER: Sync All Data ────────────────────────────────────────

def full_sync_to_graph(db):
    """One-time: Sync all data from MySQL to Neo4j"""
    if not neo4j_driver:
        logger.error("Neo4j not connected, cannot sync")
        return False
    
    try:
        logger.info("Starting full sync to Neo4j...")
        create_graph_constraints()
        
        sync_products_to_graph(db)
        sync_materials_to_graph(db)
        sync_bom_relationships(db)
        sync_of_completed_to_graph(db)
        sync_of_materials_consumed(db)
        
        logger.info("✅ Full sync completed")
        return True
    except Exception as e:
        logger.error(f"❌ Sync failed: {e}")
        return False
