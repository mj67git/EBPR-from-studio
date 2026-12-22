-- Targeted performance indexes verified via EXPLAIN ANALYZE (Phase 2).
-- Note: mbrs(product_id) is already covered by UNIQUE (product_id, version).

-- Eliminates Seq Scan + sort on /api/audit?action=... ORDER BY id DESC
CREATE INDEX IF NOT EXISTS audit_log_action_id_idx ON audit_log (action, id DESC);

-- Speeds up division scoping, catalog line filters, and product code uniqueness checks
CREATE INDEX IF NOT EXISTS mbrs_unit_id_idx ON mbrs ((content->>'unitId'));
CREATE INDEX IF NOT EXISTS mbrs_code_key_idx ON mbrs (upper(btrim(content->>'code')));
CREATE INDEX IF NOT EXISTS batches_summary_unit_idx ON batches ((summary->>'unitId'));
