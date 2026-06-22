/**
 * Token gate for per-client static demo bundles served at `/<slug>/demos`.
 *
 * The marketing site is fully static, so access control cannot live in the HTML —
 * it is enforced in the edge worker (worker.ts) before assets are served. A shareable
 * token is derived per slug as base64url(HMAC-SHA256(secret, slug)); the same value is
 * stored in an HttpOnly, path-scoped cookie after the first valid visit.
 *
 * NOTE: this only protects paths listed in `assets.run_worker_first` in wrangler.jsonc.
 * Without that, Cloudflare serves the static asset directly and bypasses this gate.
 */

// Slugs that have a gated demo bundle under public/<slug>/demos/.
// Adding a client: append the slug here AND add its paths to run_worker_first.
export const GATED_SLUGS = ["yinrui"] as const;

const GATED_PATH = /^\/([^/]+)\/demos(?:\/.*)?$/;

/**
 * Returns the slug if `pathname` belongs to a gated demo subtree, otherwise null.
 */
export function matchGatedSlug(pathname: string): string | null {
  const match = GATED_PATH.exec(pathname);
  if (!match) return null;
  const slug = match[1];
  return (GATED_SLUGS as readonly string[]).includes(slug) ? slug : null;
}

export function demoCookieName(slug: string): string {
  return `demo_${slug}`;
}

const encoder = new TextEncoder();

/**
 * Per-slug shareable token: base64url(HMAC-SHA256(secret, slug)).
 * Works in both Cloudflare Workers and Bun (Web Crypto + btoa).
 */
export async function signSlug(secret: string, slug: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(slug));
  return base64UrlEncode(new Uint8Array(signature));
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

/**
 * Constant-time string comparison to avoid leaking match progress via timing.
 */
export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i += 1) {
    mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return mismatch === 0;
}

/**
 * Set-Cookie value for a validated demo session. Path-scoped to the demo subtree,
 * HttpOnly + Secure, session-lifetime (cleared when the browser closes).
 */
export function buildDemoCookie(slug: string, value: string): string {
  return [
    `${demoCookieName(slug)}=${value}`,
    `Path=/${slug}/demos`,
    "HttpOnly",
    "Secure",
    "SameSite=Lax",
  ].join("; ");
}

const UNAUTHORIZED_HTML = `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex, nofollow" />
    <title>需要访问令牌</title>
    <style>
      body { font-family: system-ui, sans-serif; display: grid; place-items: center;
             min-height: 100vh; margin: 0; color: #1f2937; background: #f9fafb; }
      main { text-align: center; padding: 2rem; }
      h1 { font-size: 1.25rem; margin: 0 0 0.5rem; }
      p { color: #6b7280; margin: 0; }
    </style>
  </head>
  <body>
    <main>
      <h1>需要访问令牌</h1>
      <p>此页面受保护，请通过包含有效令牌的链接访问。</p>
    </main>
  </body>
</html>`;

export function unauthorizedResponse(): Response {
  return new Response(UNAUTHORIZED_HTML, {
    status: 401,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "private, no-store",
    },
  });
}
