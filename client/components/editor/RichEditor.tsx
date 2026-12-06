import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import CharacterCount from "@tiptap/extension-character-count";
import { TableKit } from "@tiptap/extension-table";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";
import { DOMSerializer } from "@tiptap/pm/model";
import { useTranslation } from "react-i18next";
import {
  ArrowDown, ArrowUp, BadgeCheck, Bold, BookOpen, ChevronDown, Columns2, Copy, FileQuestion, GalleryHorizontal, GraduationCap, GripVertical, Heading2, Heading3, ImagePlus, Info, Italic, Lightbulb, Link2, List, ListChecks, ListOrdered, Mail,
  MessageSquarePlus, Minus, MousePointerClick, Music2, OctagonAlert, Plus, Quote, Redo2, ShoppingBag, Sparkles, Strikethrough, Table as TableIcon, Trash2, TriangleAlert, Type, Underline as UnderlineIcon, Undo2, Youtube, type LucideIcon,
} from "lucide-react";
import type { MediaImage } from "@shared/api";
import { cn } from "@/lib/cn";
import { BlockKeys, ButtonLink, Callout, Column, Columns, Details, DetailsBody, DetailsSummary, Embed, Figure, Gallery, Note, ProductCard, Steps, YouTube, embedSrcFrom, youtubeIdFrom, type CalloutVariant } from "./extensions";

/**
 * Notion-style blog editor (TipTap). Output is HTML the server sanitizes (api/index.ts RICH_HTML).
 *  - No fixed toolbar: "/" (or the "+" next to any block) opens the block menu; selecting text shows a
 *    formatting bubble; the ⋮⋮ handle moves (drag or menu), duplicates, converts or deletes a block.
 *  - Blocks: headings, lists, steps, quotes, callouts (tip / info / warning / important / example),
 *    key takeaways, "what you'll learn", FAQ (also FAQPage data for Google), toggles, two columns,
 *    image + gallery, button, product / newsletter cards, table, YouTube / Instagram / TikTok / Spotify.
 *  - Internal notes on text (team only: never published).
 *  - Images: upload, paste or drop → optimized by the API → <figure>. Alt text is always asked first.
 */
export type UploadImage = (file: File, alt: string) => Promise<MediaImage>;
export type EditorProduct = { sku: string; name: string };

type Group = "basic" | "highlight" | "interactive" | "layout" | "media" | "sell";
type Cmd = { key: string; group: Group; label: string; hint?: string; icon: LucideIcon; run: (e: Editor) => void };
type Form = null | "link" | "youtube" | "embed" | "button" | "note";

const GROUPS: Group[] = ["basic", "highlight", "interactive", "layout", "media", "sell"];
const emptyPara = { type: "paragraph" };
const listOf = (type: string) => ({ type, content: [{ type: "listItem", content: [emptyPara] }] });

