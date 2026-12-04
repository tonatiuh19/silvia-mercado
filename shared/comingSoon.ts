/**
 * "Próximamente" gate — pure Web Crypto, so the same code runs in the Vercel edge middleware
 * (middleware.ts) and the Vite dev server. api/index.ts keeps an inline copy (Vercel-safe monolith);
 * api/comingSoon.test.ts proves both produce/accept the same tokens and the same allowlist.
 *
 * Env:
 *   COMING_SOON=true            flag (1 / true / on / yes)
 *   COMING_SOON_PASSWORD=...    what the 5-tap secret field accepts
 *   COMING_SOON_SECRET=...      optional extra signing key (defaults to JWT_SECRET)
 * Changing the password invalidates every preview cookie already handed out.
 */
export const PREVIEW_COOKIE = "sm_preview";
export const PREVIEW_DAYS = 30;

type Env = Record<string, string | undefined>;

export function comingSoonEnabled(env: Env): boolean {
  return /^(1|true|on|yes)$/i.test(String(env.COMING_SOON || "").trim());
}

/** Reachable while locked, without the preview cookie. Everything else gets the teaser page (or 503 JSON). */
export function isComingSoonAllowed(pathname: string): boolean {
  if (/^\/api\/(coming-soon\/|webhooks\/|cron\/|health$|leads\/(confirm|unsubscribe)$)/.test(pathname)) return true;
  if (/^\/(assets|images|fonts)\//.test(pathname)) return true;
  return /^\/(favicon[^/]*|apple-touch-icon\.png|icon-[^/]+\.png|site\.webmanifest|robots\.txt)$/.test(pathname);
}

function keyMaterial(env: Env): string | null {
  const pw = String(env.COMING_SOON_PASSWORD || "");
  if (!pw) return null;
  return `sm-preview|${env.COMING_SOON_SECRET || env.JWT_SECRET || ""}|${pw}`;
}

function b64url(buf: ArrayBuffer): string {
  let s = "";
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function hmac(material: string, msg: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(material), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(await crypto.subtle.sign("HMAC", key, enc.encode(msg)));
}

/** `<expiresEpochSeconds>.<sig>` */
export async function signPreviewToken(env: Env, now = Date.now()): Promise<string | null> {
  const m = keyMaterial(env);
  if (!m) return null;
  const exp = Math.floor(now / 1000) + PREVIEW_DAYS * 86400;
  return `${exp}.${await hmac(m, `v1.${exp}`)}`;
}

export async function verifyPreviewToken(env: Env, token: string | undefined | null, now = Date.now()): Promise<boolean> {
  const m = keyMaterial(env);
  if (!m || !token) return false;
  const match = /^(\d{9,11})\.([A-Za-z0-9_-]{43})$/.exec(token);
  if (!match || Number(match[1]) * 1000 <= now) return false;
  const expected = await hmac(m, `v1.${match[1]}`);
  // Constant-time compare.
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ match[2].charCodeAt(i);
  return diff === 0;
}

export function readCookie(header: string | null | undefined, name: string): string | undefined {
  for (const part of String(header || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) {
      try {
        return decodeURIComponent(part.slice(i + 1).trim());
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

export type GateDecision = "pass" | "page" | "api";

/** What to do with a request. "page" → teaser HTML (503), "api" → 503 JSON. */
export async function comingSoonDecision(env: Env, pathname: string, cookieHeader: string | null | undefined, now = Date.now()): Promise<GateDecision> {
  if (!comingSoonEnabled(env) || isComingSoonAllowed(pathname)) return "pass";
  if (await verifyPreviewToken(env, readCookie(cookieHeader, PREVIEW_COOKIE), now)) return "pass";
  return pathname.startsWith("/api/") ? "api" : "page";
}
