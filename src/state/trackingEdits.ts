import { ApiError } from '../api/client';
import { applyTrackingPatch, BATCH_TRACKING_FIELDS, type BatchTrackingPatch } from '../domain/batch';
import type { BprProduct } from '../types/bpr';

export type TrackingField = (typeof BATCH_TRACKING_FIELDS)[number];

export class TrackingEdit {
  patch: BatchTrackingPatch = {};
  conflicts: TrackingField[] = [];
  error = '';
  private running = false;
  private timer?: ReturnType<typeof setTimeout>;
  private disposed = false;

  constructor(
    public base: BprProduct,
    private readonly save: (patch: BatchTrackingPatch, version: number) => Promise<BprProduct>,
    private readonly read: () => Promise<BprProduct>,
    private readonly changed: () => void,
    private readonly complete: (batch: BprProduct) => void,
    private readonly delay: number,
  ) {}

  get preview() {
    // An edit can become invalid after a concurrent lifecycle change. Keep the input visible.
    try { return applyTrackingPatch(this.base, this.patch); }
    catch { return { ...this.base, ...this.patch }; }
  }

  edit(patch: BatchTrackingPatch) {
    const next = { ...this.patch, ...patch };
    applyTrackingPatch(this.base, next);
    this.patch = next;
    this.error = '';
    this.schedule();
  }

  resolve(field: TrackingField, keepMine: boolean) {
    if (!keepMine) delete this.patch[field];
    this.conflicts = this.conflicts.filter(key => key !== field);
    this.schedule();
  }

  schedule() {
    clearTimeout(this.timer);
    this.error = '';
    this.changed();
    if (!this.running && !this.conflicts.length) this.timer = setTimeout(() => void this.flush(), this.delay);
  }

  dispose() {
    this.disposed = true;
    clearTimeout(this.timer);
  }

  async flush() {
    if (this.running || this.disposed || this.conflicts.length) return;
    clearTimeout(this.timer);
    this.running = true;
    try {
      while (!this.disposed) {
        const sent = { ...this.patch };
        if (!Object.keys(sent).length) {
          this.complete(this.base);
          return;
        }
        if (this.base.rowVersion === undefined) throw new Error('نسخهٔ بچ در دسترس نیست.');
        let latest: BprProduct;
        try {
          latest = await this.save(sent, this.base.rowVersion);
          if (this.disposed) return;
          for (const key of BATCH_TRACKING_FIELDS) {
            if (key in sent && this.patch[key] === sent[key]) delete this.patch[key];
          }
        } catch (err) {
          if (!(err instanceof ApiError && err.code === 'CONFLICT')) throw err;
          latest = await this.read();
          if (this.disposed) return;
          for (const key of BATCH_TRACKING_FIELDS) {
            if (!(key in this.patch)) continue;
            if (latest[key] === this.patch[key]) delete this.patch[key];
            else if (latest[key] !== this.base[key]) this.conflicts.push(key);
          }
        }
        this.base = latest;
        this.changed();
        if (this.conflicts.length) return;
      }
    } catch (err) {
      if (!this.disposed) {
        this.error = err instanceof Error ? err.message : 'خطا در ذخیره.';
        this.changed();
      }
    } finally {
      this.running = false;
    }
  }
}
