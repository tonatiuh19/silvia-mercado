/**
 * SEO source of truth for every PUBLIC page: title, description, share image, breadcrumbs, structured data,
 * sitemap hints. Used three ways with identical output:
 *   1. build time  → scripts/prerender.ts writes real HTML per page (crawlers + WhatsApp/Facebook previews)
 *   2. runtime     → <PageMeta path="…" /> keeps <head> in sync on client-side navigation
 *   3. tests       → client/seo/seo.spec.ts
 * Blog posts are dynamic (DB): the API renders their HTML with the same tag set (api/index.ts → blogHtml).
 * Private routes (/cuenta, /admin, checkout, links from emails) are never listed: they're `noindex`.
 * Copy comes from client/locales/es/translation.json (meta.* and page sections), so it never drifts.
 */
import es from "@/locales/es/translation.json";
import type { Product, PublicSettings, Testimonial } from "@shared/api";

export const SITE_URL = "https://silviamercadofinanzas.com";
export const SITE_NAME = "Silvia Mercado · Finanzas Felices";
export const LOCALE = "es_MX";
export const LANG = "es-MX";
export const DEFAULT_IMAGE = "/images/og-silvia-mercado.jpg";
export const OG_SIZE = { width: 1200, height: 630 };

export type SeoData = { products: Product[]; settings: Partial<PublicSettings> | null; testimonials?: Testimonial[] };

export type SeoPage = {
  path: string;
  title: string;
  description: string;
  image: string;
  imageAlt: string;
  ogType: "website" | "profile" | "book" | "article";
  /** Sitemap hints. */
  priority: number;
  changefreq: "weekly" | "monthly" | "yearly";
  /** Breadcrumb trail after "Inicio" (empty on the home page). */
  crumbs: Array<[string, string]>;
  jsonLd: (data: SeoData) => Record<string, unknown>[];
};

