import { Db } from '../db/pool';
import { createBatchQualityService } from './batchQuality';
import { createBatchService } from './batches';
import { createProductService } from './products';

export type { ImportProductInput, OpenedDraft } from './products';

/** The catalog the routes use: products and MBRs, issued batches, and batch quality, one object */
export function createCatalogService(db: Db) {
  return { ...createProductService(db), ...createBatchService(db), ...createBatchQualityService(db) };
}

export type CatalogService = ReturnType<typeof createCatalogService>;
