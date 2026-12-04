/**
 * Vercel Routing Middleware (edge, runs before vercel.json routes and the CDN): the "Próximamente" lock.
 * Off unless COMING_SOON=true. Static pages can't check cookies themselves, so the lock must live here;
 * api/index.ts enforces the same rules again (defense in depth).
 */
import { comingSoonDecision } from "./shared/comingSoon";

export const config = { matcher: "/:path*" };

export default async function middleware(request: Request): Promise<Response | undefined> {
  const url = new URL(request.url);
  const decision = await comingSoonDecision(process.env, url.pathname, request.headers.get("cookie"));
  if (decision === "pass") return undefined; // continue to routes / CDN
  if (decision === "api") {
    return new Response(JSON.stringify({ error: "errors.comingSoon" }), {
      status: 503,
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "retry-after": "86400", "x-robots-tag": "noindex" },
    });
  }
  // Teaser page, served by the API with a 503 (temporary for search engines) — any path shows it.
  return new Response(null, { headers: { "x-middleware-rewrite": new URL("/api/coming-soon/page", url).toString() } });
}
