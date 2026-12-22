/**
 * Offloads CPU-heavy `.docx` unzip, XML parsing, bidi reordering, and BPR extraction off the UI
 * thread. Pure JS dependencies only (`fflate`, `@xmldom/xmldom`, `bidi-js`).
 */
import { parseBprWord, type WordImportResult } from './bprWordImport';
import { readDocx } from './docxReader';

export type WordWorkerRequest = { id: number; buffer: ArrayBuffer };
export type WordWorkerResponse =
  | { id: number; ok: true; result: WordImportResult }
  | { id: number; ok: false; error: string };

self.onmessage = (event: MessageEvent<WordWorkerRequest>) => {
  const { id, buffer } = event.data;
  try {
    const result = parseBprWord(readDocx(new Uint8Array(buffer)));
    const message: WordWorkerResponse = { id, ok: true, result };
    self.postMessage(message);
  } catch (err) {
    const message: WordWorkerResponse = {
      id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
    self.postMessage(message);
  }
};
