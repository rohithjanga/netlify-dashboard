// Password-protects the whole site — the page AND /api/reports — with HTTP Basic
// auth over HTTPS.
//
// Why this exists: Netlify's built-in "Password protection" is a paid-plan
// feature, and without protection anyone with the URL could read the dashboard
// and its data. An edge function runs on the free plan.
//
// Environment variables (scope "Edge functions"):
//   DASHBOARD_USER       login name shown in the browser prompt
//   DASHBOARD_PASSWORD   a long random password, shared only with the team
// If DASHBOARD_PASSWORD is not set the site refuses every request (fails closed).
//
// Optional public reports (no login):
//   DASHBOARD_PUBLIC_REPORTS   comma-separated report slugs to serve WITHOUT the password,
//                              e.g. "ie-2026-holiday". Only slugs in PUBLIC_ALLOWED below can be
//                              made public — every other page and report stays protected even if
//                              listed. Unset (the default) = everything requires the password.
import type { Config, Context } from "@netlify/edge-functions";

function safeEqual(a: string, b: string): boolean {
  // constant-time comparison so the password cannot be guessed byte by byte
  const enc = new TextEncoder();
  const x = enc.encode(a), y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

// Reports that MAY be made public, with the exact paths that serve them (page + data).
// A report belongs here only if it carries nothing beyond aggregate counts.
const PUBLIC_ALLOWED: Record<string, string[]> = {
  "ie-2026-holiday": ["/ie-2026-holiday", "/ie-2026-holiday/", "/ie-2026-holiday/index.html",
                      "/api/reports/ie-2026-holiday"],
  // The holiday page's website-traffic section (Google Analytics aggregates: visitors per
  // page, sources with 5+ visitors). Its own slug so it is made public only on purpose;
  // list it too when the page is public, or that section asks visitors for the password.
  "ie-2026-holiday-web": ["/api/reports/ie-2026-holiday-web"],
};

function isPublic(pathname: string): boolean {
  const listed = (Netlify.env.get("DASHBOARD_PUBLIC_REPORTS") ?? "")
    .split(",").map((s) => s.trim()).filter(Boolean);
  return listed.some((slug) => (PUBLIC_ALLOWED[slug] ?? []).includes(pathname));
}

export default async (request: Request, context: Context) => {
  if (isPublic(new URL(request.url).pathname)) return context.next();
  const user = Netlify.env.get("DASHBOARD_USER") ?? "isha";
  const password = Netlify.env.get("DASHBOARD_PASSWORD");
  if (!password) {
    return new Response("Dashboard is not configured (DASHBOARD_PASSWORD unset).", { status: 503 });
  }

  const header = request.headers.get("authorization") ?? "";
  if (header.startsWith("Basic ")) {
    let decoded = "";
    try { decoded = atob(header.slice(6)); } catch { /* malformed header -> 401 */ }
    const i = decoded.indexOf(":");
    if (i > 0 && safeEqual(decoded.slice(0, i), user) && safeEqual(decoded.slice(i + 1), password)) {
      return context.next();
    }
  }
  return new Response("Authentication required.", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="Registrations dashboard", charset="UTF-8"' },
  });
};

export const config: Config = { path: "/*" };
