import type { ApiError, ErrorCode } from '@agentry/shared';

/** Sent on the window after every request that can change something. */
export const CHANGED = 'agentry:changed';

export class ApiRequestError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly details?: unknown;
  constructor(status: number, code: ErrorCode, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** The real API, or sample data in staging builds. Other builds drop the sample data entirely. */
const send = async (url: string, init: RequestInit & { body?: string }): Promise<Response> =>
  __SAMPLE_DATA__ ? (await import('../../mock/browser')).sampleFetch(url, init) : fetch(url, init);

/** Typed fetch for the same-origin API. Throws ApiRequestError with the server's user-facing message. */
export async function api<T>(
  path: string,
  init: { method?: string; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  const method = init.method ?? 'GET';
  const res = await send(`/api${path}`, {
    method,
    credentials: 'same-origin',
    signal: init.signal,
    headers: init.body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  })
    .catch(() => {
      throw new ApiRequestError(0, 'INTERNAL', "Can't reach the server. Check your connection and try again.");
    })
    .finally(() => {
      if (method !== 'GET') window.dispatchEvent(new Event(CHANGED));
    });
  const data: unknown = await res.json().catch(() => null);
  if (res.ok) return data as T;

  const err = (data as ApiError | null)?.error;
  if (res.status === 401) window.dispatchEvent(new Event('agentry:signed-out'));
  throw new ApiRequestError(
    res.status,
    err?.code ?? 'INTERNAL',
    err?.message ?? `Request failed (${res.status})`,
    err?.details,
  );
}
