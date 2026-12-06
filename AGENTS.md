# Silvia Mercado · Finanzas Felices — Agent Instructions

Production site + lightweight business platform for Silvia Mercado (certified financial coach, author of *Finanzas Felices*): book sales, paid consultation booking, free-chapter funnel, blog, customer account and admin. Spanish (es-MX), prices in MXN. Deployed on **Vercel** (static SPA + one serverless function), data in **TiDB Cloud**, email via **Resend**, payments via **Stripe Checkout**.

## ⚠️ CRITICAL RULES - MUST FOLLOW

- **Always use npm** (never pnpm or yarn)
- **ALWAYS reference `database/schema.sql` for exact table structure and column names** — never assume
- **NEVER touch schema.sql directly for schema changes** — add `database/migrations/YYYYMMDD_HHMMSS_*.sql`, run `npm run db:migrate`, then regenerate `schema.sql`
- **All API logic stays inline in `api/index.ts`** (Vercel serverless). `import type` from `shared/` only — no runtime imports of sibling files (`npm run check:api-inline`)
- **if any update is made to api/index.ts, ALWAYS update `api/swagger.yaml` in the same change**
- **if any UI, branding, email, or public-flow change is made, ALWAYS update `DESIGN_SYSTEM.md` in the same change**
- **NEVER fetch data in components** — all data fetching in Redux slices (`createAsyncThunk` + axios from `client/lib/api.ts`); components only dispatch and select
- **i18n:** every user-visible string uses `t('key')`; keys live in `client/locales/es/translation.json` (spec-enforced). Never hardcode copy
- **Mobile (mandatory):** every page, form, wizard and portal works at ~320–430px with **no sideways scrolling anywhere**; phones use the groundwork pattern (top bar + bottom tab bar + "Más" bottom sheet). Run `npm run audit:mobile` before finishing UI work. Full standard: `.cursor/rules/mobile-responsive.mdc`
- **Truthful content only:** no fake press logos, sales numbers, ratings or testimonials (see `docs/design.md` §5). Testimonials need `permission_confirmed`
- **No long dashes (—) joining sentences** in customer copy (emails, pages). Use a period, comma, or " · "
- **Tests & local QA never send real email:** Vitest is always sandboxed (`notifySandbox()`); set `NOTIFY_SANDBOX=true` in `.env` before manual QA and use `@example.com` addresses
- **Tests are cheap first:** API route tests run on the in-memory repo + fake Stripe; UI specs use the mock HTTP layer; only SQL wiring goes to TiDB (`npm run test:db`). Full rule: `.cursor/rules/testing.mdc`
- **UI logs** via `client/utils/logger.ts` only
- **Fix root causes**, avoid breaking changes, prefer reusable components, review chat history before changing code
- **NO EXCEPTIONS to these rules**

## Tech stack

