# Neon PostgreSQL Deployment - SOFEM MES

## When to Use Neon vs MySQL

| Aspect | MySQL | Neon (PostgreSQL) |
|--------|-------|-------------------|
| **Performance** | Good | ⭐⭐⭐ Excellent |
| **Scaling** | Manual | Auto-scaling ✓ |
| **JSON Support** | Basic | Native JSONB ✓ |
| **Full-text Search** | Limited | Powerful ✓ |
| **Window Functions** | No | Yes ✓ |
| **Setup** | Easier | Slightly harder |
| **Cost (free tier)** | $0 | $0 ✓ |
| **Cost (production)** | ~$50+ | ~$15+ ✓ |

**Choose Neon if you want:** Better analytics, complex queries, auto-scaling  
**Choose MySQL if you want:** Simpler setup, familiar SQL

---

## STEP 1: Create Neon Account

1. Go to https://console.neon.tech
2. Sign up with GitHub (recommended)
3. Create project → Select Postgres version (latest)
4. Copy connection string:
   ```
   postgresql://user:password@ep-abc123.neon.tech/sofem_mes
   ```

---

## STEP 2: Update Environment Variables

```bash
# .env or Render dashboard:
DATABASE_URL=postgresql://user:password@ep-abc123.neon.tech/sofem_mes

# OR individual vars:
PG_HOST=ep-abc123.neon.tech
PG_PORT=5432
PG_USER=sofem_user
PG_PASSWORD=your_password
PG_DATABASE=sofem_mes
```

---

## STEP 3: Update Backend

### Update `requirements.txt`

```
# Replace:
# mysql-connector-python==8.2.0

# With:
psycopg2-binary==2.9.9  # PostgreSQL driver
```

### Update `backend/main.py`

```python
# Option A: Use Neon instead of MySQL
from database_postgres import init_postgres

@app.on_event("startup")
async def startup():
    init_postgres()  # PostgreSQL
    # init_db()  # Comment out MySQL

# Option B: Use both (MySQL for existing data, Postgres for new)
from database import init_db  # MySQL
from database_postgres import init_postgres  # Postgres

@app.on_event("startup")
async def startup():
    init_db()  # MySQL
    init_postgres()  # Postgres (optional)
```

### Update `backend/database.py` (if using MySQL)

Keep existing, or switch to `database_postgres.py`

---

## STEP 4: Migrate Schema to Neon

### Create PostgreSQL Schema

Convert MySQL schema to PostgreSQL (mostly compatible):

