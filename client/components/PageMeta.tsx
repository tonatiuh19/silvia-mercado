import { Helmet } from "react-helmet-async";
import { useLocation } from "react-router-dom";
import { useAppSelector } from "@/store/hooks";
import { DEFAULT_IMAGE, LANG, LOCALE, OG_SIZE, SITE_NAME, SITE_URL, headTagsFor, safeJson, seoFor, type HeadTag } from "@/seo/pages";

export { SITE_URL };

/** Public site origin (no trailing slash). Never leak localhost into share cards. */
export function getSiteUrl(): string {
  return SITE_URL;
}

type Explicit = {
  /** Full tab / OG title (already translated). */
  title: string;
  description: string;
  canonical?: string;
  image?: string;
  imageAlt?: string;
  ogType?: "website" | "article";
  noIndex?: boolean;
  publishedTime?: string | null;
  modifiedTime?: string | null;
  jsonLd?: object | object[];
};

type Props = { path: string } | Explicit;

const abs = (p: string) => (/^https?:\/\//i.test(p) ? p : `${SITE_URL}${p.startsWith("/") ? p : `/${p}`}`);

function explicitTags(p: Explicit, pathname: string): HeadTag[] {
  const m = (attrs: Record<string, string>): HeadTag => ({ tag: "meta", attrs });
  if (p.noIndex) return [{ tag: "title", text: p.title }, m({ name: "description", content: p.description }), m({ name: "robots", content: "noindex, nofollow" })];
  const url = abs(p.canonical ?? pathname);
  const img = abs(p.image ?? DEFAULT_IMAGE);
  const alt = p.imageAlt ?? p.title;
  const ld = p.jsonLd ? (Array.isArray(p.jsonLd) ? p.jsonLd : [p.jsonLd]) : [];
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
    m({ property: "og:type", content: p.ogType ?? "website" }),
    m({ property: "og:title", content: p.title }),
    m({ property: "og:description", content: p.description }),
    m({ property: "og:url", content: url }),
    m({ property: "og:image", content: img }),
    m({ property: "og:image:secure_url", content: img }),
    ...(p.image && p.image !== DEFAULT_IMAGE ? [] : [m({ property: "og:image:width", content: String(OG_SIZE.width) }), m({ property: "og:image:height", content: String(OG_SIZE.height) })]),
    m({ property: "og:image:alt", content: alt }),
    ...(p.publishedTime ? [m({ property: "article:published_time", content: p.publishedTime })] : []),
    ...(p.modifiedTime ? [m({ property: "article:modified_time", content: p.modifiedTime })] : []),
    ...(p.ogType === "article" ? [m({ property: "article:author", content: `${SITE_URL}/sobre-mi` })] : []),
    m({ name: "twitter:card", content: "summary_large_image" }),
    m({ name: "twitter:title", content: p.title }),
    m({ name: "twitter:description", content: p.description }),
    m({ name: "twitter:image", content: img }),
    m({ name: "twitter:image:alt", content: alt }),
    ...ld.map((j): HeadTag => ({ tag: "jsonld", json: safeJson(j) })),
  ];
}

/**
 * Every route renders exactly one PageMeta.
 *  - Public pages: <PageMeta path="/libro" /> → client/seo/pages.ts (same tags the prerendered HTML ships).
 *  - Private / utility pages: explicit props with noIndex.
 *  - Blog posts: explicit props built from the API's `seo` (the same values its server-rendered HTML uses).
 */
export default function PageMeta(props: Props) {
  const { pathname } = useLocation();
  const data = useAppSelector((s) => s.site.data);
  const tags = "path" in props ? headTagsFor(seoFor(props.path) ?? null, { products: data?.products ?? [], settings: data?.settings ?? null, testimonials: data?.testimonials ?? [] }) : explicitTags(props, pathname);
  return (
    <Helmet prioritizeSeoTags>
      <html lang={LANG} />
      {tags.map((t, i) => {
        if (t.tag === "title") return <title key={i}>{t.text}</title>;
        if (t.tag === "jsonld")
          return (
            <script key={i} type="application/ld+json">
              {t.json}
            </script>
          );
        if (t.tag === "link") return <link key={i} {...t.attrs} />;
        return <meta key={i} {...t.attrs} />;
      })}
    </Helmet>
  );
}
