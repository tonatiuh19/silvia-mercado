# silviamercadofinanzas.com

Site and platform for **Silvia Mercado · Finanzas Felices**: book sales (digital, physical, bundle), paid consultation booking with real availability, free-chapter funnel with double opt-in, blog, customer account and admin panel. Spanish (es-MX), prices in MXN.

- **Stack:** React + Vite SPA, Express API in one Vercel serverless function (`api/index.ts`), TiDB Cloud, Resend, Stripe Checkout.
- **Auth:** passwordless (6-digit email code).
- **Docs:** [`AGENTS.md`](AGENTS.md) (rules + commands), [`DESIGN_SYSTEM.md`](DESIGN_SYSTEM.md), [`api/swagger.yaml`](api/swagger.yaml), [`docs/design.md`](docs/design.md) (product brief).

```bash
npm install
cp .env.example .env    # fill in DB / Resend / Stripe, NOTIFY_SANDBOX=true for local QA
npm run db:migrate
npm run dev             # http://localhost:8080
npm test
npm run deploy:prod
```
