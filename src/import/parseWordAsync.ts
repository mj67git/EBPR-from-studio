/**
 * Parses a `.docx` ArrayBuffer in a dedicated Web Worker so large batch-record Word files do not
 * freeze the browser UI. Falls back to dynamic main-thread imports when Workers are unavailable.
 */
import type { WordImportResult } from './bprWordImport';
import type { WordWorkerResponse } from './wordImport.worker';

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, { resolve: (r: WordImportResult) => void; reject: (err: Error) => void }>();

function resetWorker(err?: Error) {
  if (worker) {
    worker.terminate();
    worker = null;
  }
  if (err && pending.size) {
    for (const { reject } of pending.values()) reject(err);
    pending.clear();
  }
}

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./wordImport.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<WordWorkerResponse>) => {
      const msg = event.data;
      const entry = pending.get(msg.id);
      if (!entry) return;
      pending.delete(msg.id);
      if (msg.ok) entry.resolve(msg.result);
      else entry.reject(new Error(msg.error));
    };
    worker.onerror = (event) => {
      resetWorker(new Error(event.message || 'خطا در پردازش فایل Word در پس‌زمینه.'));
    };
  }
  return worker;
}

export async function parseBprWordAsync(buffer: ArrayBuffer): Promise<WordImportResult> {
  if (typeof Worker === 'undefined') {
    const [{ readDocx }, { parseBprWord }] = await Promise.all([
      import('./docxReader'),
      import('./bprWordImport'),
    ]);
    return parseBprWord(readDocx(new Uint8Array(buffer)));
  }

  return new Promise<WordImportResult>((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    // Transfer a copy only if caller needs original buffer (ImportWordView computes sha256 first)
    const copy = buffer.slice(0);
    getWorker().postMessage({ id, buffer: copy }, [copy]);
  });
}
