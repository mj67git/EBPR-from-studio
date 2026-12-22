-- The catalog lists batches newest first
CREATE INDEX IF NOT EXISTS batches_created_at_idx ON batches (created_at DESC, id);
