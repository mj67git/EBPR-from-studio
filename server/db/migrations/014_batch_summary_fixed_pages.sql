-- Fixed-page overrides are form content too: the batch summary leaves them out with the rest
-- (BATCH_CONTENT_FIELDS in server/repositories/catalog.ts names the same fields).
ALTER TABLE batches DROP COLUMN IF EXISTS summary;
ALTER TABLE batches ADD COLUMN summary jsonb GENERATED ALWAYS AS (
  content - '{bomItems,manufacturingSteps,packagingMaterials,ipqcTests,reconciliationRows,finalPackContainers,digitalData,extraForms,fixedPages}'::text[]
) STORED;
