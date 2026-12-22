import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from './client';

const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), {
  status,
  headers: { 'Content-Type': 'application/json' },
});

afterEach(() => vi.unstubAllGlobals());

describe('API transport retries', () => {
  it('retries one GET after a connection fails before headers', async () => {
    const fetch = vi.fn().mockRejectedValueOnce(new TypeError('socket closed')).mockResolvedValueOnce(json({ batches: [1] }));
    vi.stubGlobal('fetch', fetch);
    await expect(api('GET', '/catalog')).resolves.toEqual({ batches: [1] });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('retries a GET if the socket closes while its body is being read', async () => {
    const fetch = vi.fn().mockResolvedValueOnce({ ok: true, json: () => Promise.reject(new TypeError('terminated')) })
      .mockResolvedValueOnce(json({ ok: true }));
    vi.stubGlobal('fetch', fetch);
    await expect(api('GET', '/batch-list')).resolves.toEqual({ ok: true });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('does not repeat writes, HTTP errors or malformed JSON', async () => {
    const write = vi.fn().mockRejectedValue(new TypeError('socket closed'));
    vi.stubGlobal('fetch', write);
    await expect(api('POST', '/batches', {})).rejects.toMatchObject({ code: 'NETWORK' });
    expect(write).toHaveBeenCalledTimes(1);

    const http = vi.fn().mockResolvedValue(json({ error: 'server error', code: 'INTERNAL' }, 500));
    vi.stubGlobal('fetch', http);
    await expect(api('GET', '/catalog')).rejects.toMatchObject({ status: 500, code: 'INTERNAL' });
    expect(http).toHaveBeenCalledTimes(1);

    const malformed = vi.fn().mockResolvedValue(new Response('{bad', { status: 200 }));
    vi.stubGlobal('fetch', malformed);
    await expect(api('GET', '/catalog')).rejects.toBeInstanceOf(SyntaxError);
    expect(malformed).toHaveBeenCalledTimes(1);
  });

  it('stops after one retry and keeps the existing network error', async () => {
    const fetch = vi.fn().mockRejectedValue(new TypeError('socket closed'));
    vi.stubGlobal('fetch', fetch);
    await expect(api('GET', '/catalog')).rejects.toMatchObject({ status: 0, code: 'NETWORK' } satisfies Partial<ApiError>);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