const abs = (p: string) => (/^https?:\/\//.test(p) ? p : `${SITE_URL}${p.startsWith("/") ? p : `/${p}`}`);
const urlOf = (path: string) => (path === "/" ? `${SITE_URL}/` : `${SITE_URL}${path}`);
const ID = { person: `${SITE_URL}/#silvia`, business: `${SITE_URL}/#negocio`, website: `${SITE_URL}/#website`, book: `${SITE_URL}/libro#libro` };
const money = (cents: number) => (cents / 100).toFixed(2);

function sameAs(s: Partial<PublicSettings> | null): string[] {
  if (!s) return [];
  return [s.social_instagram, s.social_facebook, s.social_linkedin, s.social_youtube, s.social_tiktok].filter((x): x is string => Boolean(x && /^https:\/\//.test(x)));
}

/** Silvia, the business and the website: on every page (search engines merge them by @id). */
function coreGraph(d: SeoData): Record<string, unknown>[] {
  const links = sameAs(d.settings);
  const phone = d.settings?.whatsapp_number ? `+${d.settings.whatsapp_number}` : undefined;
  return [
    {
      "@type": "Person",
      "@id": ID.person,
      name: "Silvia Mercado",
      jobTitle: "Coach financiera certificada y autora",
      description: es.about.subtitle,
      image: abs("/images/silvia/silvia-hero-1200.webp"),
      url: urlOf("/sobre-mi"),
      ...(links.length ? { sameAs: links } : {}),
      knowsLanguage: "es",
      knowsAbout: ["Finanzas personales", "Ahorro", "Inversión", "Educación financiera", "Planeación para el retiro", "Método F.E.L.I.Z."],
      hasCredential: [{ "@type": "EducationalOccupationalCredential", name: "Cédula B, Comisión Nacional de Seguros y Fianzas (CNSG)", credentialCategory: "license" }],
      alumniOf: [
        { "@type": "CollegeOrUniversity", name: "Tecnológico de Monterrey" },
        { "@type": "Organization", name: "Dale Carnegie" },
      ],
      memberOf: [
        { "@type": "Organization", name: "Million Dollar Round Table (MDRT)" },
        { "@type": "Organization", name: "Business Network International (BNI)" },
        { "@type": "Organization", name: "Coparmex" },
      ],
      worksFor: { "@id": ID.business },
    },
    {
      "@type": ["ProfessionalService", "FinancialService"],
      "@id": ID.business,
      name: SITE_NAME,
      url: urlOf("/"),
      logo: abs("/icon-512.png"),
      image: abs(DEFAULT_IMAGE),
      description: es.meta.home.description,
      founder: { "@id": ID.person },
      areaServed: { "@type": "Country", name: "México" },
      availableLanguage: "es",
      priceRange: "$$",
      currenciesAccepted: "MXN",
      paymentAccepted: "Tarjeta de crédito, tarjeta de débito, OXXO",
      address: { "@type": "PostalAddress", addressCountry: "MX" },
      ...(d.settings?.contact_email ? { email: d.settings.contact_email } : {}),
      ...(phone ? { telephone: phone } : {}),
      ...(links.length ? { sameAs: links } : {}),
    },
    { "@type": "WebSite", "@id": ID.website, url: urlOf("/"), name: SITE_NAME, inLanguage: LANG, publisher: { "@id": ID.business } },
  ];
}

const offerFor = (p: Product, url: string) => ({
  "@type": "Offer",
  name: p.name,
  price: money(p.price_cents),
  priceCurrency: "MXN",
  availability: p.active ? "https://schema.org/InStock" : "https://schema.org/Discontinued",
  url,
  seller: { "@id": ID.business },
  ...(p.billing === "monthly"
    ? { priceSpecification: { "@type": "UnitPriceSpecification", price: money(p.price_cents), priceCurrency: "MXN", unitCode: "MON", referenceQuantity: { "@type": "QuantitativeValue", value: 1, unitCode: "MON" } } }
    : {}),
});

const faqLd = (items: Array<{ q: string; a: string }>) => ({
  "@type": "FAQPage",
  mainEntity: items.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
});

const page = (p: Omit<SeoPage, "jsonLd"> & { jsonLd?: SeoPage["jsonLd"] }): SeoPage => ({ jsonLd: () => [], ...p });

export const SEO_PAGES: SeoPage[] = [
  page({
    path: "/",
    title: es.meta.home.title,
    description: es.meta.home.description,
    image: "/images/og-silvia-mercado.jpg",
    imageAlt: "Silvia Mercado, coach financiera certificada, autora de Finanzas Felices",
    ogType: "website",
    priority: 1,
    changefreq: "weekly",
    crumbs: [],
    jsonLd: (d) => {
      const reviews = (d.testimonials ?? []).filter((t) => t.published && t.permission_confirmed);
      return reviews.length
        ? [{ "@type": "ItemList", name: es.home.testimonials.title, itemListElement: reviews.map((r, i) => ({ "@type": "ListItem", position: i + 1, item: { "@type": "Review", reviewBody: r.quote, author: { "@type": "Person", name: r.first_name }, itemReviewed: { "@id": ID.business } } })) }]
        : [];
    },
  }),
  page({
    path: "/sobre-mi",
    title: es.meta.about.title,
    description: es.meta.about.description,
    image: "/images/og-sobre-mi.jpg",
    imageAlt: "Retrato de Silvia Mercado",
    ogType: "profile",
    priority: 0.8,
    changefreq: "monthly",
    crumbs: [[es.nav.about, "/sobre-mi"]],
    jsonLd: () => [{ "@type": "ProfilePage", "@id": `${urlOf("/sobre-mi")}#webpage`, url: urlOf("/sobre-mi"), mainEntity: { "@id": ID.person }, inLanguage: LANG }],
  }),
  page({
    path: "/libro",
    title: es.meta.book.title,
    description: es.meta.book.description,
    image: "/images/og-libro.jpg",
    imageAlt: "Silvia Mercado con su libro Finanzas Felices",
    ogType: "book",
    priority: 0.9,
    changefreq: "weekly",
    crumbs: [[es.nav.book, "/libro"]],
    jsonLd: (d) => {
      const books = d.products.filter((p) => p.kind === "book" && p.active);
      return [
        {
          "@type": "Book",
          "@id": ID.book,
          name: "Finanzas Felices",
          alternativeHeadline: es.book.title,
          description: es.book.subtitle,
          author: { "@id": ID.person },
          publisher: { "@id": ID.business },
          inLanguage: LANG,
          datePublished: "2024",
          genre: ["Finanzas personales", "Educación financiera"],
          image: abs("/images/og-libro.jpg"),
          url: urlOf("/libro"),
          ...(books.length ? { offers: books.map((p) => offerFor(p, `${SITE_URL}/libro/comprar?sku=${p.sku}`)) } : {}),
        },
        faqLd(es.book.faq.items),
      ];
    },
  }),
  page({
    path: "/servicios",
    title: es.meta.services.title,
    description: es.meta.services.description,
    image: "/images/og-servicios.jpg",
    imageAlt: "Agenda tu consulta con Silvia Mercado",
    ogType: "website",
    priority: 0.9,
    changefreq: "weekly",
    crumbs: [[es.nav.services, "/servicios"]],
    jsonLd: (d) => {
      const services = d.products.filter((p) => p.kind === "service" && p.active);
      return [
        {
          "@type": "OfferCatalog",
          name: es.services.title,
          itemListElement: services.map((p) => ({
            "@type": "Service",
            name: p.name,
            description: p.features.join(". ") || p.description || p.name,
            serviceType: "Asesoría financiera personal",
            provider: { "@id": ID.business },
            areaServed: { "@type": "Country", name: "México" },
            offers: offerFor(p, `${SITE_URL}/agendar?sku=${p.sku}`),
          })),
        },
      ];
    },
  }),
  page({
    path: "/agendar",
    title: es.meta.booking.title,
    description: es.meta.booking.description,
    image: "/images/og-servicios.jpg",
    imageAlt: "Agenda tu consulta con Silvia Mercado",
    ogType: "website",
    priority: 0.8,
    changefreq: "weekly",
    crumbs: [[es.nav.services, "/servicios"], [es.nav.booking, "/agendar"]],
  }),
  page({
    path: "/empresas",
    title: es.meta.corporate.title,
    description: es.meta.corporate.description,
    image: "/images/og-empresas.jpg",
    imageAlt: "Talleres de bienestar financiero para empresas",
    ogType: "website",
    priority: 0.8,
    changefreq: "monthly",
    crumbs: [[es.nav.corporate, "/empresas"]],
    jsonLd: () => [
      {
        "@type": "Service",
        name: es.corporate.title,
        description: es.corporate.subtitle,
        serviceType: "Capacitación en educación financiera para empresas",
        provider: { "@id": ID.business },
        areaServed: { "@type": "Country", name: "México" },
        audience: { "@type": "BusinessAudience", audienceType: "Empresas y equipos de trabajo" },
        hasOfferCatalog: { "@type": "OfferCatalog", name: es.corporate.formats.title, itemListElement: Object.values(es.corporate.formatItems).map((f) => ({ "@type": "Offer", itemOffered: { "@type": "Service", name: f.title, description: f.text } })) },
      },
    ],
  }),
  page({
    path: "/blog",
    title: es.meta.blog.title,
    description: es.meta.blog.description,
    image: "/images/og-silvia-mercado.jpg",
    imageAlt: "Blog de finanzas personales de Silvia Mercado",
    ogType: "website",
    priority: 0.7,
    changefreq: "weekly",
    crumbs: [[es.nav.blog, "/blog"]],
    jsonLd: () => [{ "@type": "Blog", "@id": `${urlOf("/blog")}#blog`, name: es.blog.title, description: es.blog.subtitle, url: urlOf("/blog"), inLanguage: LANG, author: { "@id": ID.person }, publisher: { "@id": ID.business } }],
  }),
  page({
    path: "/contacto",
    title: es.meta.contact.title,
    description: es.meta.contact.description,
    image: "/images/og-silvia-mercado.jpg",
    imageAlt: "Contacto con Silvia Mercado",
    ogType: "website",
    priority: 0.6,
    changefreq: "yearly",
    crumbs: [[es.nav.contact, "/contacto"]],
    jsonLd: () => [{ "@type": "ContactPage", url: urlOf("/contacto"), about: { "@id": ID.business }, inLanguage: LANG }],
  }),
  page({
    path: "/capitulo-gratis",
    title: es.meta.freeChapter.title,
    description: es.meta.freeChapter.description,
    image: "/images/og-capitulo.jpg",
    imageAlt: "Lee gratis el primer capítulo de Finanzas Felices",
    ogType: "website",
    priority: 0.8,
    changefreq: "monthly",
    crumbs: [[es.nav.book, "/libro"], [es.nav.freeChapter, "/capitulo-gratis"]],
  }),
  page({ path: "/aviso-de-privacidad", title: es.meta.privacy.title, description: es.meta.privacy.description, image: DEFAULT_IMAGE, imageAlt: "Silvia Mercado", ogType: "website", priority: 0.2, changefreq: "yearly", crumbs: [[es.footer.privacy, "/aviso-de-privacidad"]] }),
  page({ path: "/terminos", title: es.meta.terms.title, description: es.meta.terms.description, image: DEFAULT_IMAGE, imageAlt: "Silvia Mercado", ogType: "website", priority: 0.2, changefreq: "yearly", crumbs: [[es.footer.terms, "/terminos"]] }),
  page({ path: "/reembolsos", title: es.meta.refunds.title, description: es.meta.refunds.description, image: DEFAULT_IMAGE, imageAlt: "Silvia Mercado", ogType: "website", priority: 0.2, changefreq: "yearly", crumbs: [[es.footer.refunds, "/reembolsos"]] }),
];

/** Private / utility routes: SPA shell with noindex (vercel.json serves /app.html with X-Robots-Tag). */
export const PRIVATE_PREFIXES = ["/cuenta", "/admin", "/entrar", "/libro/comprar", "/gracias", "/reserva", "/confirmacion"];

export const seoFor = (path: string): SeoPage | undefined => {
  const clean = path.split(/[?#]/)[0].replace(/\/+$/, "") || "/";
  return SEO_PAGES.find((p) => p.path === clean);
};

const breadcrumbLd = (crumbs: Array<[string, string]>) => ({
  "@type": "BreadcrumbList",
  itemListElement: [[es.nav.home, "/"] as [string, string], ...crumbs].map(([name, path], i) => ({ "@type": "ListItem", position: i + 1, name, item: urlOf(path) })),
});

/** Full JSON-LD @graph for a page. */
export function jsonLdFor(p: SeoPage, data: SeoData): Record<string, unknown> {
  const webPage = { "@type": "WebPage", "@id": `${urlOf(p.path)}#webpage`, url: urlOf(p.path), name: p.title, description: p.description, inLanguage: LANG, isPartOf: { "@id": ID.website }, about: { "@id": ID.business }, primaryImageOfPage: { "@type": "ImageObject", url: abs(p.image), ...OG_SIZE } };
  const extra = p.jsonLd(data);
  const hasOwnPage = extra.some((n) => n["@type"] === "ProfilePage" || n["@type"] === "ContactPage");
  return { "@context": "https://schema.org", "@graph": [...coreGraph(data), ...(hasOwnPage ? [] : [webPage]), ...(p.crumbs.length ? [breadcrumbLd(p.crumbs)] : []), ...extra] };
}

export type HeadTag = { tag: "title"; text: string } | { tag: "meta"; attrs: Record<string, string> } | { tag: "link"; attrs: Record<string, string> } | { tag: "jsonld"; json: string };

/** Every <head> tag for a page, as data (rendered to a string at build, to Helmet at runtime). */
export function headTagsFor(p: SeoPage | null, data: SeoData): HeadTag[] {
  if (!p) {
    return [
      { tag: "title", text: SITE_NAME },
      { tag: "meta", attrs: { name: "robots", content: "noindex, nofollow" } },
    ];
  }
  const url = urlOf(p.path);
  const img = abs(p.image);
  const m = (attrs: Record<string, string>): HeadTag => ({ tag: "meta", attrs });
  return [
    { tag: "title", text: p.title },
    m({ name: "description", content: p.description }),
    m({ name: "robots", content: "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1" }),
    m({ name: "author", content: "Silvia Mercado" }),
    { tag: "link", attrs: { rel: "canonical", href: url } },
    { tag: "link", attrs: { rel: "alternate", hreflang: LANG, href: url } },
    { tag: "link", attrs: { rel: "alternate", hreflang: "x-default", href: url } },
    m({ property: "og:site_name", content: SITE_NAME }),
    m({ property: "og:locale", content: LOCALE }),
    m({ property: "og:type", content: p.ogType }),
    m({ property: "og:title", content: p.title }),
    m({ property: "og:description", content: p.description }),
    m({ property: "og:url", content: url }),
    m({ property: "og:image", content: img }),
    m({ property: "og:image:secure_url", content: img }),
    m({ property: "og:image:type", content: "image/jpeg" }),
    m({ property: "og:image:width", content: String(OG_SIZE.width) }),
    m({ property: "og:image:height", content: String(OG_SIZE.height) }),
    m({ property: "og:image:alt", content: p.imageAlt }),
    ...(p.ogType === "profile" ? [m({ property: "profile:first_name", content: "Silvia" }), m({ property: "profile:last_name", content: "Mercado" })] : []),
    ...(p.ogType === "book" ? [m({ property: "book:author", content: urlOf("/sobre-mi") }), m({ property: "book:release_date", content: "2024" })] : []),
    m({ name: "twitter:card", content: "summary_large_image" }),
    m({ name: "twitter:title", content: p.title }),
    m({ name: "twitter:description", content: p.description }),
    m({ name: "twitter:image", content: img }),
    m({ name: "twitter:image:alt", content: p.imageAlt }),
    { tag: "jsonld", json: safeJson(jsonLdFor(p, data)) },
  ];
}

/** JSON for a <script> block: `<`, U+2028/2029 escaped so content can never close the tag. */
export function safeJson(v: unknown): string {
  return JSON.stringify(v).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

const escAttr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escText = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Static HTML for <head> (build time). Every tag carries data-seo so the app swaps them for Helmet on boot. */
export function headHtml(p: SeoPage | null, data: SeoData): string {
  return headTagsFor(p, data)
    .map((t) => {
      if (t.tag === "title") return `<title data-seo>${escText(t.text)}</title>`;
      if (t.tag === "jsonld") return `<script type="application/ld+json" data-seo>${t.json}</script>`;
      const attrs = Object.entries(t.attrs)
        .map(([k, v]) => `${k}="${escAttr(v)}"`)
        .join(" ");
      return `<${t.tag} ${attrs} data-seo />`;
    })
    .join("\n    ");
}