- **Frontend:** React 18 + React Router 7 (SPA) + TypeScript + Vite 8 + Tailwind 4 (config in `tailwind.config.ts`) + Framer Motion + lucide-react
- **State / forms:** Redux Toolkit (slices in `client/store/slices`), Formik + Yup (`client/lib/validation.ts`)
- **Admin grids (server-side):** every admin list goes through `GRID` in `api/index.ts` (one spec per list: searchable columns, whitelisted filters + sorts, default filters) → `repo.grid()` (TiDB SQL and the in-memory test repo share the spec, parity tested on TiDB). Endpoints accept `q`, filters, `sort`/`dir`, `page`/`page_size` (≤100) and `format=csv` (all matching rows, formula-safe). UI: `client/components/admin/AdminGrid.tsx` (`useAdminGrid` keeps state in the URL; `GridTable` = table that stacks into cards on phones, `GridCards`, `GridPager`); data in `gridSlice`, re-fetched after every change. New list → add a `GRID` entry + use `useAdminGrid`; never filter / sort / paginate on the client.
- **E2E (`npm run test:e2e`):** Playwright drives the real app + real API on the in-memory DB (`scripts/e2e-server.ts`: fake Stripe, sandboxed email, `/__e2e/*` helpers that exist only there). `e2e/fixtures.ts` fails any test on console errors, React/Redux warnings or unexpected 4xx/5xx API calls. Runs in the deploy checks (`--skip-e2e` for emergencies). Tests tagged `@mobile` also run on a phone viewport.
- **Blog:** TipTap editor (`client/components/editor/`) → HTML sanitized on EVERY save by `preparePostHtml` (`RICH_HTML` allow-list: no style/span/data:, YouTube only via youtube-nocookie, callout classes only; headings get ids → `toc`). Images: browser downsizes (`client/lib/imagePrep.ts`, ≤2400 px) → raw bytes to `POST /api/admin/media` → `processImage` (sharp: real-format check, EXIF/GPS stripped, WebP 640/1200/1920 + 1200×630 share crop, content-hash paths, deduped) → Vercel Blob (`BLOB_READ_WRITE_TOKEN`; tests/e2e use `__testSetBlobStore`). Statuses draft / scheduled / published (scheduled = visible once due; hourly cron makes it official). Drafts autosave (no revision); manual saves add a revision (last 30); `expected_updated_at` → 409 on conflicts; renaming a live post records a 301 redirect (renaming back drops it). Article SEO has one source: `blogPostSeo` / `blogPostJsonLd` (the API serves it to the app and uses it for the crawler HTML). Public: `/blog` (search, categories, tags, pages), `/blog/tema/:tag`, `/blog/rss.xml`, sitemap with images + tag pages.
- **SEO:** `client/seo/pages.ts` is the single registry (titles, descriptions, OG images, JSON-LD, sitemap priority). Public pages render `<PageMeta path="/x" />`; private ones `noIndex`. `npm run build` prerenders every public page (`client/entry-server.tsx` + `scripts/prerender.ts`, needs DB_* at build time) so crawlers and WhatsApp/FB previews get real HTML; head tags carry `data-seo` and are removed when the SPA boots. Blog index/posts and `/sitemap.xml` are server-rendered by `api/index.ts` (`SEO_SITEMAP` must match the registry). Admin edits to prices/settings/testimonials call `VERCEL_DEPLOY_HOOK_URL` to rebuild. Guarded by `client/seo/seo.spec.tsx` + `api/seo.test.ts` (title 25–65 / description 70–160 chars, `vercel.json` routing).
- **Próximamente lock:** `COMING_SOON=true` locks every URL. Every HTML page is served by `api/index.ts` (vercel.json → function, `pageFileFor` maps the path to `dist/**.html`; edge-cached when unlocked, `private, no-store` while locked), so `comingSoonGuard` answers locked visitors with the teaser (503 + Retry-After + noindex, `dist/proximamente.html`) and locked APIs with 503 `errors.comingSoon`. No edge middleware (Vercel didn't run it with legacy `routes`). `shared/comingSoon.ts` is the Vite dev twin, parity tested in `api/comingSoon.test.ts`. Tap the SM monogram 5× → `COMING_SOON_PASSWORD` → signed 30-day `sm_preview` cookie (rotating the password revokes all). Allowlist: assets, icons, robots, `/api/{health,webhooks,cron,coming-soon}`, lead confirm/unsubscribe links. The page is purely aesthetic (no forms); nurture emails are paused while locked.
- **Backend:** Express 5 monolith in `api/index.ts` → Vercel function (`vercel.json`); in dev Vite proxies `/api` to it on :8081
- **DB:** TiDB Cloud Serverless (MySQL 8), `mysql2` pool; data access through the `Repo` interface
- **Email:** Resend (`RESEND_API_KEY`, `SMTP_FROM`), branded HTML templates in `api/index.ts` (`emailLayout`, `tpl*`)
- **Payments:** Stripe in MXN, embedded in the wizard (`client/components/wizard/PaymentStep.tsx`): split card Elements + OXXO tab for books (PaymentIntent, `allowed_payment_method_types`), card only for consultations, Coaching VIP as a monthly Subscription. Card data never touches our servers. The Stripe key in `.env` is a sandbox shared with other projects: never change its payment-method configuration
- **Auth:** passwordless — 6-digit email OTP → HttpOnly session cookie (`sm_customer_sid`, `sm_admin_sid`). Staff are rows in `admins` (roles `owner` / `admin` / `content`, own `admin_otp_codes` + `admin_sessions`); never env vars. Area → roles map: `shared/adminAccess.ts` (client) = `ADMIN_ROUTE_ROLES` (API, `requireAdmin(area)`), parity tested in `api/admins.test.ts`. First owner / lock-out recovery: `npm run admin:add -- email owner`; everyone else via Admin → Equipo. The last active owner can never be demoted or deactivated.
- **Testing:** Vitest projects `node` (API) + `jsdom` (UI), supertest, Testing Library, Playwright (mobile audit)

## Project structure

```
api/
  index.ts                 # The whole API (Express app, Repo, emails, Stripe, cron)
  swagger.yaml             # API contract — update with every API change
  testMemoryRepo.ts        # In-memory Repo for fast route tests
  testHelpers.ts           # setupTestApp(), signIn(), fake Stripe
  *.test.ts                # Unit + route tests (fast, mocked)
  *.integration.test.ts    # TiDB tests (DB_TESTS=1)
  testDbCleanup.ts / testGlobalSetup.ts
client/
  main.tsx · App.tsx       # Entry + routes (lazy pages)
  components/site/         # SiteLayout (header, tab bar, sheet, footer), primitives, cards, LeadForm
  components/wizard/       # Stepper, SlotPicker, CheckoutWizard
  components/portal/       # PortalShell, AuthCard, OtpCodeInput
  pages/                   # Public pages; pages/cuenta (customer), pages/admin
  store/                   # Redux store + slices
  lib/                     # api (axios), format, validation, markdown, cn
  locales/es/translation.json
  test/                    # setup, renderApp, mockApi
database/schema.sql · database/migrations/
docs/design.md             # Product brief (copy, pricing, requirements)
scripts/                   # deploy-prod, apply-migrations, mobile-audit, images, cleanup
shared/api.ts              # Types shared by client + API
public/images/             # Optimized photos + client logos (npm run images:build)
```

## Commands

```bash
npm run dev               # Vite :8080 + API :8081 (set NOTIFY_SANDBOX=true in .env for QA)
npm run build             # Production build → dist/
npm run typecheck         # tsc
npm test                  # Fast suite: API (memory repo, fake Stripe) + UI specs
npm run test:db           # Slow lane: + TiDB (every repo method) + Stripe test-mode API (purges / cancels its fixtures)
npm run test:coverage     # Fast lane with coverage thresholds (85% lines / 78% branches)
npm run audit:mobile      # 320/375px sideways-scroll audit (dev server running)
npm run db:migrate        # Apply pending migrations to TiDB
npm run deploy:prod       # Git check → inline check → typecheck → build → tests → env check → vercel --prod → version tag
npm run test:cleanup-fixtures [-- --dry-run]
npm run images:build      # Rebuild public/images from the raw photos (SRC=…)
npm run stripe:listen     # Local webhooks: forwards Stripe events to :8080 and writes the dev secret to .env
npm run stripe:webhook    # Create the deployed webhook endpoint (secret → .env.production.local)
```

## Environment

See `.env.example`. Production needs (checked by the deploy script): `DB_*`, `RESEND_API_KEY`, `SMTP_FROM`, `JWT_SECRET`, `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET`, `CRON_SECRET`, `VITE_PUBLIC_SITE_URL`.

### Database cost (TiDB bills per request unit)
- Settings are cached 30 s per instance (`readSettings`); every write calls `forgetSettings()`
- Crons: `/api/cron/booking-reminders` hourly (:30) and `/api/cron/daily` (15:00 UTC). Each exits cheaply when there's nothing to do
