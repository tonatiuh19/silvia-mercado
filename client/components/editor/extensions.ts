import { Node, mergeAttributes } from "@tiptap/core";

/**
 * Custom nodes for the blog editor. Each renders exactly the HTML the server sanitizer allows
 * (api/index.ts RICH_HTML), so what you see in the editor is what readers get, and saved posts
 * load back unchanged.
 */

/** Image with optional caption: <figure><img …><figcaption>…</figcaption></figure>. */
export const Figure = Node.create({
  name: "figure",
  group: "block",
  atom: true,
  draggable: true,
  addAttributes() {
    return { src: { default: null }, srcset: { default: null }, sizes: { default: "(min-width: 768px) 768px, 100vw" }, width: { default: null }, height: { default: null }, alt: { default: "" }, caption: { default: "" } };
  },
  parseHTML() {
    return [
      {
        tag: "figure",
        getAttrs: (el) => {
          const img = (el as HTMLElement).querySelector("img");
          if (!img) return false;
          return { src: img.getAttribute("src"), srcset: img.getAttribute("srcset"), sizes: img.getAttribute("sizes"), width: img.getAttribute("width"), height: img.getAttribute("height"), alt: img.getAttribute("alt") ?? "", caption: (el as HTMLElement).querySelector("figcaption")?.textContent ?? "" };
        },
      },
      { tag: "img[src]", getAttrs: (el) => ({ src: (el as HTMLElement).getAttribute("src"), alt: (el as HTMLElement).getAttribute("alt") ?? "" }) },
    ];
  },
  renderHTML({ node }) {
    const { caption, ...img } = node.attrs as Record<string, string | null>;
    const attrs = Object.fromEntries(Object.entries(img).filter(([, v]) => v != null && v !== ""));
    return caption ? ["figure", {}, ["img", { ...attrs, alt: img.alt ?? "" }], ["figcaption", {}, caption]] : ["figure", {}, ["img", { ...attrs, alt: img.alt ?? "" }]];
  },
});

/** Highlighted box: tip / info / warning. */
export const Callout = Node.create({
  name: "callout",
  group: "block",
  content: "paragraph+",
  defining: true,
  addAttributes() {
    return { variant: { default: "info", parseHTML: (el) => (el as HTMLElement).getAttribute("data-callout") ?? "info" } };
  },
  parseHTML() {
    return [{ tag: "aside.callout" }];
  },
  renderHTML({ node, HTMLAttributes }) {
    const v = ["tip", "info", "warning"].includes(node.attrs.variant) ? node.attrs.variant : "info";
    return ["aside", mergeAttributes(HTMLAttributes, { class: `callout callout-${v}`, "data-callout": v }), 0];
  },
});

export function youtubeIdFrom(url: string): string | null {
  const s = url.trim();
  if (/^[\w-]{11}$/.test(s)) return s;
  try {
    const u = new URL(s);
    const host = u.hostname.replace(/^www\.|^m\./, "");
    if (host === "youtu.be") return /^\/[\w-]{11}$/.test(u.pathname) ? u.pathname.slice(1) : null;
    if (!["youtube.com", "youtube-nocookie.com"].includes(host)) return null;
    const v = u.searchParams.get("v");
    if (v && /^[\w-]{11}$/.test(v)) return v;
    return /^\/(embed|shorts|live)\/([\w-]{11})/.exec(u.pathname)?.[2] ?? null;
  } catch {
    return null;
  }
}

/** Privacy-friendly YouTube embed (youtube-nocookie; the only iframe the server keeps). */
export const YouTube = Node.create({
  name: "youtube",
  group: "block",
  atom: true,
  draggable: true,
  addAttributes() {
    return { id: { default: null }, title: { default: "Video de YouTube" } };
  },
  parseHTML() {
    return [{ tag: "iframe[src]", getAttrs: (el) => { const id = youtubeIdFrom((el as HTMLElement).getAttribute("src") ?? ""); return id ? { id, title: (el as HTMLElement).getAttribute("title") ?? "Video de YouTube" } : false; } }];
  },
  renderHTML({ node }) {
    return ["iframe", { src: `https://www.youtube-nocookie.com/embed/${node.attrs.id}`, title: node.attrs.title, loading: "lazy", allowfullscreen: "true", allow: "accelerometer; encrypted-media; gyroscope; picture-in-picture" }];
  },
});
