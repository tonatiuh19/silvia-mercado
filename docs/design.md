# Rebuild Prompt: silviamercadofinanzas.com

> Copy everything below the line into your AI builder / give it to your developer.
> Items marked **[CONFIRM]** must be verified with Silvia before launch; do not publish them as-is.

---

## 1. Project summary

Build a production website and lightweight business platform for **Silvia Mercado**, a certified Mexican financial advisor, coach and author of the book **"Finanzas Felices"** (2024), which teaches her **Método F.E.L.I.Z.** The site's goals, in priority order:

1. Get visitors to **book a paid consultation**.
2. **Sell the book** (digital and physical) and its digital bonus products.
3. Capture **leads** (free chapter download, newsletter) for follow-up.
4. Build **trust and authority** (credentials, corporate clients, real testimonials).

- **Domain:** silviamercadofinanzas.com (+ www redirect)
- **Language:** Spanish (Mexico), `lang="es-MX"`. All copy in Spanish, using the informal "tú". English is optional later.
- **Audience:** Mexican adults, mostly women (copy uses feminine forms like "¿Lista para…?" and "Trabajemos juntas"). Many of them live paycheck to paycheck ("de quincena en quincena"), are afraid of investing, and believe you have to be rich to invest.
- **Currency:** all prices are in **MXN**. Always display them as "$X MXN".
- **Tone:** warm, empathetic, practical, first person ("Te ayudo a…"). Firm on myths, never preachy. Core promise: **"ahorrar e invertir SIN ARRIESGAR TU PATRIMONIO."**

## 2. Brand and design system

- **Colors** (from the current site):
  - Navy (primary): `hsl(213 91% 25%)` ≈ #0B3A78. Darker shades are `213 83% 20%`, `213 76% 15%` and `213 64% 10%`; the light tint is `213 100% 97%`.
  - Accent: **pink/magenta** `hsl(330 87% 65%)` ≈ #F062A8, with range `330 92% 60%` to `330 100% 96%`. The token is named "gold" in the code, but the color is pink. Keep the pink, since it's part of the brand.
  - Neutrals: white and slate grays.
- **Typography:** Inter (or a warmer serif for headings, e.g. Playfair Display or Fraunces, paired with Inter for body text).
- **Visual style:** clean and premium. Gradient navy-to-pink accents, rounded cards with soft shadows, subtle scroll-reveal animations (Framer Motion), lucide icons and a 3D-looking book cover mockup.
- **Imagery:** real professional photos of Silvia are **missing** (the old site said "[Foto Profesional Próximamente]"). **[CONFIRM] get a photo shoot.** You also need the real book cover image.
- Mobile-first. Most traffic will come from phones via Instagram and WhatsApp.

## 3. Page content (reuse this copy)

### Home `/`
1. **Hero.** No eyebrow badge (removed). H1: "Toma control de tus **Finanzas** con Silvia Mercado". Subtitle: "Te ayudo a manejar tu dinero para ahorrar e invertir SIN ARRIESGAR TU PATRIMONIO." CTAs: "Agendar una Consulta" and "Obtener mi Libro". Show Silvia's photo.
2. **Stats bar** with only true numbers: "1,000+ personas asesoradas", "14+ años de experiencia", "Certificada CNSG", "Invierte desde $50 MXN".
3. **Corporate trust strip:** "Ha capacitado equipos en" DoTerra · Walmart · SkyAlert · Johnson & Johnson · Ernst & Young · Shell. **[CONFIRM] permission to use logos.**
4. **"Cómo te puedo ayudar"**: three service cards (pricing as in Services) with "Reservar ahora" buttons.
5. **Book teaser:** "Finanzas Felices con el Método F.E.L.I.Z." The F.E.L.I.Z. acronym stands for **Finanzas Estratégicas con Liderazgo, Inteligencia y Zenitud**. Body: "Descubre cómo crear una relación sana con tu dinero… sin arriesgar tu patrimonio, para lograr la libertad que siempre has buscado." Bullets: "Método F.E.L.I.Z. paso a paso", "Ahorrar e invertir desde $50 MXN", "Sin arriesgar tu patrimonio". CTAs: buy, and "Descargar Capítulo Gratis".
6. **Dani vs. Carolina comparison:** "¿Cuál de las dos eres o quieres llegar a ser?"
   - **Dani:** makes budgets and has clear savings goals; is a shareholder in the world's best companies; spends with confidence; has a guaranteed retirement pension.
   - **Carolina:** can't make it to the end of the month; has credit card debt; can't pay for specialized medical care; has worked 15 years without saving; doesn't know how she'll retire.
   - Close: "La diferencia no está en cuánto ganan, sino en cómo administran su dinero." CTA: "Conviértete en Dani".
7. **Testimonials:** real ones only (see section 5).
8. **Lead magnet:** free chapter in exchange for an email.
9. **Final CTA:** "¿Lista para transformar tu futuro financiero?" with booking and book buttons.

