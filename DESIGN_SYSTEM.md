# Design System · Silvia Mercado

Update this file in the same change as any visual, brand, email, public-page or flow change.

## Brand

| Token | Value | Use |
|---|---|---|
| `navy` | `hsl(213 91% 25%)` · #0B3A78 | Primary: buttons, headings accents, links |
| `navy-800/900/950` | `213 83% 20%` / `213 76% 15%` / `213 64% 10%` | Gradients, dark sections, footer |
| `navy-tint` / `secondary` | `hsl(213 100% 97%)` | Soft section backgrounds |
| `pink` | `hsl(330 87% 65%)` · #F062A8 | Accent: badges, highlights, CTA on dark |
| `pink-strong` | `hsl(330 92% 60%)` | Hover of pink buttons |
| `pink-tint` | `hsl(330 100% 96%)` | Notices, selected slots, icon chips |
| `pink-ink` | `hsl(330 80% 38%)` | Pink text on white (AA contrast) |
| `destructive` | `hsl(0 72% 45%)` | Errors |

- **Type:** Fraunces (`font-display`) for headings and numbers; Inter for body. Loaded from Google Fonts in `index.html`.
- **Shape:** cards `rounded-3xl`, buttons pill (`rounded-full`), inputs `rounded-2xl`; soft navy shadows (`shadow-navy/5`).
- **Motion:** `Reveal` (fade + 28px rise, once) and gentle floating blobs; `MotionConfig reducedMotion="user"` turns movement off for people who ask for it. The client logo marquee stops under `prefers-reduced-motion`.
- **Photography:** transparent cut-outs of Silvia on navy→pink rounded backdrops (`SilviaPhoto`): `silvia-hero` (home), `silvia-libro` (book), `silvia-blanco` (about), `silvia-rosa` (free chapter), `silvia-oscuro` (spare). OG card: `public/images/og-silvia-mercado.jpg`. Rebuild with `npm run images:build`.
- **Monogram:** "SM" on a navy→pink gradient square (header, portal, emails).
- **Favicon:** white serif "SM" on solid navy (#0B3A78) rounded square with a pink (#F062A8) dot in the corner; solid navy so it stays crisp at 16 px on light and dark tabs. Files in `public/`: `favicon.ico` (16/32/48), `favicon.svg`, `favicon-32.png`, `apple-touch-icon.png` (180), `icon-512.png`, `icon-maskable-512.png` (Android safe zone).

## Components (client/components)

- `site/primitives.tsx` — `btnPrimary` (navy gradient), `btnGhost` (outlined), `btnPink` (on dark), `btnSmall`, `inputClass`, `Field` (label + hint + error with aria wiring), `FormError`, `PageHero`, `Reveal`, `Eyebrow`, `SilviaPhoto`, `Spinner`, `Honeypot`.
- `site/ServiceCards.tsx` — service cards from the catalog API (price always "$X MXN" + "pago único" / "al mes").
- `site/ClientLogos.tsx` — trained-company logos (marquee or grid), grayscale until hover.
- `site/LeadForm.tsx` — email capture for free chapter / newsletter; success state explains the confirmation email.
- `site/Testimonials.tsx` — renders only published, permission-confirmed testimonials; hidden when there are none.
- `wizard/Wizard.tsx` — `Stepper` (labeled pills ≥640px, "Paso N de M" + gradient bar on phones), `WizardCard`, `OptionCard` (radio cards).
- `wizard/SlotPicker.tsx` — two weeks of day chips (7-column grid) + time grid, Mexico City time note.
- `wizard/CheckoutWizard.tsx` — booking + book checkout (see Flows).
- `wizard/PaymentStep.tsx` — embedded Stripe **card Elements** (split number / expiry / CVC iframes styled with Inter + navy, pink focus ring) with a live card preview (brand gradient + holder name), OXXO tab for books (Stripe's slip modal), hold countdown for consultations (turns red under 5 min). Card-network colors on the preview (Visa navy, Mastercard red, Amex blue) and the gold chip are the one place non-token colors are allowed.
- `portal/PortalShell.tsx` — account/admin shell; `PortalPage`, `StatusBadge` (green = done, gray = closed, pink = in progress).
- `portal/AuthCard.tsx` + `OtpCodeInput.tsx` — passwordless sign-in.

## Mobile (groundwork pattern)

- **Public site:** sticky header (logo + "Agendar consulta"); under 900px a **bottom tab bar** (Inicio, Libro, Agendar, Mi cuenta, Más) and a **"Más" bottom sheet** (Sobre mí, Servicios, Empresas, Blog, Capítulo gratis, Contacto + CTA). The WhatsApp button floats above the tab bar.
- **Account / admin:** desktop left rail with grouped sections; under 900px a top bar, a bottom tab bar (4 primary tabs + Más) and the full menu as a bottom sheet. `main` scrolls vertically only.
- **Wizards:** `.wizard-actions` is sticky above the tab bar, one compact row (icon-only back button on phones).
- **Rule:** nothing scrolls sideways at 320/375px (page or containers). `npm run audit:mobile` checks every page and saves screenshots.

## Flows

1. **Consultation booking** (`/agendar`): Servicio → Fecha (real availability, 30-min grid, 24h notice, 60 days ahead) → Tus datos (email code if not signed in; name, last name, phone) → Factura (optional CFDI) → Revisar (terms + optional newsletter) → **Pago** (embedded card form, card only; the slot is held 30 min with a visible countdown; 3-D Secure in Stripe's modal) → `/gracias/compra?orden=` → confirmation email with ICS + video link + manage link. "Cambiar algo" on the Pago step releases the order and slot.
2. **Book checkout** (`/libro/comprar?sku=`): Edición → (Bundle: Fecha) → Tus datos → Envío (physical) → Factura → Revisar → **Pago** (Tarjeta or Efectivo en OXXO tab) → download links (digital) / tracking email when shipped (physical). OXXO: the thank-you page says the order is reserved until the voucher is paid (webhook fulfills it).
2b. **Coupons** (Revisar step): "¿Tienes un cupón?" opens a code field (upper-cased, no spaces) → server preview → Subtotal / Descuento / Total. Notes for the $10 MXN Stripe minimum and VIP "primer mes". A 100% coupon turns the button into "Confirmar pedido gratis" and skips the Pago step (order fulfilled immediately, emails as usual). If the coupon stops being valid before paying (used up / expired) it's dropped with the reason. Admin `/admin/cupones`: % or fixed MXN, scope (todo / libros / consultas / productos), dates (Mexico City days), total uses, once per customer, minimum purchase, active; used coupons can only be deactivated.
3. **Free chapter** (`/capitulo-gratis`, home, blog): email → confirmation email (double opt-in) → `/confirmacion?estado=ok` + chapter email → 3 nurture emails (days 2, 5, 9) → unsubscribe link in every email.
4. **Corporate quote** (`/empresas`): Empresa → Programa (formato, temas, fecha) → Contacto → auto-reply + admin notice.
5. **Manage booking** (`/reserva/:token`): view, join call, reschedule (slot picker) or cancel until 24h before.
6. **Account** (`/cuenta`): resumen (next session), pedidos (downloads, tracking, factura), sesiones (manage), perfil.
7. **Admin** (`/admin`): resumen (KPIs), cupones, pedidos (ship with tracking → email, factura enviada, notas, reembolsado), precios, citas (completar / no asistió / cancelar y avisar), disponibilidad (weekly hours + blocked days), mensajes (contacto + empresas), contactos (CSV export), blog (markdown editor + preview), testimonios, ajustes (WhatsApp, emails, meeting link, book files, socials).

## Emails (api/index.ts → `emailLayout`)

Navy header with the SM monogram and "FINANZAS FELICES", 4px pink rule, white body (Georgia headings, 15px body), pill navy buttons, deep-navy footer with the educational disclaimer and site link. Sender: `Silvia Mercado <SMTP_FROM>`; replies go to the public contact email when set.

| Template | When |
|---|---|
| `otp` | Sign-in / checkout code (subject starts with the code) |
| `lead_confirm` → `free_chapter` | Double opt-in, then the chapter link |
| `nurture_1..3` | Days 2, 5, 9 after confirming (4 errores · Dani vs Carolina · invertir desde $50) |
| `order_confirmation` | Paid (or free-with-coupon) order: items, coupon line, total, downloads, session + ICS, shipping note, invoice note |
| `order_shipped` | Admin marks shipped (carrier + tracking) |
| `booking_reminder` | ~24h before (hourly cron) |
| `booking_rescheduled` / `booking_cancelled` | Self-service or admin change (ICS update / CANCEL) |
| `contact_autoreply` / `corporate_autoreply` | Form received |
| `admin_notice` | New purchase (with CFDI data), message, corporate request, booking change |

## Copy rules

- Spanish (Mexico), informal "tú", warm and practical; feminine forms where the copy addresses the audience ("¿Lista para…?").
- Every price: "$X MXN". Only verifiable numbers (1,000+ personas, 14+ años, CNSG Cédula B, desde $50 MXN).
- No " — " joining sentences; use periods, commas or " · ".
- Footer disclaimer on every page and email: educational content, not a personalized investment recommendation.
