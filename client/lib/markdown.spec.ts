import { describe, expect, it } from "vitest";
import { renderMarkdown } from "./markdown";

describe("renderMarkdown (blog)", () => {
  it("renders the supported subset", () => {
    const html = renderMarkdown("## Título\n\nTexto con **negrita** y *cursiva*.\n\n- uno\n- dos\n\n1. a\n2. b\n\n> cita\n\n---");
    expect(html).toContain("<h2>Título</h2>");
    expect(html).toContain("<strong>negrita</strong>");
    expect(html).toContain("<em>cursiva</em>");
    expect(html).toContain("<ul>\n<li>uno</li>\n<li>dos</li>\n</ul>");
    expect(html).toContain("<ol>");
    expect(html).toContain("<blockquote>cita</blockquote>");
    expect(html).toContain("<hr />");
  });
  it("escapes HTML and drops unsafe links", () => {
    const html = renderMarkdown('<script>alert(1)</script>\n\n[x](javascript:alert(1)) [ok](https://example.com) [site](/libro) [proto](//evil.com)');
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("javascript:");
    expect(html).toContain('<a href="https://example.com" target="_blank" rel="noopener noreferrer">ok</a>');
    expect(html).toContain('<a href="/libro">site</a>');
    expect(html).not.toContain("//evil.com");
  });
  it("escapes attribute-breaking quotes in link text", () => {
    expect(renderMarkdown('[a" onmouseover="x](https://e.com)')).not.toContain('" onmouseover="');
  });
});

describe("renderMarkdown edge cases", () => {
  it("empty input, unclosed emphasis, list type switches, CRLF", () => {
    expect(renderMarkdown("")).toBe("");
    expect(renderMarkdown("**sin cerrar")).toBe("<p>**sin cerrar</p>");
    expect(renderMarkdown("- a\n1. b")).toBe("<ul>\n<li>a</li>\n</ul>\n<ol>\n<li>b</li>\n</ol>");
    expect(renderMarkdown("uno\r\ndos")).toBe("<p>uno dos</p>");
  });
  it("# (h1) is not produced (the page already has the title)", () => {
    expect(renderMarkdown("# Hola")).toBe("<p># Hola</p>");
  });
  it("data: and mailto-less schemes are dropped", () => {
    expect(renderMarkdown("[x](data:text/html,<script>)")).not.toContain("href");
    expect(renderMarkdown("[x](http://insecure.com)")).not.toContain("href");
  });
});