### About `/sobre-mi`
- **Hero:** "Coach Financiera Certificada y Autora". Body: "Hola, soy Silvia Mercado. Soy asesora certificada con Cédula B ante la CNSG y autora del libro 'Finanzas Felices'. Te ayudo a manejar tu dinero para ahorrar e invertir SIN ARRIESGAR TU PATRIMONIO." CTAs: "Trabajar conmigo" and "Leer mi historia".
- **Quick facts:** 1,000+ personas asesoradas · Libro publicado 2024 · Certificación CNSG · 6+ empresas capacitadas · Inversión mínima $50 MXN · 14+ años de experiencia.
- **Timeline** **[CONFIRM years]:**
  - 2010: Inicios en servicios financieros
  - 2015: Certificación CNSG (Cédula B, Comisión Nacional de Seguros y Fianzas)
  - 2018: Diplomado en Mercados Financieros e Inversión en Bolsa, Tec de Monterrey
  - 2020: Graduada de la Escuela Dale Carnegie; miembro de Million Dollar Round Table (MDRT)
  - 2022: Presidenta del capítulo C+ de Business Network International (BNI); miembro de Coparmex
  - 2024: Autora de "Finanzas Felices"
- **Specialties:** Asesoría financiera certificada, Planificación de inversiones, Método F.E.L.I.Z., Estructuración financiera, Educación financiera, Capacitación corporativa.
- **Mission quote:** "Mi misión es ayudarte a crear una relación sana con tu dinero a través del método F.E.L.I.Z. Cada estrategia que enseño está respaldada por mi certificación CNSG y años de experiencia real."
- **Values:**
  - Compromiso auténtico
  - Método F.E.L.I.Z. ("relación sana con el dinero sin arriesgar tu patrimonio")
  - Experiencia corporativa
  - Inversión accesible ("Desde $50 MXN puedes ser socia de las mejores empresas del mundo")
- **"Más allá de las finanzas":** her BNI and Coparmex roles, corporate financial-wellness programs, Dale Carnegie and MDRT.
- **Closing CTA:** "Trabajemos juntas para crear la libertad financiera que mereces."

### Book `/libro` (long-form sales page)
1. **Hero:** cover, "Finanzas Felices con el Método F.E.L.I.Z.". Subtitle: "Estructuremos tus finanzas para que puedas ahorrar e invertir a corto, mediano y largo plazo." Buy button and "Capítulo gratis".
2. **The myth:** "Muchas personas piensan que para ahorrar necesitan dinero de sobra…". The point: saving "NO TIENE NADA QUE VER con que te sobre dinero… sino con cómo administras lo que tienes", plus recognizing your **HÁBITOS FINANCIEROS** ("¿A quién no le gusta darse un lujito de vez en cuando?…"). Close: "TODOS PODEMOS AHORRAR E INVERTIR".
3. **The 5 pillars of F.E.L.I.Z.:**
   - **F**inanzas: establece tus bases financieras sólidas
   - **E**stratégicas: planifica tu futuro financiero
   - **L**iderazgo: toma control de tu dinero
   - **I**nteligencia: invierte de manera inteligente
   - **Z**enitud: encuentra paz en tus finanzas
4. **"Después de asesorar a más de 1,000 personas, he notado 4 errores":**
   1. Creer que ahorrar una o dos veces será suficiente
   2. No llevar control de gastos
   3. Abandonar proyectos de ahorro por deseos instantáneos
   4. Creer en inversiones "mágicas"
   Give each one a one-line explanation.
5. **Two objections:**
   - "Tengo miedo de invertir y perderlo todo." Answer: "A mayor riesgo, mayor rendimiento…", which introduces **"tu perfil de inversionista"**.
   - "Para invertir tengo que ser millonario." Answer: in Mexico there are instruments from **$50 MXN** that let you invest in Amazon, Meta, Google, Netflix and more.
6. **Formats and pricing (MXN):**
   
   | Format | Price | Includes |
   |---|---|---|
   | Edición Digital | $29 MXN | PDF, EPUB and MOBI; instant download; lifetime access |
   | Edición Física (**most popular**) | $47 MXN | Hardcover + digital edition, free shipping. The old page said "envío gratis mundial", so confirm shipping coverage |
   | Bundle | $97 MXN ("ahorra $199 MXN") | Physical + digital + 1-hour phone consultation + personalized action plan + priority access |
7. **Bonuses:** Libro de trabajo para construir riqueza, Plantillas para establecer metas, Calculadora de inversión, Acceso a curso de certificación (4 semanas). **[CONFIRM] these exist; if not, remove them.** Bonus values on the old site ($47, $27, $37, $197) were unverified.
8. **About the author:** credentials and corporate clients.
9. **Testimonials and FAQ:** shipping, formats, refunds, invoicing (CFDI).
10. **Final CTA:** buy, or "Agenda tu asesoría personalizada".