```sql
-- Run in Neon console at https://console.neon.tech → SQL Editor

-- ── TABLES ──────────────────────────────────────────

CREATE TABLE IF NOT EXISTS operateurs (
    id SERIAL PRIMARY KEY,
    nom VARCHAR(100) NOT NULL,
    prenom VARCHAR(100) NOT NULL,
    specialite VARCHAR(50) NOT NULL,
    actif BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS produits (
    id SERIAL PRIMARY KEY,
    code VARCHAR(50) UNIQUE NOT NULL,
    nom VARCHAR(200) NOT NULL,
    description TEXT,
    prix_vente_ht DECIMAL(10,3) DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS materiaux (
    id SERIAL PRIMARY KEY,
    code VARCHAR(50) UNIQUE NOT NULL,
    nom VARCHAR(200) NOT NULL,
    unite VARCHAR(20) NOT NULL,
    stock_actuel DECIMAL(10,2) DEFAULT 0,
    stock_minimum DECIMAL(10,2) DEFAULT 0,
    prix_achat_moyen DECIMAL(10,3) DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS clients (
    id SERIAL PRIMARY KEY,
    nom VARCHAR(200) NOT NULL,
    matricule_fiscal VARCHAR(50),
    adresse VARCHAR(500),
    ville VARCHAR(100),
    telephone VARCHAR(20),
    email VARCHAR(100),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS ordres_fabrication (
    id SERIAL PRIMARY KEY,
    numero VARCHAR(20) UNIQUE NOT NULL,
    produit_id INT NOT NULL,
    client_id INT,
    quantite INT NOT NULL,
    quantite_realisee DECIMAL(10,2) DEFAULT 0,
    quantite_rebutee DECIMAL(10,2) DEFAULT 0,
    priorite VARCHAR(20) DEFAULT 'NORMAL',
    statut VARCHAR(20) DEFAULT 'DRAFT',
    operateur_id INT,
    atelier VARCHAR(50) DEFAULT 'Workshop A',
    date_echeance DATE NOT NULL,
    notes TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (produit_id) REFERENCES produits(id),
    FOREIGN KEY (client_id) REFERENCES clients(id),
    FOREIGN KEY (operateur_id) REFERENCES operateurs(id)
);

CREATE TABLE IF NOT EXISTS of_completed (
    id SERIAL PRIMARY KEY,
    of_id INT NOT NULL UNIQUE,
    of_numero VARCHAR(50) NOT NULL,
    client_id INT NOT NULL,
    client_nom VARCHAR(200) NOT NULL,
    produit_id INT NOT NULL,
    produit_nom VARCHAR(200) NOT NULL,
    produit_code VARCHAR(50),
    quantite_commandee DECIMAL(10,2) NOT NULL,
    quantite_realisee DECIMAL(10,2) NOT NULL,
    quantite_rebutee DECIMAL(10,2) DEFAULT 0,
    prix_unitaire_vente_ht DECIMAL(10,3) NOT NULL,
    montant_vente_ht DECIMAL(12,2) NOT NULL,
    tva_pourcentage DECIMAL(5,2) DEFAULT 19,
    tva_montant DECIMAL(12,2) NOT NULL,
    montant_vente_ttc DECIMAL(12,2) NOT NULL,
    cost_materiau_total_ht DECIMAL(12,2) DEFAULT 0,
    cost_materiau_tva DECIMAL(12,2) DEFAULT 0,
    cost_materiau_ttc DECIMAL(12,2) DEFAULT 0,
    cost_main_oeuvre_total DECIMAL(12,2) DEFAULT 0,
    cost_operations DECIMAL(12,2) DEFAULT 0,
    cost_production_total DECIMAL(12,2) DEFAULT 0,
    marge_brute_montant DECIMAL(12,2),
    marge_brute_pourcentage DECIMAL(5,2),
    completed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    created_by INT,
    snapshot_data_json JSONB,
    FOREIGN KEY (of_id) REFERENCES ordres_fabrication(id) ON DELETE CASCADE,
    FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE RESTRICT,
    FOREIGN KEY (produit_id) REFERENCES produits(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS of_completed_materials (
    id SERIAL PRIMARY KEY,
    of_completed_id INT NOT NULL,
    of_id INT NOT NULL,
    materiau_id INT NOT NULL,
    materiau_nom VARCHAR(200) NOT NULL,
    materiau_code VARCHAR(50),
    unite VARCHAR(20) NOT NULL,
    quantite_requise_bom DECIMAL(10,2),
    quantite_consommée DECIMAL(10,2) NOT NULL,
    quantite_en_attente DECIMAL(10,2) DEFAULT 0,
    prix_unitaire_achat_ht DECIMAL(10,3) NOT NULL,
    montant_achat_ht DECIMAL(12,2) NOT NULL,
    tva_pourcentage DECIMAL(5,2) DEFAULT 19,
    tva_montant DECIMAL(12,2) NOT NULL,
    montant_achat_ttc DECIMAL(12,2) NOT NULL,
    quantite_dechets DECIMAL(10,2) DEFAULT 0,
    taux_rendement DECIMAL(5,2) DEFAULT 100,
    date_consommation DATE,
    created_by INT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (of_completed_id) REFERENCES of_completed(id) ON DELETE CASCADE,
    FOREIGN KEY (of_id) REFERENCES ordres_fabrication(id) ON DELETE CASCADE,
    FOREIGN KEY (materiau_id) REFERENCES materiaux(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS of_completed_operations (
    id SERIAL PRIMARY KEY,
    of_completed_id INT NOT NULL,
    of_id INT NOT NULL,
    operation_id INT,
    operation_nom VARCHAR(100) NOT NULL,
    machine_id INT,
    machine_nom VARCHAR(100),
    operateur_id INT,
    operateur_nom VARCHAR(100),
    duree_estimee_heures DECIMAL(8,2),
    duree_reelle_heures DECIMAL(8,2) NOT NULL,
    date_debut TIMESTAMP,
    date_fin TIMESTAMP,
    taux_horaire_operation DECIMAL(10,2) NOT NULL,
    cout_operation_total DECIMAL(10,2) NOT NULL,
    nombre_pieces_ok DECIMAL(10,2) DEFAULT 0,
    nombre_pieces_nok DECIMAL(10,2) DEFAULT 0,
    remarques_qualite TEXT,
    created_by INT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (of_completed_id) REFERENCES of_completed(id) ON DELETE CASCADE,
    FOREIGN KEY (of_id) REFERENCES ordres_fabrication(id) ON DELETE CASCADE
);

-- ── INDEXES (PostgreSQL optimized) ──────────

CREATE INDEX idx_ofc_completed_date ON of_completed(completed_at);
CREATE INDEX idx_ofc_client ON of_completed(client_id);
CREATE INDEX idx_ofc_produit ON of_completed(produit_id);
CREATE INDEX idx_ocm_materiau ON of_completed_materials(materiau_id);
CREATE INDEX idx_of_numero ON ordres_fabrication(numero);

-- ── JSON indexing (PostgreSQL feature!) ──────

CREATE INDEX idx_snapshot_data ON of_completed USING GIN (snapshot_data_json);

-- ── FULL-TEXT SEARCH (PostgreSQL feature!) ──

CREATE INDEX idx_produit_tsvector ON produits USING GIN(to_tsvector('french', nom || ' ' || code));
CREATE INDEX idx_of_tsvector ON ordres_fabrication USING GIN(to_tsvector('french', numero));
```

