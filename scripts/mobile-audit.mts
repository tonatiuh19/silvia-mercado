/**
 * Mobile audit (groundwork standard): opens every public, account and admin page at phone widths and fails
 * when anything scrolls sideways — the page itself, an inner `overflow-x: auto` container, or content clipped
 * past the screen edge. Saves 375px screenshots for visual review.
 *
 *   npm run dev   (other tab, NOTIFY_SANDBOX=true)
 *   npm run audit:mobile [outDir]
 *
 * Signs in with @example.com fixture users (direct session rows) and purges them afterwards. Never uses real accounts.
 * The logo marquee ([data-marquee]) is intentional motion clipped by its own wrapper and is skipped.
 */
import "dotenv/config";
import crypto from "crypto";
import { mkdirSync } from "fs";
import { chromium } from "playwright";
import { createIntegrationTestPool, purgeTestLeftovers, TEST_PREFIX } from "../api/testDbCleanup.ts";

const BASE = process.env.E2E_BASE || "http://localhost:8080";
const OUT = process.argv[2] || "mobile-audit";
const WIDTHS = [320, 375];
mkdirSync(OUT, { recursive: true });

const db = createIntegrationTestPool();
const run = `${TEST_PREFIX}${Date.now()}-`;
const sha = (v: string) => crypto.createHash("sha256").update(v).digest("hex");

async function sessionFor(email: string, role: "customer" | "admin"): Promise<string> {
  const [r]: any = await db.execute(`INSERT INTO users (email, first_name, last_name, phone, role) VALUES (?, 'Ana María', 'López Hernández', '+525512345678', ?)`, [email, role]);
  const token = crypto.randomBytes(32).toString("base64url");
  await db.execute(`INSERT INTO sessions (user_id, token_hash, expires_at) VALUES (?, ?, UTC_TIMESTAMP() + INTERVAL 2 HOUR)`, [r.insertId, sha(token)]);
  return token;
}

const PUBLIC = ["/", "/sobre-mi", "/libro", "/libro/comprar?sku=book-physical", "/servicios", "/agendar", "/empresas", "/blog", "/contacto", "/capitulo-gratis", "/aviso-de-privacidad", "/terminos", "/reembolsos", "/confirmacion?estado=ok", "/reserva/token-invalido", "/entrar", "/no-existe"];
const ACCOUNT = ["/cuenta", "/cuenta/pedidos", "/cuenta/sesiones", "/cuenta/perfil"];
const ADMIN = ["/admin", "/admin/libros", "/cuenta/libros", "/acceso/x", "/admin/pedidos", "/vista-previa/0.x", "/admin/calendario", "/admin/calendario?v=week", "/admin/citas", "/admin/disponibilidad", "/admin/contactos", "/admin/mensajes", "/admin/blog", "/admin/blog/nuevo", "/admin/testimonios", "/admin/precios", "/admin/cupones", "/admin/ajustes"];

let failures = 0;
try {
  const cookies = {
    sm_customer_sid: await sessionFor(`${run}cliente@example.com`, "customer"),
    sm_admin_sid: await sessionFor(`${run}admin@example.com`, "admin"),
  };
  const browser = await chromium.launch();
  for (const width of WIDTHS) {
    const ctx = await browser.newContext({ viewport: { width, height: 780 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
    await ctx.addCookies(Object.entries(cookies).map(([name, value]) => ({ name, value, domain: new URL(BASE).hostname, path: "/", httpOnly: true, sameSite: "Lax" as const })));
    const page = await ctx.newPage();
    for (const path of [...PUBLIC, ...ACCOUNT, ...ADMIN]) {
      await page.goto(`${BASE}${path}`, { waitUntil: "networkidle" });
      await page.waitForTimeout(600);
      const r = await page.evaluate(() => {
        const vw = document.documentElement.clientWidth;
        const pageOverflow = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - vw;
        const issues: string[] = [];
        document.querySelectorAll("body *").forEach((el) => {
          const h = el as HTMLElement;
          if (h.closest("[data-marquee]")) return;
          const cs = getComputedStyle(h);
          const name = `${h.tagName.toLowerCase()}.${String(h.className).split(" ")[0]}`;
          if ((cs.overflowX === "auto" || cs.overflowX === "scroll") && h.clientWidth > 0 && h.scrollWidth > h.clientWidth + 2) issues.push(`scrolls:${name}(+${h.scrollWidth - h.clientWidth})`);
          const rect = h.getBoundingClientRect();
          if (rect.width && rect.right > vw + 2 && cs.position !== "fixed") {
            let n = h.parentElement;
            while (n && n !== document.body) {
              const ncs = getComputedStyle(n);
              if (ncs.overflowX !== "visible") {
                if (ncs.textOverflow !== "ellipsis" && ncs.position !== "fixed") issues.push(`clipped:${name}(${Math.round(rect.right - vw)}px)`);
                break;
              }
              n = n.parentElement;
            }
          }
        });
        return { pageOverflow, issues: [...new Set(issues)].slice(0, 5) };
      });
      const bad = r.pageOverflow > 0 || r.issues.length > 0;
      if (bad) failures++;
      console.log(`${bad ? "✗" : "✓"} ${width} ${path} ${r.pageOverflow > 0 ? `page+${r.pageOverflow}px ` : ""}${r.issues.join(" ")}`);
      if (width === 375) await page.screenshot({ path: `${OUT}/${path.replace(/[/?=&]/g, "_") || "_root"}.png`, fullPage: true });
    }
    await ctx.close();
  }
  await browser.close();
} finally {
  await purgeTestLeftovers(db, { prefix: run });
  await db.end();
}
console.log(failures ? `\n${failures} page(s) scroll sideways` : "\nNo sideways scrolling at 320 / 375px");
process.exitCode = failures ? 1 : 0;
