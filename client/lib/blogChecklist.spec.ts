import { describe, expect, it } from "vitest";
import { publishChecklist, readability } from "./blogChecklist";

const base = { title: "Cómo armar tu fondo de emergencia hoy", seo_title: "", excerpt: "Tres pasos para dormir tranquila aunque llegue un gasto inesperado este mes.", seo_description: "", hasCover: true, cover_alt: "Libreta", words: 700 };
const ok = (html: string, over = {}) => Object.fromEntries(publishChecklist({ ...base, body_html: html, ...over }).map((c) => [c.key, c.ok]));

describe("pre-publish checklist", () => {
  it("a complete article passes everything", () => {
    const html = `<h2>Uno</h2><p>Frase corta. Otra frase corta.</p><h2>Dos</h2><figure><img src="a" alt="algo"></figure>`;
    expect(Object.values(ok(html)).every(Boolean)).toBe(true);
  });

  it("flags what's missing (and counts it)", () => {
    const longPara = `<p>${"palabra ".repeat(130)}</p>`;
    const r = publishChecklist({ ...base, hasCover: true, cover_alt: "", title: "Corto", excerpt: "", words: 700, brokenLinks: ["/blog/x"], body_html: `<h2></h2><p><span data-note-id="a">x</span><span data-note-id="a">y</span><span data-note-id="b">z</span></p><img src="a">${longPara}<details><summary></summary></details>` });
    const by = Object.fromEntries(r.map((c) => [c.key, c]));
    expect(by.coverAlt.ok).toBe(false);
    expect(by.title.ok).toBe(false);
    expect(by.excerpt.ok).toBe(false);
    expect(by.imageAlts.params).toEqual({ count: 1 });
    expect(by.structure).toMatchObject({ ok: false, params: { count: 1 } });
    expect(by.emptyHeadings.params).toEqual({ count: 2 });
    expect(by.links).toMatchObject({ ok: false, params: { count: 1, links: "/blog/x" } });
    expect(by.paragraphs.ok).toBe(false);
    expect(by.notes.params).toEqual({ count: 2 });
    expect(ok("<p>x</p>", { hasCover: false }).coverAlt).toBe(true); // no cover → nothing to describe
    expect(ok("<p>x</p>", { words: 100 }).length).toBe(false);
  });

  it("readability: average words per sentence and very long paragraphs", () => {
    expect(readability("<p>Uno dos tres. Cuatro cinco seis siete.</p>")).toEqual({ avgSentence: 4, longParagraphs: 0 });
    expect(readability(`<p>${"a ".repeat(40)}</p>`).avgSentence).toBe(40);
    expect(readability("")).toEqual({ avgSentence: 0, longParagraphs: 0 });
  });
});
