import { createMockApi } from './api.ts';

const handle = createMockApi();

/** Stands in for fetch on staging. Data lives in this browser tab and resets on refresh. */
export async function sampleFetch(url: string, init: { method?: string; body?: string | File }): Promise<Response> {
  // Long enough to see loading states.
  await new Promise((resolve) => setTimeout(resolve, 250));
  const { status, body } = handle(
    init.method ?? 'GET',
    url.replace(/^\/api/, ''),
    typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
  );
  return Response.json(body, { status });
}
