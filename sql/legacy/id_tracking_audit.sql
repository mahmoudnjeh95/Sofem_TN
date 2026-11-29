-- ════════════════════════════════════════════════════════════
-- ID TRACKING & AUDIT TABLE
-- For complete traceability of all document ID allocations
-- Ensures no ID is ever reused even if documents are canceled
-- ════════════════════════════════════════════════════════════

-- Audit log for all ID allocations (especially important for ISO 9001)
CREATE TABLE IF NOT EXISTS id_allocation_audit (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    document_type VARCHAR(50) NOT NULL,  -- 'OF', 'DA', 'BC', 'BR', 'FA', 'BL'
    document_id BIGINT NOT NULL,          -- The actual document ID allocated
    document_numero VARCHAR(50) NOT NULL, -- Document number (OF-2026-001, etc.)
    action VARCHAR(20) NOT NULL,          -- 'ALLOCATED', 'CANCELED', 'COMPLETED'
    user_id BIGINT,                       -- User who allocated the ID
    reason VARCHAR(500),                  -- Reason for allocation/cancellation
    allocated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    
    CONSTRAINT fk_audit_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);

-- Index for fast lookups
CREATE INDEX idx_audit_doc_type ON id_allocation_audit(document_type);
CREATE INDEX idx_audit_doc_id ON id_allocation_audit(document_id);
CREATE INDEX idx_audit_doc_numero ON id_allocation_audit(document_numero);
CREATE INDEX idx_audit_allocated_at ON id_allocation_audit(allocated_at);

-- Query to check all IDs allocated for a document type in a year
-- Example: SELECT * FROM id_allocation_audit 
--          WHERE document_type = 'OF' AND DATE_TRUNC('year', allocated_at) = '2026-01-01'
--          ORDER BY document_id DESC;

-- View to show all skipped IDs (canceled OFs, for example)
CREATE VIEW canceled_id_gaps AS
SELECT 
    document_type,
    EXTRACT(YEAR FROM allocated_at)::INT as year,
    array_agg(document_id ORDER BY document_id) as canceled_ids,
    COUNT(*) as count
FROM id_allocation_audit
WHERE action = 'CANCELED'
GROUP BY document_type, EXTRACT(YEAR FROM allocated_at)
ORDER BY document_type, year DESC;