---

## STEP 5: Deploy to Render

Update `render.yaml`:

```yaml
services:
  - type: web
    name: sofem-backend
    env: python
    plan: free
    
    repo: https://github.com/mahmoudnjeh95/Sofem_TN
    branch: main
    
    buildCommand: |
      pip install -r backend/requirements.txt
    
    startCommand: |
      cd backend && \
      uvicorn main:app --host 0.0.0.0 --port $PORT
    
    envVars:
      - key: DATABASE_URL
        fromService:
          name: sofem-postgres
          property: databaseUrl
```

---

## STEP 6: Query Examples (PostgreSQL Specific)

### JSON Query Example

```python
# Get snapshot JSON from of_completed
def get_snapshot_json(db, of_id):
    query = """
        SELECT snapshot_data_json->>'version' as version,
               snapshot_data_json->'costs' as costs
        FROM of_completed
        WHERE of_id = %s
    """
    return query_one(db, query, (of_id,))
```

### Full-Text Search Example

```python
# Search products by name or code (PostgreSQL tsvector)
def search_products(db, term):
    query = """
        SELECT id, code, nom
        FROM produits
        WHERE to_tsvector('french', nom || ' ' || code) @@ 
              plainto_tsquery('french', %s)
        LIMIT 20
    """
    return query_all(db, query, (term,))
```

### Window Function Example

```python
# Rank OFs by margin with percentile (PostgreSQL window functions)
def rank_ofs_by_margin(db):
    query = """
        SELECT 
            of_numero,
            marge_brute_pourcentage,
            PERCENT_RANK() OVER (ORDER BY marge_brute_pourcentage) * 100 as percentile,
            DENSE_RANK() OVER (ORDER BY marge_brute_pourcentage DESC) as rank
        FROM of_completed
        ORDER BY rank
        LIMIT 20
    """
    return query_all(db, query)
```

