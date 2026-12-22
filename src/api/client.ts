export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string
  ) {
    super(message);
  }
}

/** Fired when the server reports the session is gone, so the app can show the login screen */
export const SESSION_EXPIRED_EVENT = 'bpr:session-expired';

const PREVIEW_TOKEN_KEY = 'bpr_preview_session';
let memoryPreviewToken: string | null = null;

function getPreviewSessionToken(): string | null {
  if (memoryPreviewToken) return memoryPreviewToken;
  try {
    return typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(PREVIEW_TOKEN_KEY) : null;
  } catch {
    return null;
  }
}

export function setPreviewSessionToken(token: string | null): void {
  memoryPreviewToken = token;
  try {
    if (typeof sessionStorage !== 'undefined') {
      if (token) sessionStorage.setItem(PREVIEW_TOKEN_KEY, token);
      else sessionStorage.removeItem(PREVIEW_TOKEN_KEY);
    }
  } catch {
    // Ignore storage restriction inside sandboxed iframes; memoryPreviewToken still holds it
  }
}

export function authHeaders(): Record<string, string> {
  const token = getPreviewSessionToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

const JSON_HEADERS = {
  'Content-Type': 'application/json',
  // Required by the server's CSRF guard for state-changing requests
  'X-Requested-With': 'bpr',
};

const networkError = () => new ApiError('ارتباط با سرور برقرار نشد. اتصال شبکه را بررسی کنید.', 0, 'NETWORK');

async function send(method: string, path: string, body?: unknown): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'include',
      headers: { ...JSON_HEADERS, ...authHeaders() },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw networkError();
  }
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { error?: string; code?: string } | null;
    if (res.status === 401 && data?.code === 'UNAUTHENTICATED') {
      setPreviewSessionToken(null);
      window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
    }
    throw new ApiError(data?.error || `خطای سرور (${res.status})`, res.status, data?.code);
  }
  return res;
}

export async function api<T>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T> {
  const read = async (): Promise<T> => {
    const res = await send(method, path, body ?? (method === 'GET' ? undefined : {}));
    try {
      return (await res.json()) as T;
    } catch (error) {
      // Fetch may resolve after headers, then lose the socket while reading the JSON body.
      if (error instanceof TypeError) throw networkError();
      throw error;
    }
  };
  if (method !== 'GET') return read();
  // A GET is safe to repeat after a transport failure. HTTP errors, malformed JSON and all
  // writes are returned to their callers without a retry.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await read();
    } catch (error) {
      if (!(error instanceof ApiError && error.code === 'NETWORK') || attempt === 1) throw error;
      console.warn('[api] retrying GET after connection failure', path.split('?')[0].split('/').slice(0, 2).join('/'));
      await new Promise((resolve) => setTimeout(resolve, 120));
    }
  }
  throw networkError();
}

/** Downloads a server-generated file (PDF) and saves it under the server-provided name */
export async function downloadFile(path: string): Promise<{ totalPages: number }> {
  const res = await send('POST', path, {});
  const blob = await res.blob();
  const disposition = res.headers.get('Content-Disposition') ?? '';
  const filename = /filename="([^"]+)"/.exec(disposition)?.[1] ?? 'document.pdf';
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return { totalPages: Number(res.headers.get('X-BPR-Total-Pages')) || 0 };
}

/**
 * A document the server makes (a PDF) shown in `win`, a tab opened by the user's click before the
 * request (a tab opened later is blocked); without one it is downloaded instead.
 */
export async function openFile(path: string, win: Window | null): Promise<{ totalPages: number }> {
  if (!win) return downloadFile(path);
  const res = await send('POST', path, {});
  const blob = await res.blob();
  win.location.href = URL.createObjectURL(blob);
  return { totalPages: Number(res.headers.get('X-BPR-Total-Pages')) || 0 };
}
