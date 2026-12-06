/**
 * Build-time renderer for PUBLIC pages (scripts/prerender.ts). Produces the real HTML crawlers and link
 * previews read; in the browser, client/main.tsx boots the live app over it. Only public pages are listed:
 * account, admin and checkout routes never render here (they're the noindex SPA shell).
 */
import { renderToString } from "react-dom/server";
import { Route, Routes, StaticRouter } from "react-router-dom";
import { Provider } from "react-redux";
import { HelmetProvider } from "react-helmet-async";
import { MotionConfig } from "framer-motion";
import "./i18n";
import { makeStore } from "./store";
import { StaticRenderProvider } from "./lib/staticRender";
import SiteLayout from "./components/site/SiteLayout";
import Index from "./pages/Index";
import SobreMi from "./pages/SobreMi";
import Libro from "./pages/Libro";
import Servicios from "./pages/Servicios";
import Agendar from "./pages/Agendar";
import Empresas from "./pages/Empresas";
import Blog from "./pages/Blog";
import Contacto from "./pages/Contacto";
import CapituloGratis from "./pages/CapituloGratis";
import NotFound from "./pages/NotFound";
import ComingSoon from "./pages/ComingSoon";
import { DEFAULT_IMAGE, SITE_URL as ORIGIN } from "./seo/pages";
import i18n from "./i18n";
import { PrivacyPage, RefundsPage, TermsPage } from "./pages/Legal";
import type { SeoData } from "./seo/pages";
export { SEO_PAGES, headHtml, seoFor, SITE_URL } from "./seo/pages";

export function render(url: string, data: SeoData): string {
  const store = makeStore({
    site: { data: { products: data.products, testimonials: data.testimonials ?? [], settings: { whatsapp_number: "", contact_email: "", social_instagram: "", social_facebook: "", social_linkedin: "", social_youtube: "", social_tiktok: "", ...(data.settings ?? {}) } }, loading: false, error: null, posts: [], postsTotal: 0, postsTags: [], postsLoading: false, postsQuery: null, post: null, related: [], seo: null, redirect: null, postLoading: false, postError: null },
  } as any);
  return renderToString(
    <StaticRenderProvider>
      <Provider store={store}>
        <HelmetProvider context={{}}>
          <MotionConfig reducedMotion="always">
            <StaticRouter location={url}>
              <Routes>
                <Route element={<SiteLayout />}>
                  <Route path="/" element={<Index />} />
                  <Route path="/sobre-mi" element={<SobreMi />} />
                  <Route path="/libro" element={<Libro />} />
                  <Route path="/servicios" element={<Servicios />} />
                  <Route path="/agendar" element={<Agendar />} />
                  <Route path="/empresas" element={<Empresas />} />
                  <Route path="/blog" element={<Blog />} />
                  <Route path="/contacto" element={<Contacto />} />
                  <Route path="/capitulo-gratis" element={<CapituloGratis />} />
                  <Route path="/aviso-de-privacidad" element={<PrivacyPage />} />
                  <Route path="/terminos" element={<TermsPage />} />
                  <Route path="/reembolsos" element={<RefundsPage />} />
                  <Route path="*" element={<NotFound />} />
                </Route>
              </Routes>
            </StaticRouter>
          </MotionConfig>
        </HelmetProvider>
      </Provider>
    </StaticRenderProvider>,
  );
}

/** Teaser page body ("Próximamente", COMING_SOON=true). */
export function renderComingSoon(): string {
  return renderToString(
    <StaticRenderProvider>
      <MotionConfig reducedMotion="always">
        <ComingSoon />
      </MotionConfig>
    </StaticRenderProvider>,
  );
}

/**
 * Teaser <head>: noindex (the API serves it with 503 + Retry-After, so rankings wait for launch) but a
 * full share card, so a link pasted in WhatsApp still looks good. The meta marker tells client/main.tsx
 * to boot the teaser instead of the app.
 */
export function comingSoonHead(): string {
  const t = (k: string) => i18n.t(k);
  const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const title = `${t("comingSoon.title")} · Silvia Mercado`;
  const desc = "Silvia Mercado · Finanzas Felices. Muy pronto.";
  const img = `${ORIGIN}${DEFAULT_IMAGE}`;
  return [
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(desc)}" />`,
    `<meta name="robots" content="noindex, nofollow" />`,
    `<meta name="sm-coming-soon" content="1" />`,
    `<meta name="theme-color" content="#0b1530" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="Silvia Mercado" />`,
    `<meta property="og:locale" content="es_MX" />`,
    `<meta property="og:title" content="${esc(title)}" />`,
    `<meta property="og:description" content="${esc(desc)}" />`,
    `<meta property="og:url" content="${ORIGIN}/" />`,
    `<meta property="og:image" content="${img}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${esc(title)}" />`,
    `<meta name="twitter:description" content="${esc(desc)}" />`,
    `<meta name="twitter:image" content="${img}" />`,
  ].join("\n    ");
}
