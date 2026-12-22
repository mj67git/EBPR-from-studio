import type { ErrorRequestHandler } from 'express';
import { MbrWorkflowError } from '../src/domain/mbr';
import { ImportPayloadError } from '../src/import/importPayload';
import { ConcurrencyError, NotFoundError } from './repositories/catalog';

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string
  ) {
    super(message);
  }
}

export const badRequest = (message: string) => new HttpError(400, message, 'BAD_REQUEST');
export const forbidden = (message = 'دسترسی به این عملیات برای نقش شما تعریف نشده است.') =>
  new HttpError(403, message, 'FORBIDDEN');

/** Maps domain and database errors to JSON responses `{ error, code }`. */
export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message, code: err.code });
  } else if (err instanceof ImportPayloadError) {
    res.status(400).json({ error: err.message, code: 'BAD_REQUEST' });
  } else if (err instanceof MbrWorkflowError) {
    res.status(422).json({ error: err.message, code: 'RULE_VIOLATION' });
  } else if (err instanceof NotFoundError) {
    res.status(404).json({ error: err.message, code: 'NOT_FOUND' });
  } else if (err instanceof ConcurrencyError) {
    res.status(409).json({ error: err.message, code: 'CONFLICT' });
  } else if ((err as { code?: string }).code === '23505') {
    // Unique index guards (one effective / one open MBR per product, unique batch number)
    res.status(409).json({ error: 'این عملیات با رکورد موجود دیگری تداخل دارد. صفحه را به‌روز کنید.', code: 'CONFLICT' });
  } else if ((err as { type?: string }).type === 'entity.too.large') {
    res.status(413).json({ error: 'حجم داده ارسالی بیش از حد مجاز است.', code: 'TOO_LARGE' });
  } else {
    console.error('[server] unhandled error:', err);
    res.status(500).json({ error: 'خطای داخلی سرور.', code: 'INTERNAL' });
  }
};
