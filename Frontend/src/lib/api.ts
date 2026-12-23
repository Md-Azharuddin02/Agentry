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
const send = async (url: string, init: Omit<RequestInit, 'body'> & { body?: string | File }): Promise<Response> =>
  __SAMPLE_DATA__ ? (await import('../../mock/browser')).sampleFetch(url, init) : fetch(url, init);

interface ApiInit {
  method?: string;
  /** A File is sent as it is, anything else as JSON. */
  body?: unknown;
  signal?: AbortSignal;
}

const headersFor = (body: unknown): Record<string, string> | undefined =>
  body === undefined
    ? undefined
    : body instanceof File
      ? { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(body.name) }
      : { 'Content-Type': 'application/json' };

async function request(path: string, init: ApiInit): Promise<Response> {
  const method = init.method ?? 'GET';
  const res = await send(`/api${path}`, {
    method,
    credentials: 'same-origin',
    signal: init.signal,
    headers: headersFor(init.body),
    body: init.body === undefined || init.body instanceof File ? init.body : JSON.stringify(init.body),
  })
    .catch(() => {
      throw new ApiRequestError(0, 'INTERNAL', "Can't reach the server. Check your connection and try again.");
    })
    .finally(() => {
      if (method !== 'GET') window.dispatchEvent(new Event(CHANGED));
    });
  if (res.ok) return res;

  const err = ((await res.json().catch(() => null)) as ApiError | null)?.error;
  if (res.status === 401) window.dispatchEvent(new Event('agentry:signed-out'));
  throw new ApiRequestError(
    res.status,
    err?.code ?? 'INTERNAL',
    err?.message ?? `Request failed (${res.status})`,
    err?.details,
  );
}

/** Typed fetch for the same-origin API. Throws ApiRequestError with the server's user-facing message. */
export async function api<T>(path: string, init: ApiInit = {}): Promise<T> {
  const res = await request(path, init);
  return (await res.json().catch(() => null)) as T;
}

/** Saves a file from the API on their device. Errors are thrown, not opened as a page. */
export async function download(path: string, name: string): Promise<void> {
  const url = URL.createObjectURL(await (await request(path, {})).blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  // Some browsers start reading it only after this.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
