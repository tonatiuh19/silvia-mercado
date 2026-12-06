import { Extension, Mark, Node, mergeAttributes } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";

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

export const CALLOUT_VARIANTS = ["tip", "info", "warning", "important", "example", "takeaways", "learn"] as const;
export type CalloutVariant = (typeof CALLOUT_VARIANTS)[number];

/** Highlighted box: tip / info / warning / important / example, plus "key takeaways" and "what you'll learn". */
export const Callout = Node.create({
  name: "callout",
  group: "block",
  content: "(paragraph|bulletList|orderedList)+",
  defining: true,
  addAttributes() {
    return { variant: { default: "info", parseHTML: (el) => (el as HTMLElement).getAttribute("data-callout") ?? "info" } };
  },
  parseHTML() {
    return [{ tag: "aside.callout" }];
  },
  renderHTML({ node, HTMLAttributes }) {
    const v = (CALLOUT_VARIANTS as readonly string[]).includes(node.attrs.variant) ? node.attrs.variant : "info";
    return ["aside", mergeAttributes(HTMLAttributes, { class: `callout callout-${v}`, "data-callout": v }), 0];
  },
});

/** Numbered step-by-step: <ol class="steps">. */
export const Steps = Node.create({
  name: "steps",
  group: "block list",
  content: "listItem+",
  priority: 60,
  parseHTML() {
    return [{ tag: "ol.steps", priority: 60 }];
  },
  renderHTML() {
    return ["ol", { class: "steps" }, 0];
  },
});

/** FAQ / toggle: native <details> (no JS for readers). Always open while editing. */
export const Details = Node.create({
  name: "details",
  group: "block",
  content: "detailsSummary detailsBody",
  defining: true,
  addAttributes() {
    return { variant: { default: "toggle", parseHTML: (el) => ((el as HTMLElement).classList.contains("faq") ? "faq" : "toggle") } };
  },
  parseHTML() {
    return [{ tag: "details.faq" }, { tag: "details.toggle" }];
  },
  renderHTML({ node }) {
    return ["details", { class: node.attrs.variant === "faq" ? "faq" : "toggle" }, 0];
  },
  // Browsers won't keep the caret inside <summary> while editing: the editor draws plain boxes styled the
  // same; readers get the native <details> (renderHTML).
  addNodeView() {
    return ({ node }) => {
      const dom = document.createElement("div");
      dom.className = `details-edit ${node.attrs.variant === "faq" ? "faq" : "toggle"}`;
      return { dom, contentDOM: dom };
    };
  },
});
export const DetailsSummary = Node.create({
  name: "detailsSummary",
  content: "inline*",
  defining: true,
  parseHTML() {
    return [{ tag: "details > summary" }];
  },
  renderHTML() {
    return ["summary", {}, 0];
  },
  addNodeView() {
    return () => {
      const dom = document.createElement("div");
      dom.className = "summary-edit";
      return { dom, contentDOM: dom };
    };
  },
});
export const DetailsBody = Node.create({
  name: "detailsBody",
  content: "block+",
  defining: true,
  addAttributes() {
    return { kind: { default: "toggle-body", parseHTML: (el) => ((el as HTMLElement).classList.contains("faq-a") ? "faq-a" : "toggle-body") } };
  },
  parseHTML() {
    return [{ tag: "details > div" }];
  },
  renderHTML({ node }) {
    return ["div", { class: node.attrs.kind === "faq-a" ? "faq-a" : "toggle-body" }, 0];
  },
});

/** Two columns (stack on phones). */
export const Columns = Node.create({
  name: "columns",
  group: "block",
  content: "column column",
  defining: true,
  parseHTML() {
    return [{ tag: "div.cols" }];
  },
  renderHTML() {
    return ["div", { class: "cols" }, 0];
  },
});
export const Column = Node.create({
  name: "column",
  content: "block+",
  defining: true,
  isolating: true,
  parseHTML() {
    return [{ tag: "div.col" }];
  },
  renderHTML() {
    return ["div", { class: "col" }, 0];
  },
});

/** Photo grid (2 columns on phones, 3 wider). */
export const Gallery = Node.create({
  name: "gallery",
  group: "block",
  content: "figure+",
  draggable: true,
  parseHTML() {
    return [{ tag: "div.gallery" }];
  },
  renderHTML() {
    return ["div", { class: "gallery" }, 0];
  },
});

/** Centered pink button: <p class="cta-button"><a href>label</a></p>. */
export const ButtonLink = Node.create({
  name: "buttonLink",
  group: "block",
  atom: true,
  draggable: true,
  addAttributes() {
    return { href: { default: "/libro" }, label: { default: "Conoce el libro" } };
  },
  parseHTML() {
    return [{ tag: "p.cta-button", priority: 60, getAttrs: (el) => { const a = (el as HTMLElement).querySelector("a"); return a ? { href: a.getAttribute("href") ?? "/", label: a.textContent ?? "" } : false; } }];
  },
  renderHTML({ node }) {
    return ["p", { class: "cta-button" }, ["a", { href: node.attrs.href }, node.attrs.label]];
  },
});

