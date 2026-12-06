/**
 * Pre-publish checklist for a blog post (warnings, never blocks). Pure: the editor and its specs share it.
 */
export type ChecklistInput = {
  title: string;
  seo_title: string;
  excerpt: string;
  seo_description: string;
  body_html: string;
  hasCover: boolean;
  cover_alt: string;
  words: number;
  brokenLinks?: string[];
};
export type CheckItem = { key: string; ok: boolean; params?: Record<string, unknown> };

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

/** Average words per sentence over the paragraphs (very rough, good enough to flag walls of text). */
export function readability(html: string): { avgSentence: number; longParagraphs: number } {
  const paras = [...html.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)].map((m) => text(m[1])).filter(Boolean);
  const sentences = paras.flatMap((p) => p.split(/(?<=[.!?…])\s+/)).filter((s) => s.split(" ").length > 1);
  const words = sentences.reduce((n, s) => n + s.split(" ").filter(Boolean).length, 0);
  return { avgSentence: sentences.length ? Math.round(words / sentences.length) : 0, longParagraphs: paras.filter((p) => p.split(" ").length > 120).length };
}

export function publishChecklist(d: ChecklistInput): CheckItem[] {
  const title = (d.seo_title || d.title).trim();
  const desc = (d.seo_description || d.excerpt).trim();
  const imgs = [...d.body_html.matchAll(/<img\b[^>]*>/g)].map((m) => m[0]);
  const missingAlt = imgs.filter((i) => !/\balt="[^"]+"/.test(i)).length;
  const h2 = (d.body_html.match(/<h2[\s>]/g) ?? []).length;
  const emptyHeadings = (d.body_html.match(/<h[23][^>]*>\s*(<br\s*\/?>)?\s*<\/h[23]>/g) ?? []).length + (d.body_html.match(/<summary>\s*<\/summary>/g) ?? []).length;
  const r = readability(d.body_html);
  const notes = new Set([...d.body_html.matchAll(/data-note-id="([^"]*)"/g)].map((m) => m[1])).size;
  return [
    { key: "cover", ok: d.hasCover },
    { key: "coverAlt", ok: !d.hasCover || Boolean(d.cover_alt.trim()) },
    { key: "imageAlts", ok: missingAlt === 0, params: { count: missingAlt } },
    { key: "title", ok: title.length >= 30 && title.length <= 60, params: { count: title.length } },
    { key: "description", ok: desc.length >= 70 && desc.length <= 160, params: { count: desc.length } },
    { key: "excerpt", ok: Boolean(d.excerpt.trim()) },
    { key: "length", ok: d.words >= 300, params: { count: d.words } },
    { key: "structure", ok: d.words < 600 || h2 >= 2, params: { count: h2 } },
    { key: "emptyHeadings", ok: emptyHeadings === 0, params: { count: emptyHeadings } },
    { key: "links", ok: !(d.brokenLinks ?? []).length, params: { count: (d.brokenLinks ?? []).length, links: (d.brokenLinks ?? []).join(", ") } },
    { key: "sentences", ok: r.avgSentence <= 25, params: { count: r.avgSentence } },
    { key: "paragraphs", ok: r.longParagraphs === 0, params: { count: r.longParagraphs } },
    { key: "notes", ok: notes === 0, params: { count: notes } },
  ];
}
