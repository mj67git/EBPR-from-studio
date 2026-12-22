-- The catalog lists every batch without its form content. Kept by PostgreSQL on each write, so the
-- catalog reads this small column instead of the whole record (BATCH_CONTENT_FIELDS in
-- server/repositories/catalog.ts names the same fields: changing one needs a new migration here).
ALTER TABLE batches ADD COLUMN IF NOT EXISTS summary jsonb GENERATED ALWAYS AS (
  content - '{bomItems,manufacturingSteps,packagingMaterials,ipqcTests,reconciliationRows,finalPackContainers,digitalData}'::text[]
) STORED;