/** Product / newsletter card: readers get a live card (name, price, button) for that SKU. */
export const ProductCard = Node.create<{ label: (sku: string) => string }>({
  name: "productCard",
  group: "block",
  atom: true,
  draggable: true,
  addOptions() {
    return { label: (sku: string) => sku };
  },
  addAttributes() {
    return { sku: { default: "newsletter", parseHTML: (el) => (el as HTMLElement).getAttribute("data-sku") } };
  },
  parseHTML() {
    return [{ tag: "aside.product-card[data-sku]" }];
  },
  renderHTML({ node }) {
    return ["aside", { class: "product-card", "data-sku": node.attrs.sku }];
  },
  addNodeView() {
    return ({ node }) => {
      const dom = document.createElement("aside");
      dom.className = "product-card";
      dom.setAttribute("data-sku", node.attrs.sku);
      dom.textContent = `🛍 ${this.options.label(node.attrs.sku)}`;
      return { dom };
    };
  },
});

/**
 * Instagram / TikTok / Spotify link → its embed URL (same rules as the API's embedSrc).
 */
export function embedSrcFrom(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(String(raw || "").trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:") return null;
  const host = u.hostname.replace(/^www\./, "");
  const p = u.pathname;
  if (host === "instagram.com") {
    const m = /^\/(p|reel|tv)\/([\w-]{5,40})/.exec(p);
    return m ? `https://www.instagram.com/${m[1] === "tv" ? "p" : m[1]}/${m[2]}/embed` : null;
  }
  if (host === "tiktok.com") {
    const m = /\/(?:video|embed\/v2|embed)\/(\d{8,25})/.exec(p);
    return m ? `https://www.tiktok.com/embed/v2/${m[1]}` : null;
  }
  if (host === "open.spotify.com") {
    const m = /^\/(?:embed\/)?(?:intl-[a-z-]+\/)?(episode|show|track|playlist|album)\/([A-Za-z0-9]{10,40})/.exec(p);
    return m ? `https://open.spotify.com/embed/${m[1]}/${m[2]}` : null;
  }
  return null;
}

export const Embed = Node.create({
  name: "embed",
  group: "block",
  atom: true,
  draggable: true,
  addAttributes() {
    return { src: { default: null }, title: { default: "Contenido incrustado" } };
  },
  parseHTML() {
    return [{ tag: "iframe[src]", getAttrs: (el) => { const src = embedSrcFrom((el as HTMLElement).getAttribute("src") ?? ""); return src ? { src, title: (el as HTMLElement).getAttribute("title") ?? "Contenido incrustado" } : false; } }];
  },
  renderHTML({ node }) {
    return ["iframe", { src: node.attrs.src, title: node.attrs.title, loading: "lazy", allowfullscreen: "true", allow: "encrypted-media; clipboard-write; picture-in-picture" }];
  },
});

/** Internal note on a piece of text (team only; the server strips it from what readers get). */
export const Note = Mark.create({
  name: "note",
  inclusive: false,
  excludes: "",
  addAttributes() {
    return {
      note: { default: "", parseHTML: (el) => (el as HTMLElement).getAttribute("data-note") ?? "" },
      id: { default: "", parseHTML: (el) => (el as HTMLElement).getAttribute("data-note-id") ?? "" },
      by: { default: "", parseHTML: (el) => (el as HTMLElement).getAttribute("data-note-by") ?? "" },
    };
  },
  parseHTML() {
    return [{ tag: "span[data-note]" }];
  },
  renderHTML({ mark }) {
    return ["span", { class: "note", "data-note": mark.attrs.note, "data-note-id": mark.attrs.id, "data-note-by": mark.attrs.by, title: mark.attrs.note }, 0];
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

/**
 * Notion-like Enter inside blocks: in a FAQ / toggle title it jumps to the answer; on an empty last line of
 * a callout or a FAQ / toggle answer it leaves the block (a new paragraph below it).
 */
export const BlockKeys = Extension.create({
  name: "blockKeys",
  addKeyboardShortcuts() {
    return {
      Enter: ({ editor }) => {
        const { state } = editor;
        const { $from, empty } = state.selection;
        if (!empty) return false;
        if ($from.parent.type.name === "detailsSummary") {
          const bodyStart = $from.after() + 2;
          editor.view.dispatch(state.tr.setSelection(TextSelection.near(state.doc.resolve(Math.min(bodyStart, state.doc.content.size)))));
          return true;
        }
        if ($from.parent.type.name !== "paragraph" || $from.parent.content.size) return false;
        const container = $from.node(-1);
        const name = container?.type.name;
        if (name !== "callout" && name !== "detailsBody") return false;
        if ($from.index(-1) !== container.childCount - 1 || container.childCount < 2) return false;
        const outerDepth = name === "callout" ? $from.depth - 1 : $from.depth - 2;
        const after = $from.after(outerDepth);
        const tr = state.tr.delete($from.before(), $from.after());
        const at = tr.mapping.map(after);
        tr.insert(at, state.schema.nodes.paragraph.create());
        tr.setSelection(TextSelection.create(tr.doc, at + 1));
        editor.view.dispatch(tr.scrollIntoView());
        return true;
      },
    };
  },
});