export function RichEditor({
  value,
  onChange,
  onUpload,
  placeholder,
  onReady,
  products = [],
  noteAuthor = "",
}: {
  value: string;
  onChange: (html: string, words: number) => void;
  onUpload: UploadImage;
  placeholder?: string;
  onReady?: (editor: Editor) => void;
  products?: EditorProduct[];
  noteAuthor?: string;
}) {
  const { t } = useTranslation();
  const fileRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  /** Images waiting for their description (one dialog at a time); gallery images are inserted together. */
  const [queue, setQueue] = useState<{ files: File[]; target: "inline" | "gallery"; done: Array<Record<string, unknown>> } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [form, setForm] = useState<Form>(null);
  const [slash, setSlash] = useState<{ query: string; top: number; left: number; index: number } | null>(null);
  const [handle, setHandle] = useState<{ pos: number; top: number } | null>(null);
  const [blockMenu, setBlockMenu] = useState(false);
  /** What the editor last reported upward: echoes of it must never be written back into the editor. */
  const emitted = useRef(value);
  const labels = useRef<(sku: string) => string>((sku) => sku);
  labels.current = (sku) => (sku === "newsletter" ? t("editor.newsletterCard") : products.find((p) => p.sku === sku)?.name ?? sku);

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3] },
        codeBlock: false,
        link: { openOnClick: false, autolink: true, defaultProtocol: "https", HTMLAttributes: { rel: null, target: null } },
      }),
      Placeholder.configure({ includeChildren: true, placeholder: ({ node }) => (node.type.name === "heading" ? t("editor.headingPlaceholder") : node.type.name === "detailsSummary" ? t("editor.summaryPlaceholder") : placeholder ?? t("editor.placeholder")) }),
      CharacterCount,
      TableKit.configure({ table: { resizable: false } }),
      Figure,
      Callout,
      Steps,
      Details,
      DetailsSummary,
      DetailsBody,
      Columns,
      Column,
      Gallery,
      ButtonLink,
      ProductCard.configure({ label: (sku: string) => labels.current(sku) }),
      YouTube,
      Embed,
      Note,
      BlockKeys,
    ],
    content: value,
    editorProps: {
      attributes: { class: "prose-article min-h-[24rem] outline-none", "aria-label": t("editor.ariaLabel"), role: "textbox", "aria-multiline": "true" },
      handlePaste: (_view, event) => {
        const files = [...(event.clipboardData?.files ?? [])].filter((f) => f.type.startsWith("image/"));
        if (!files.length) return false;
        setQueue({ files, target: "inline", done: [] });
        return true;
      },
      handleDrop: (_view, event) => {
        const files = [...((event as DragEvent).dataTransfer?.files ?? [])].filter((f) => f.type.startsWith("image/"));
        if (!files.length) return false;
        event.preventDefault();
        setQueue({ files, target: files.length > 1 ? "gallery" : "inline", done: [] });
        return true;
      },
    },
    onCreate: ({ editor: e }) => onReady?.(e),
    onUpdate: ({ editor: e }) => {
      emitted.current = e.getHTML();
      onChange(emitted.current, e.storage.characterCount.words());
      updateSlash(e);
    },
    onSelectionUpdate: ({ editor: e }) => updateSlash(e),
  });

  // Only content that comes from OUTSIDE (another post, a restored version, a recovered backup) replaces the
  // editor's. The parent's copy runs a keystroke behind while typing; writing that echo back used to wipe
  // text whenever focus was elsewhere (image dialog, background window).
  useEffect(() => {
    if (!editor || value === emitted.current || value === editor.getHTML()) return;
    emitted.current = value;
    editor.commands.setContent(value, { emitUpdate: false });
  }, [editor, value]);

  /**
   * Put a block where the cursor is: an empty line is replaced in place, otherwise it goes below the
   * current block. Then the cursor goes to the block's first text field (`depth` levels in) or, for
   * blocks without text (cards, buttons, embeds), to a fresh line under it.
   */
  const place = (content: Record<string, unknown>, depth: number | "after") => (e: Editor) => {
    const { state } = e;
    const { $from } = state.selection;
    const node = state.schema.nodeFromJSON(content);
    const extra = depth === "after" ? [state.schema.nodes.paragraph.create()] : [];
    // The nearest container that accepts this block (e.g. a FAQ typed on the last line of a callout goes after the callout).
    let d = $from.depth - 1;
    while (d > 0 && !$from.node(d).canReplaceWith($from.index(d), $from.index(d) + 1, node.type)) d--;
    const emptyLine = $from.parent.type.name === "paragraph" && $from.parent.content.size === 0;
    const tr = state.tr;
    let at: number;
    if (emptyLine && d === $from.depth - 1) {
      at = $from.before();
      tr.replaceWith(at, $from.after(), [node, ...extra]);
    } else {
      const after = $from.after(d + 1);
      if (emptyLine && $from.node(-1).childCount > 1) tr.delete($from.before(), $from.after());
      at = tr.mapping.map(after);
      tr.insert(at, [node, ...extra]);
    }
    const target = depth === "after" ? at + node.nodeSize + 1 : at + depth;
    tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(target, tr.doc.content.size))));
    e.view.dispatch(tr.scrollIntoView());
    e.commands.focus();
  };
  const insert = (content: Record<string, unknown>) => place(content, "after");
  const insertAt = (content: Record<string, unknown>, depth: number) => place(content, depth);
  const callout = (variant: CalloutVariant) => (e: Editor) => (e.isActive("callout") ? e.chain().focus().updateAttributes("callout", { variant }).run() : e.chain().focus().wrapIn("callout", { variant }).run());
  const boxed = (variant: CalloutVariant) => insertAt({ type: "callout", attrs: { variant }, content: [listOf("bulletList")] }, 4);
  const details = (variant: "faq" | "toggle") => insertAt({ type: "details", attrs: { variant }, content: [{ type: "detailsSummary" }, { type: "detailsBody", attrs: { kind: variant === "faq" ? "faq-a" : "toggle-body" }, content: [emptyPara] }] }, 2);

  const commands: Cmd[] = useMemo(
    () => [
      { key: "text", group: "basic", label: t("editor.text"), icon: Type, run: (e) => e.chain().focus().setParagraph().run() },
      { key: "h2", group: "basic", label: t("editor.h2"), hint: "##", icon: Heading2, run: (e) => e.chain().focus().toggleHeading({ level: 2 }).run() },
      { key: "h3", group: "basic", label: t("editor.h3"), hint: "###", icon: Heading3, run: (e) => e.chain().focus().toggleHeading({ level: 3 }).run() },
      { key: "list", group: "basic", label: t("editor.bulletList"), hint: "-", icon: List, run: (e) => e.chain().focus().toggleBulletList().run() },
      { key: "olist", group: "basic", label: t("editor.orderedList"), hint: "1.", icon: ListOrdered, run: (e) => e.chain().focus().toggleOrderedList().run() },
      { key: "steps", group: "basic", label: t("editor.steps"), icon: ListChecks, run: insertAt(listOf("steps"), 3) },
      { key: "quote", group: "basic", label: t("editor.quote"), hint: ">", icon: Quote, run: (e) => e.chain().focus().toggleBlockquote().run() },
      { key: "hr", group: "basic", label: t("editor.divider"), hint: "---", icon: Minus, run: (e) => e.chain().focus().setHorizontalRule().run() },
      { key: "tip", group: "highlight", label: t("editor.callouts.tip"), icon: Lightbulb, run: callout("tip") },
      { key: "info", group: "highlight", label: t("editor.callouts.info"), icon: Info, run: callout("info") },
      { key: "warning", group: "highlight", label: t("editor.callouts.warning"), icon: TriangleAlert, run: callout("warning") },
      { key: "important", group: "highlight", label: t("editor.callouts.important"), icon: OctagonAlert, run: callout("important") },
      { key: "example", group: "highlight", label: t("editor.callouts.example"), icon: Sparkles, run: callout("example") },
      { key: "takeaways", group: "highlight", label: t("editor.callouts.takeaways"), icon: BadgeCheck, run: boxed("takeaways") },
      { key: "learn", group: "highlight", label: t("editor.callouts.learn"), icon: GraduationCap, run: boxed("learn") },
      { key: "faq", group: "interactive", label: t("editor.faq"), icon: FileQuestion, run: details("faq") },
      { key: "toggle", group: "interactive", label: t("editor.toggle"), icon: ChevronDown, run: details("toggle") },
      { key: "cols", group: "layout", label: t("editor.columns"), icon: Columns2, run: insertAt({ type: "columns", content: [{ type: "column", content: [emptyPara] }, { type: "column", content: [emptyPara] }] }, 3) },
      { key: "button", group: "layout", label: t("editor.button"), icon: MousePointerClick, run: () => setForm("button") },
      { key: "table", group: "layout", label: t("editor.table"), icon: TableIcon, run: (e) => e.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
      { key: "image", group: "media", label: t("editor.image"), icon: ImagePlus, run: () => fileRef.current?.click() },
      { key: "gallery", group: "media", label: t("editor.gallery"), icon: GalleryHorizontal, run: () => galleryRef.current?.click() },
      { key: "youtube", group: "media", label: t("editor.youtube"), icon: Youtube, run: () => setForm("youtube") },
      { key: "embed", group: "media", label: t("editor.embed"), icon: Music2, run: () => setForm("embed") },
      ...products.map((p): Cmd => ({ key: `card-${p.sku}`, group: "sell", label: t("editor.productCard", { name: p.name }), icon: p.sku.startsWith("book") ? BookOpen : ShoppingBag, run: insert({ type: "productCard", attrs: { sku: p.sku } }) })),
      { key: "card-newsletter", group: "sell", label: t("editor.newsletterCard"), icon: Mail, run: insert({ type: "productCard", attrs: { sku: "newsletter" } }) },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [t, products],
  );

  function updateSlash(e: Editor) {
    const { $from, empty } = e.state.selection;
    const text = $from.parent.textContent;
    if (!empty || $from.parent.type.name !== "paragraph" || !/^\/[^/\n]{0,40}$/.test(text)) return setSlash(null);
    const coords = e.view.coordsAtPos($from.pos);
    const box = wrapRef.current?.getBoundingClientRect() ?? e.view.dom.getBoundingClientRect();
    const q = text.slice(1).toLowerCase();
    setSlash((s) => ({ query: q, top: coords.bottom - box.top + 6, left: Math.max(0, coords.left - box.left), index: s?.query === q ? s.index : 0 }));
  }
  const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const matches = slash ? commands.filter((c) => norm(c.label).includes(norm(slash.query)) || c.key.startsWith(slash.query)) : [];
  const runSlash = useCallback(
    (c: Cmd) => {
      if (!editor) return;
      const { $from } = editor.state.selection;
      editor.chain().focus().deleteRange({ from: $from.start(), to: $from.end() }).run();
      setSlash(null);
      c.run(editor);
    },
    [editor],
  );
  useEffect(() => {
    if (!slash || !editor) return;
    const onKey = (ev: KeyboardEvent) => {
      if (!matches.length) return;
      if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
        ev.preventDefault();
        setSlash((s) => (s ? { ...s, index: (s.index + (ev.key === "ArrowDown" ? 1 : matches.length - 1)) % matches.length } : s));
      } else if (ev.key === "Enter") {
        ev.preventDefault();
        runSlash(matches[slash.index] ?? matches[0]);
      } else if (ev.key === "Escape") setSlash(null);
    };
    editor.view.dom.addEventListener("keydown", onKey, true);
    return () => editor.view.dom.removeEventListener("keydown", onKey, true);
  }, [slash, editor, matches, runSlash]);
  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: "nearest" });
  }, [slash?.index]);

  // ── Block handle (hover a block: "+" adds below, ⋮⋮ drags / opens its menu) ──
  const blockIndex = (pos: number) => {
    let idx = -1;
    editor?.state.doc.forEach((_n, offset, i) => {
      if (offset === pos) idx = i;
    });
    return idx;
  };
  function trackHandle(ev: React.MouseEvent) {
    if (!editor || blockMenu) return;
    const wrap = wrapRef.current;
    if (!wrap) return;
    const kids = [...editor.view.dom.children] as HTMLElement[];
    const wrapTop = wrap.getBoundingClientRect().top;
    let pos = 0;
    for (let i = 0; i < kids.length && i < editor.state.doc.childCount; i++) {
      const r = kids[i].getBoundingClientRect();
      if (ev.clientY >= r.top - 6 && ev.clientY <= r.bottom + 6) return setHandle({ pos, top: r.top - wrapTop });
      pos += editor.state.doc.child(i).nodeSize;
    }
  }
  /** New empty block with "/" after the block at `pos` → the slash menu opens there. */
  function addBelow(pos: number | null) {
    if (!editor) return;
    const node = pos == null ? null : editor.state.doc.nodeAt(pos);
    const at = node && pos != null ? pos + node.nodeSize : editor.state.selection.$from.after(1);
    editor.chain().focus().insertContentAt(at, { type: "paragraph", content: [{ type: "text", text: "/" }] }).setTextSelection(at + 2).run();
    updateSlash(editor);
  }
  function moveBlock(pos: number, dir: -1 | 1) {
    if (!editor) return;
    const { doc, tr } = editor.state;
    const node = doc.nodeAt(pos);
    const i = blockIndex(pos);
    if (!node || i < 0) return;
    if (dir === -1 && i > 0) {
      const prev = doc.child(i - 1);
      tr.delete(pos, pos + node.nodeSize).insert(pos - prev.nodeSize, node);
      editor.view.dispatch(tr);
      setHandle(null);
    } else if (dir === 1 && i < doc.childCount - 1) {
      const next = doc.child(i + 1);
      tr.delete(pos, pos + node.nodeSize).insert(pos + next.nodeSize, node);
      editor.view.dispatch(tr);
      setHandle(null);
    }
  }
  function duplicateBlock(pos: number) {
    if (!editor) return;
    const node = editor.state.doc.nodeAt(pos);
    if (node) editor.view.dispatch(editor.state.tr.insert(pos + node.nodeSize, node.copy(node.content)));
  }
  function deleteBlock(pos: number) {
    if (!editor) return;
    const { doc, tr, schema } = editor.state;
    const node = doc.nodeAt(pos);
    if (!node) return;
    if (doc.childCount === 1) tr.replaceWith(pos, pos + node.nodeSize, schema.nodes.paragraph.create());
    else tr.delete(pos, pos + node.nodeSize);
    editor.view.dispatch(tr);
    setHandle(null);
  }
  function turnInto(pos: number, kind: "text" | "h2" | "h3" | "quote" | "list" | "tip") {
    if (!editor) return;
    const node = editor.state.doc.nodeAt(pos);
    if (!node) return;
    const c = editor.chain().focus().setTextSelection(pos + 1);
    if (kind === "text") c.setParagraph().run();
    else if (kind === "h2") c.setHeading({ level: 2 }).run();
    else if (kind === "h3") c.setHeading({ level: 3 }).run();
    else if (kind === "quote") c.toggleBlockquote().run();
    else if (kind === "list") c.toggleBulletList().run();
    else c.wrapIn("callout", { variant: "tip" }).run();
  }
  function startDrag(ev: React.DragEvent, pos: number) {
    if (!editor) return;
    const view = editor.view;
    const sel = NodeSelection.create(view.state.doc, pos);
    view.dispatch(view.state.tr.setSelection(sel));
    const slice = sel.content();
    const box = document.createElement("div");
    box.appendChild(DOMSerializer.fromSchema(view.state.schema).serializeFragment(slice.content));
    ev.dataTransfer.clearData();
    ev.dataTransfer.setData("text/html", box.innerHTML);
    ev.dataTransfer.setData("text/plain", box.textContent ?? "");
    ev.dataTransfer.effectAllowed = "copyMove";
    const dom = view.nodeDOM(pos);
    if (dom instanceof HTMLElement) ev.dataTransfer.setDragImage(dom, 0, 0);
    (view as unknown as { dragging: unknown }).dragging = { slice, move: true };
  }

  // ── Images ──
  async function confirmImage(alt: string, caption: string) {
    if (!editor || !queue) return;
    const [file, ...rest] = queue.files;
    setUploading(true);
    setUploadError(null);
    try {
      const m = await onUpload(file, alt);
      const fig = { type: "figure", attrs: { src: m.src, srcset: m.srcset, width: m.width, height: m.height, alt, caption } };
      if (queue.target === "inline") editor.chain().focus().insertContent(fig).run();
      const done = queue.target === "gallery" ? [...queue.done, fig] : queue.done;
      if (rest.length) setQueue({ ...queue, files: rest, done });
      else {
        if (queue.target === "gallery" && done.length) editor.chain().focus().insertContent({ type: "gallery", content: done }).run();
        setQueue(null);
      }
    } catch (e) {
      setUploadError(e instanceof Error ? e.message : "errors.imageUpload");
    } finally {
      setUploading(false);
    }
  }
  function skipImage() {
    if (!queue || !editor) return;
    const [, ...rest] = queue.files;
    setUploadError(null);
    if (rest.length) return setQueue({ ...queue, files: rest });
    if (queue.target === "gallery" && queue.done.length) editor.chain().focus().insertContent({ type: "gallery", content: queue.done }).run();
    setQueue(null);
  }

  if (!editor) return <div className="min-h-[24rem] rounded-2xl bg-white" aria-busy />;
  const Mini = ({ on, active, label, icon: Icon, children }: { on: () => void; active?: boolean; label: string; icon?: LucideIcon; children?: ReactNode }) => (
    <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={on} aria-pressed={active} aria-label={label} title={label} className={cn("grid h-8 min-w-8 place-items-center rounded-lg px-1 text-slate-600 transition hover:bg-secondary hover:text-navy", active && "bg-navy text-white hover:bg-navy hover:text-white")}>
      {Icon ? <Icon className="h-4 w-4" /> : children}
    </button>
  );
  const handleNode = handle ? editor.state.doc.nodeAt(handle.pos) : null;
  const handleIdx = handle ? blockIndex(handle.pos) : -1;

  return (
    <div className="relative">
      {/* Slim bar: history, insert, word count. Everything else lives in "/", the block handle and the bubble. */}
      <div className="sticky top-0 z-20 -mx-1 mb-2 flex items-center gap-0.5 rounded-xl bg-white/90 px-1 py-1 backdrop-blur" role="toolbar" aria-label={t("editor.toolbar")}>
        <Mini label={t("editor.undo")} icon={Undo2} on={() => editor.chain().focus().undo().run()} />
        <Mini label={t("editor.redo")} icon={Redo2} on={() => editor.chain().focus().redo().run()} />
        <span className="mx-1 h-5 w-px bg-border" aria-hidden />
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => addBelow(null)} className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-sm font-semibold text-navy hover:bg-secondary">
          <Plus className="h-4 w-4" /> {t("editor.commands")}
        </button>
        <span className="ml-auto pr-2 text-xs text-slate-500" aria-live="polite">
          {uploading ? t("editor.uploading") : t("editor.words", { count: editor.storage.characterCount.words() })}
        </span>
      </div>

      <BubbleMenu editor={editor} style={{ zIndex: 60 }} options={{ placement: "top", flip: true }} shouldShow={({ editor: e, state }) => !state.selection.empty && !(state.selection instanceof NodeSelection) && !e.isActive("figure") && !e.isActive("youtube") && !e.isActive("embed")}>
        <div className="flex items-center gap-0.5 rounded-xl bg-navy-950 p-1 text-white shadow-xl">
          {(
            [
              [t("editor.bold"), Bold, "bold", () => editor.chain().focus().toggleBold().run()],
              [t("editor.italic"), Italic, "italic", () => editor.chain().focus().toggleItalic().run()],
              [t("editor.underline"), UnderlineIcon, "underline", () => editor.chain().focus().toggleUnderline().run()],
              [t("editor.strike"), Strikethrough, "strike", () => editor.chain().focus().toggleStrike().run()],
              [t("editor.link"), Link2, "link", () => setForm("link")],
              [t("editor.h2"), Heading2, "h2", () => editor.chain().focus().toggleHeading({ level: 2 }).run()],
              [t("editor.h3"), Heading3, "h3", () => editor.chain().focus().toggleHeading({ level: 3 }).run()],
              [t("editor.addNote"), MessageSquarePlus, "note", () => setForm("note")],
            ] as Array<[string, LucideIcon, string, () => void]>
          ).map(([label, I, key, on]) => (
            <button key={key} type="button" aria-label={label} title={label} onMouseDown={(e) => e.preventDefault()} onClick={on} className={cn("grid h-8 w-8 place-items-center rounded-lg hover:bg-white/15", (key === "h2" ? editor.isActive("heading", { level: 2 }) : key === "h3" ? editor.isActive("heading", { level: 3 }) : editor.isActive(key)) && "bg-white/20")}>
              <I className="h-4 w-4" />
            </button>
          ))}
        </div>
      </BubbleMenu>

      <div ref={wrapRef} className="relative sm:pl-12" onMouseMove={trackHandle} onMouseLeave={() => !blockMenu && setHandle(null)}>
        {handle && handleNode ? (
          <div className="absolute left-0 z-10 hidden items-center gap-0.5 sm:flex" style={{ top: handle.top + 2 }}>
            <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => addBelow(handle.pos)} aria-label={t("editor.addBelow")} title={t("editor.addBelow")} className="grid h-7 w-5 place-items-center rounded text-slate-400 hover:bg-secondary hover:text-navy">
              <Plus className="h-4 w-4" />
            </button>
            <button
              type="button"
              draggable
              onDragStart={(e) => startDrag(e, handle.pos)}
              onDragEnd={() => setHandle(null)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setBlockMenu((o) => !o)}
              aria-label={t("editor.blockMenu")}
              aria-haspopup="menu"
              aria-expanded={blockMenu}
              title={t("editor.dragHint")}
              className="grid h-7 w-5 cursor-grab place-items-center rounded text-slate-400 hover:bg-secondary hover:text-navy active:cursor-grabbing"
            >
              <GripVertical className="h-4 w-4" />
            </button>
            {blockMenu ? (
              <div role="menu" aria-label={t("editor.blockMenu")} className="absolute left-12 top-0 z-30 w-56 rounded-xl bg-white py-1 text-sm shadow-2xl ring-1 ring-border" onMouseLeave={() => setBlockMenu(false)}>
                {(
                  [
                    [t("editor.moveUp"), ArrowUp, () => moveBlock(handle.pos, -1), handleIdx <= 0],
                    [t("editor.moveDown"), ArrowDown, () => moveBlock(handle.pos, 1), handleIdx >= editor.state.doc.childCount - 1],
                    [t("editor.duplicate"), Copy, () => duplicateBlock(handle.pos), false],
                  ] as Array<[string, LucideIcon, () => void, boolean]>
                ).map(([label, I, run, disabled]) => (
                  <button key={label} type="button" role="menuitem" disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={() => (run(), setBlockMenu(false))} className="flex w-full items-center gap-2 px-3 py-2 text-left text-slate-700 hover:bg-secondary disabled:opacity-40">
                    <I className="h-4 w-4" /> {label}
                  </button>
                ))}
                {handleNode.isTextblock || handleNode.type.name === "bulletList" ? (
                  <>
                    <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">{t("editor.turnInto")}</p>
                    {(["text", "h2", "h3", "quote", "list", "tip"] as const).map((k) => (
                      <button key={k} type="button" role="menuitem" onMouseDown={(e) => e.preventDefault()} onClick={() => (turnInto(handle.pos, k), setBlockMenu(false))} className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-slate-700 hover:bg-secondary">
                        {t(`editor.turn.${k}`)}
                      </button>
                    ))}
                  </>
                ) : null}
                <div className="my-1 h-px bg-border" />
                <button type="button" role="menuitem" onMouseDown={(e) => e.preventDefault()} onClick={() => (deleteBlock(handle.pos), setBlockMenu(false))} className="flex w-full items-center gap-2 px-3 py-2 text-left text-destructive hover:bg-destructive/10">
                  <Trash2 className="h-4 w-4" /> {t("common.delete")}
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
        <EditorContent editor={editor} />

        {slash && matches.length ? (
          <ul ref={listRef} role="listbox" aria-label={t("editor.commands")} className="absolute z-30 max-h-80 w-72 overflow-y-auto rounded-xl bg-white py-1 shadow-2xl ring-1 ring-border" style={{ top: slash.top, left: Math.min(slash.left, Math.max(0, (wrapRef.current?.clientWidth ?? 600) - 290)) }}>
            {GROUPS.map((g) => {
              const items = matches.filter((c) => c.group === g);
              if (!items.length) return null;
              return (
                <li key={g} role="presentation">
                  <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">{t(`editor.groups.${g}`)}</p>
                  <ul role="presentation">
                    {items.map((c) => {
                      const i = matches.indexOf(c);
                      return (
                        <li key={c.key} role="option" aria-selected={i === slash.index}>
                          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => runSlash(c)} className={cn("flex w-full items-center gap-3 px-3 py-2 text-left text-sm", i === slash.index ? "bg-navy-tint text-navy-950" : "text-slate-700 hover:bg-secondary")}>
                            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-white ring-1 ring-border">
                              <c.icon className="h-4 w-4 text-navy" />
                            </span>
                            <span className="flex-1">{c.label}</span>
                            {c.hint ? <span className="font-mono text-xs text-slate-400">{c.hint}</span> : null}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>

      {form === "link" ? <LinkForm editor={editor} onClose={() => setForm(null)} /> : null}
      {form === "youtube" || form === "embed" ? <MediaForm editor={editor} kind={form} onClose={() => setForm(null)} /> : null}
      {form === "button" ? <ButtonForm editor={editor} onClose={() => setForm(null)} /> : null}
      {form === "note" ? <NoteForm editor={editor} author={noteAuthor} onClose={() => setForm(null)} /> : null}
      {queue?.files[0] ? (
        <AltDialog key={`${queue.files.length}-${queue.files[0].name}`} file={queue.files[0]} remaining={queue.files.length} busy={uploading} error={uploadError} onCancel={skipImage} onConfirm={(alt, caption) => void confirmImage(alt, caption)} />
      ) : null}
      {!queue && uploadError ? (
        <p role="alert" className="border-t border-border px-4 py-2 text-sm text-destructive">
          {t(uploadError)}
        </p>
      ) : null}

      <input
        ref={fileRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) setQueue({ files: [f], target: "inline", done: [] });
          e.target.value = "";
        }}
      />
      <input
        ref={galleryRef}
        type="file"
        multiple
        aria-label={t("editor.gallery")}
        accept="image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif"
        className="hidden"
        onChange={(e) => {
          const files = [...(e.target.files ?? [])].slice(0, 12);
          if (files.length) setQueue({ files, target: "gallery", done: [] });
          e.target.value = "";
        }}
      />
    </div>
  );
}

const card = "absolute inset-x-3 top-12 z-30 rounded-2xl bg-white p-3 shadow-2xl ring-1 ring-border";
const field = "min-h-10 flex-1 rounded-xl border border-border px-3 text-sm outline-none focus:border-pink";
const onKeys = (apply: () => void, close: () => void) => (e: React.KeyboardEvent) => (e.key === "Enter" && !e.shiftKey ? (e.preventDefault(), apply()) : e.key === "Escape" ? close() : undefined);
const isHref = (v: string) => v.startsWith("/") || /^https?:\/\/[^\s]+\.[^\s]+/.test(v) || /^mailto:/.test(v);

/** Link editor: internal paths or https URLs; empty removes the link. */
function LinkForm({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const { t } = useTranslation();
  const [href, setHref] = useState<string>(editor.getAttributes("link").href ?? "");
  const [error, setError] = useState(false);
  const apply = () => {
    const v = href.trim();
    if (!v) {
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
      return onClose();
    }
    if (!isHref(v)) return setError(true);
    editor.chain().focus().extendMarkRange("link").setLink({ href: v }).run();
    onClose();
  };
  return (
    <div className={card} role="dialog" aria-label={t("editor.link")}>
      <label className="block text-xs font-semibold text-navy-950" htmlFor="editor-link">
        {t("editor.linkLabel")}
      </label>
      <div className="mt-1.5 flex gap-2">
        <input id="editor-link" autoFocus value={href} onChange={(e) => (setHref(e.target.value), setError(false))} onKeyDown={onKeys(apply, onClose)} placeholder="https://… o /libro" aria-invalid={error} className={field} />
        <button type="button" onClick={apply} className="rounded-xl bg-navy px-4 text-sm font-semibold text-white">
          {t("editor.linkApply")}
        </button>
      </div>
      {error ? <p className="mt-1.5 text-xs text-destructive">{t("editor.linkInvalid")}</p> : <p className="mt-1.5 text-xs text-slate-500">{t("editor.linkHint")}</p>}
    </div>
  );
}

/** YouTube (privacy-friendly) or Instagram / TikTok / Spotify link → embed. */
function MediaForm({ editor, kind, onClose }: { editor: Editor; kind: "youtube" | "embed"; onClose: () => void }) {
  const { t } = useTranslation();
  const [url, setUrl] = useState("");
  const [error, setError] = useState(false);
  const apply = () => {
    if (kind === "youtube") {
      const id = youtubeIdFrom(url);
      if (!id) return setError(true);
      editor.chain().focus().insertContent([{ type: "youtube", attrs: { id } }, { type: "paragraph" }]).run();
    } else {
      const src = embedSrcFrom(url);
      if (!src) return setError(true);
      editor.chain().focus().insertContent([{ type: "embed", attrs: { src } }, { type: "paragraph" }]).run();
    }
    onClose();
  };
  return (
    <div className={card} role="dialog" aria-label={kind === "youtube" ? t("editor.youtube") : t("editor.embed")}>
      <label className="block text-xs font-semibold text-navy-950" htmlFor="editor-media">
        {kind === "youtube" ? t("editor.youtubePrompt") : t("editor.embedPrompt")}
      </label>
      <div className="mt-1.5 flex gap-2">
        <input id="editor-media" autoFocus value={url} onChange={(e) => (setUrl(e.target.value), setError(false))} onKeyDown={onKeys(apply, onClose)} placeholder={kind === "youtube" ? "https://youtu.be/…" : "https://open.spotify.com/episode/…"} aria-invalid={error} className={field} />
        <button type="button" onClick={apply} className="rounded-xl bg-navy px-4 text-sm font-semibold text-white">
          {t("editor.insert")}
        </button>
      </div>
      {error ? <p className="mt-1.5 text-xs text-destructive">{kind === "youtube" ? t("editor.youtubeInvalid") : t("editor.embedInvalid")}</p> : null}
    </div>
  );
}

/** Pink call-to-action button (internal page or https link). */
function ButtonForm({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const { t } = useTranslation();
  const [label, setLabel] = useState("");
  const [href, setHref] = useState("/libro");
  const [error, setError] = useState(false);
  const apply = () => {
    if (label.trim().length < 2 || !isHref(href.trim())) return setError(true);
    editor.chain().focus().insertContent([{ type: "buttonLink", attrs: { label: label.trim().slice(0, 60), href: href.trim() } }, { type: "paragraph" }]).run();
    onClose();
  };
  return (
    <div className={card} role="dialog" aria-label={t("editor.button")}>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="text-xs font-semibold text-navy-950">
          {t("editor.buttonLabel")}
          <input autoFocus value={label} maxLength={60} onChange={(e) => (setLabel(e.target.value), setError(false))} onKeyDown={onKeys(apply, onClose)} className={cn(field, "mt-1 w-full")} />
        </label>
        <label className="text-xs font-semibold text-navy-950">
          {t("editor.buttonHref")}
          <input value={href} onChange={(e) => (setHref(e.target.value), setError(false))} onKeyDown={onKeys(apply, onClose)} className={cn(field, "mt-1 w-full")} />
        </label>
      </div>
      <div className="mt-2 flex items-center justify-between gap-2">
        {error ? <p className="text-xs text-destructive">{t("editor.buttonInvalid")}</p> : <span />}
        <button type="button" onClick={apply} className="rounded-xl bg-navy px-4 py-2 text-sm font-semibold text-white">
          {t("editor.insert")}
        </button>
      </div>
    </div>
  );
}

/** Internal note on the selected text (only the team sees it). */
function NoteForm({ editor, author, onClose }: { editor: Editor; author: string; onClose: () => void }) {
  const { t } = useTranslation();
  const [note, setNote] = useState("");
  const apply = () => {
    const v = note.trim().slice(0, 500);
    if (!v) return onClose();
    const id = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID().slice(0, 8) : String(Date.now());
    editor.chain().focus().setMark("note", { note: v, id, by: author }).run();
    onClose();
  };
  return (
    <div className={card} role="dialog" aria-label={t("editor.addNote")}>
      <label className="block text-xs font-semibold text-navy-950" htmlFor="editor-note">
        {t("editor.noteLabel")}
      </label>
      <textarea id="editor-note" autoFocus rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} onKeyDown={onKeys(apply, onClose)} className={cn(field, "mt-1.5 w-full py-2")} />
      <div className="mt-2 flex items-center justify-between gap-2">
        <p className="text-xs text-slate-500">{t("editor.noteHint")}</p>
        <button type="button" onClick={apply} className="rounded-xl bg-navy px-4 py-2 text-sm font-semibold text-white">
          {t("editor.noteSave")}
        </button>
      </div>
    </div>
  );
}

/** Before any image goes in: describe it (required) and optionally caption it. */
function AltDialog({ file, remaining, busy, error, onCancel, onConfirm }: { file: File; remaining: number; busy: boolean; error: string | null; onCancel: () => void; onConfirm: (alt: string, caption: string) => void }) {
  const { t } = useTranslation();
  const [alt, setAlt] = useState("");
  const [caption, setCaption] = useState("");
  const [preview] = useState(() => URL.createObjectURL(file));
  useEffect(() => () => URL.revokeObjectURL(preview), [preview]);
  return (
    <div className="fixed inset-0 z-[70] grid place-items-center bg-navy-950/50 p-4" role="dialog" aria-modal="true" aria-labelledby="alt-title">
      <form
        className="w-full max-w-md space-y-3 rounded-3xl bg-white p-5 shadow-2xl"
        onSubmit={(e) => {
          e.preventDefault();
          if (alt.trim().length >= 3) onConfirm(alt.trim(), caption.trim());
        }}
      >
        <h2 id="alt-title" className="font-display text-xl font-semibold text-navy-950">
          {t("editor.imageTitle")}
        </h2>
        {remaining > 1 ? <p className="text-xs text-slate-500">{t("editor.imagesLeft", { count: remaining })}</p> : null}
        <img src={preview} alt="" className="max-h-48 w-full rounded-2xl bg-secondary object-contain" />
        <label className="block text-sm font-semibold text-navy-950" htmlFor="alt-text">
          {t("editor.altLabel")}
        </label>
        <input id="alt-text" autoFocus required minLength={3} maxLength={200} value={alt} onChange={(e) => setAlt(e.target.value)} placeholder={t("editor.altPlaceholder")} className="min-h-11 w-full rounded-xl border border-border px-3 text-sm outline-none focus:border-pink" />
        <p className="text-xs text-slate-500">{t("editor.altHint")}</p>
        <label className="block text-sm font-semibold text-navy-950" htmlFor="caption-text">
          {t("editor.captionLabel")} <span className="font-normal text-slate-500">({t("common.optional")})</span>
        </label>
        <input id="caption-text" maxLength={200} value={caption} onChange={(e) => setCaption(e.target.value)} className="min-h-11 w-full rounded-xl border border-border px-3 text-sm outline-none focus:border-pink" />
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {t(error)}
          </p>
        ) : null}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onCancel} className="rounded-full px-4 py-2 text-sm font-semibold text-navy">
            {remaining > 1 ? t("editor.skipImage") : t("common.cancel")}
          </button>
          <button type="submit" disabled={busy || alt.trim().length < 3} className="rounded-full bg-navy px-5 py-2 text-sm font-semibold text-white disabled:opacity-50">
            {busy ? t("editor.uploading") : t("editor.insertImage")}
          </button>
        </div>
      </form>
    </div>
  );
}
