interface Env {
  API_ORIGIN: string;
}

/**
 * Forwards /api/* and /hooks/* to the Express API on Render, so the browser sees one origin:
 * first-party session cookie, no CORS, webhook URLs on the app's own domain.
 */
export const proxy: PagesFunction<Env> = async ({ request, env }) => {
  if (!env.API_ORIGIN) return new Response('API_ORIGIN is not configured', { status: 500 });
  const url = new URL(request.url);
  const forwarded = new Request(new URL(url.pathname + url.search, env.API_ORIGIN), request);
  // Kept with signed agreements. Set here even when empty, so a visitor can't make one up.
  forwarded.headers.set('X-Visitor-IP', request.headers.get('CF-Connecting-IP') ?? '');
  return fetch(forwarded);
};
