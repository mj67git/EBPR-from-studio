import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Response } from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import {
  clearPdfAssetCache,
  readDistAsset,
  RenderAbortedError,
  withRenderSlot,
} from '../pdf';
import { sendPdf } from '../routes/pdfResponse';

afterEach(() => {
  clearPdfAssetCache();
});

describe('Phase 3 PDF engine optimizations', () => {
  it('caches dist assets in memory and rejects path traversal', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'ebpr-pdf-cache-'));
    try {
      const file = path.join(dir, 'index.html');
      writeFileSync(file, '<html>v1</html>', 'utf8');

      const first = await readDistAsset(dir, '/');
      expect(first?.contentType).toBe('text/html; charset=utf-8');
      expect(first?.body.toString('utf8')).toBe('<html>v1</html>');

      // Mutate on disk: cached entry should still be returned without re-reading
      writeFileSync(file, '<html>v2</html>', 'utf8');
      const cached = await readDistAsset(dir, '/index.html');
      expect(cached?.body.toString('utf8')).toBe('<html>v1</html>');

      clearPdfAssetCache();
      const reloaded = await readDistAsset(dir, '/');
      expect(reloaded?.body.toString('utf8')).toBe('<html>v2</html>');

      expect(await readDistAsset(dir, '/../../etc/passwd')).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('aborts queued render tasks immediately without executing them', async () => {
    let releaseSlots!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseSlots = resolve;
    });
    const r1 = withRenderSlot(async () => {
      await gate;
      return 'r1';
    });
    const r2 = withRenderSlot(async () => {
      await gate;
      return 'r2';
    });

    const ac = new AbortController();
    let ranAborted = false;
    const abortedTask = withRenderSlot(async () => {
      ranAborted = true;
      return 'should-not-run';
    }, ac.signal);

    const healthyQueued = withRenderSlot(async () => 'healthy');
    ac.abort();

    await expect(abortedTask).rejects.toBeInstanceOf(RenderAbortedError);
    expect(ranAborted).toBe(false);

    releaseSlots();
    expect(await Promise.all([r1, r2, healthyQueued])).toEqual(['r1', 'r2', 'healthy']);
  });

  it('aborts sendPdf cleanly when the client closes early and returns null', async () => {
    const res = new EventEmitter() as EventEmitter & { writableFinished: boolean; writableEnded: boolean };
    res.writableFinished = false;
    res.writableEnded = false;

    let abortedObserved = false;
    const result = await sendPdf(
      res as unknown as Response,
      (signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            abortedObserved = true;
            reject(new RenderAbortedError());
          });
          setImmediate(() => res.emit('close'));
        }),
      'TEST_SPECIMEN'
    );

    expect(abortedObserved).toBe(true);
    expect(result).toBeNull();
  });
});