### Services `/servicios` and Booking `/agendar`
Show the service cards.

**Pricing (MXN):**

| Service | Duration | Price | Includes |
|---|---|---|---|
| Auditoría Financiera | 30 min | $297 MXN (one-time) | Full financial review, personalized PDF report, action plan |
| Plan de Construcción de Riqueza (**most popular**) | 60 min | $597 MXN (one-time) | Everything in the Audit, plus a custom wealth strategy, investment recommendations and 2 weeks of email support |
| Coaching VIP | Monthly | $1,997 MXN/month | Everything in the Plan, plus monthly 1-on-1 calls, unlimited email support and priority access to new content |

Booking flow: choose service → choose date and time (real availability) → enter name, email, WhatsApp and a short "¿Qué te gustaría lograr?" → pay → confirmation email with a calendar invite and video link (Zoom or Meet). Include reschedule and cancel links.

### Corporate `/empresas` (new)
Financial-wellness workshops for employees. Show past clients, workshop topics, formats (in person or online, talk or multi-session) and a quote-request form (company, contact, number of employees, date, city).

### Blog
Categories: Ahorro, Inversión, Deudas, Retiro, Hábitos. Each post links to the book or a consultation. Add a newsletter signup at the end of every post.

## 4. Features and requirements

- **Real payments** with webhooks, order records, confirmation emails and **CFDI invoicing requests** (an RFC field and a "¿Requieres factura?" checkbox).
- **Physical orders:** collect the shipping address, send a notification to Silvia and support a tracking number.
- **Lead magnet:** form → double opt-in → email with the PDF → nurture sequence.
- **Simple admin:** the Stripe dashboard and Cal.com cover most needs. Optionally add a protected `/admin` page listing orders and leads.
- **SEO:** unique title and meta description per page, Open Graph and Twitter images, `sitemap.xml`, `robots.txt`, canonical URL, schema.org markup (`Person`, `Book` with `Offer`, `Service`, `FAQPage`, `Article`), Spanish slugs and Google Search Console setup.
- **Performance:** Lighthouse 90+ on mobile, optimized images (next/image), no unused heavy libraries.
- **Accessibility:** WCAG AA contrast (check pink on white), keyboard-navigable modals and forms, alt text.
- **Legal:** Aviso de privacidad, terms, refund policy, cookie notice, and a financial disclaimer in the footer: "La información es educativa y no constituye una recomendación de inversión personalizada…".
- **Security:** no card data handled by our code; spam protection on forms (Cloudflare Turnstile); rate limiting; secrets kept in Vercel env vars.

## 5. Audit findings: do NOT carry these over

1. **Fabricated social proof.** "Destacado en Forbes, CNBC, Wall Street Journal, Bloomberg", "50K+ libros vendidos", "2,500+ clientes", "$2.5M+ deuda eliminada" and "4.9/5 (2,847 reseñas)" are placeholders. They contradict the real figure of 1,000+ people. Using fake claims is misleading advertising and risks a PROFECO complaint. **Use only verifiable numbers.**
2. **Fake testimonials.** "Jessica Chen", "Michael Rodriguez", "Emily Thompson" and "David Kim" are template personas with US-style names and stories (e.g. "préstamos estudiantiles"). Replace them with real client testimonials, used with permission (photo, first name, city).
3. **Insecure fake checkout.** The old `CheckoutModal` asked for card number, expiry date and CVV in a homemade form, and the booking modal ended in "Payment integration would be implemented here!". Nothing was ever charged. Use hosted Stripe or Mercado Pago checkout.
4. **Dead pages:** Contacto, Agendar, Servicios and Blog were "coming soon" placeholders, and that template still contained another person's name ("Sarah Mitchell") in English.
5. **Dead links:** 24 `href="#"` links, including every social icon and every footer resource link.
6. **No real contact channel anywhere:** no email, phone number or WhatsApp.
7. **Inconsistent prices**, with no currency shown. The copyright year was hardcoded to 2024.
8. **Zero SEO:** client-only rendering, one `<title>` for the whole site, `lang="en"`, no meta tags or sitemap.
9. **Missing assets:** no photo of Silvia, no real book cover and an empty favicon.
10. **Bloated, outdated dependencies:** three.js, recharts and about 40 unused UI packages, plus high/critical `npm audit` advisories.
11. **Hosting history:** the domain lapsed in 2026 and the site went down. Put the domain on **auto-renew** and keep it under Silvia's own account.

## 6. Definition of done

A real customer can, on a phone: land on the home page, download the free chapter, buy the digital book with a card or OXXO and receive it by email, book and pay for a 60-minute consultation with a calendar invite, and contact Silvia on WhatsApp. All of this works on silviamercadofinanzas.com over HTTPS, each page has proper SEO metadata, and none of the fabricated claims from section 5 remain.
