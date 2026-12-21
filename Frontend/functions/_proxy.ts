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
  return fetch(new Request(new URL(url.pathname + url.search, env.API_ORIGIN), request));
};