### Analytics Query Example

```python
# Monthly profitability trend (PostgreSQL DATE_TRUNC)
def profitability_by_month(db):
    query = """
        SELECT 
            DATE_TRUNC('month', completed_at)::DATE as month,
            COUNT(*) as nb_ofs,
            ROUND(AVG(marge_brute_pourcentage)::NUMERIC, 2) as avg_margin,
            SUM(montant_vente_ttc) as total_revenue,
            SUM(cost_production_total) as total_cost
        FROM of_completed
        GROUP BY DATE_TRUNC('month', completed_at)
        ORDER BY month DESC
    """
    return query_all(db, query)
```

---

## STEP 7: Migration: MySQL → Neon

```bash
# Export from MySQL:
mysqldump -h localhost -u root sofem_mes --no-create-info > data.sql

# Import to Neon:
psql "postgresql://user:pass@ep-xxx.neon.tech/sofem_mes" < data.sql

# Verify:
SELECT COUNT(*) FROM ordres_fabrication;
SELECT COUNT(*) FROM of_completed;
```

---

## Performance Tips

### 1. Use Connection Pooling

```python
# database_postgres.py already uses SimpleConnectionPool
# Keep pool_size between 5-20 depending on load
```

### 2. Add Indexes for Common Queries

```sql
-- Queries on completed_at
CREATE INDEX idx_ofc_completed_date ON of_completed(completed_at DESC);

-- Queries on client
CREATE INDEX idx_ofc_client_completed ON of_completed(client_id, completed_at);

-- Queries on margin
CREATE INDEX idx_marge ON of_completed(marge_brute_pourcentage DESC);
```

### 3. Archive Old Data

```sql
-- Archive completed OFs older than 2 years
CREATE TABLE of_completed_archive AS
SELECT * FROM of_completed
WHERE completed_at < NOW() - INTERVAL '2 years';

DELETE FROM of_completed
WHERE completed_at < NOW() - INTERVAL '2 years';
```

---

## Cost Comparison

| Service | Free | Pro | Notes |
|---------|------|-----|-------|
| **Neon (PG)** | $0 | ~$15/mo | Auto-scaling ✓ |
| **MySQL (Render)** | $0 | ~$50/mo | Manual scaling |
| **RDS PostgreSQL** | N/A | ~$20/mo | AWS high availability |

---

## Troubleshooting

### "Connection Refused"
```
Solution:
1. Check DATABASE_URL in Render env vars
2. Verify Neon project is active (console.neon.tech)
3. Test: psql "connection_string"
```

### "Column Does Not Exist"
```
Solution:
1. Verify PostgreSQL schema was created
2. Check table names (case-sensitive in Linux!)
3. Run SQL schema again
```

### "Slow Queries"
```
Solution:
1. Check indexes: SELECT * FROM pg_stat_user_indexes;
2. Analyze table: ANALYZE of_completed;
3. Check execution plan: EXPLAIN SELECT ...;
```

---

## Migration Checklist

- [ ] Create Neon project
- [ ] Get DATABASE_URL connection string
- [ ] Set DATABASE_URL in Render env vars
- [ ] Update requirements.txt (psycopg2)
- [ ] Update main.py to use database_postgres
- [ ] Deploy backend to Render
- [ ] Run PostgreSQL schema in Neon console
- [ ] Migrate data (if migrating from MySQL)
- [ ] Test API endpoints
- [ ] Verify OF_COMPLETED data synced
- [ ] Monitor Neon dashboard for performance

---

## Next Steps

1. Create Neon account
2. Copy DATABASE_URL
3. Update Render env vars
4. Deploy schema
5. Migrate data (optional)
6. Run tests

**Result:** Faster, more scalable SOFEM with auto-computed analytics! 🚀
