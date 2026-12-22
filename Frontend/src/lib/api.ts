import type { ApiError, ErrorCode } from '@agentry/shared';

export class ApiRequestError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ErrorCode,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

/** Typed fetch for the same-origin API. Throws ApiRequestError with the server's user-facing message. */
export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: init.method ?? 'GET',
    credentials: 'same-origin',
    headers: init.body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  }).catch(() => {
    throw new ApiRequestError(0, 'INTERNAL', "Can't reach the server. Check your connection and try again.");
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
