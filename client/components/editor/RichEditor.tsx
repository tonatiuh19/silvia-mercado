import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import CharacterCount from "@tiptap/extension-character-count";
import { TableKit } from "@tiptap/extension-table";
import { useTranslation } from "react-i18next";
import {
  Bold, Heading2, Heading3, ImagePlus, Italic, Lightbulb, Link2, List, ListOrdered, Minus, Quote, Redo2, Strikethrough, Table as TableIcon, Underline as UnderlineIcon, Undo2, Youtube, type LucideIcon,
} from "lucide-react";
import type { MediaImage } from "@shared/api";
import { cn } from "@/lib/cn";
import { Callout, Figure, YouTube, youtubeIdFrom } from "./extensions";

/**
 * Blog editor (TipTap). Output is HTML the server sanitizes (api/index.ts RICH_HTML).
 *  - Toolbar (sticky), selection bubble (bold / italic / link / headings), "/" command menu.
 *  - Images: upload, paste or drag & drop → optimized + stored by the API → <figure> with caption.
 *    Every image asks for alt text first (accessibility + image SEO; publishing requires it).
 */
export type UploadImage = (file: File, alt: string) => Promise<MediaImage>;

type Cmd = { key: string; label: string; hint: string; icon: LucideIcon; run: (e: Editor) => void };

export function RichEditor({ value, onChange, onUpload, placeholder }: { value: string; onChange: (html: string, words: number) => void; onUpload: UploadImage; placeholder?: string }) {
  const { t } = useTranslation();
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [videoOpen, setVideoOpen] = useState(false);
  const [slash, setSlash] = useState<{ query: string; top: number; left: number; index: number } | null>(null);
  /** What the editor last reported upward: echoes of it must never be written back into the editor. */
  const emitted = useRef(value);

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3] },
        codeBlock: false,
        link: { openOnClick: false, autolink: true, defaultProtocol: "https", HTMLAttributes: { rel: null, target: null } },
      }),
      Placeholder.configure({ placeholder: ({ node }) => (node.type.name === "heading" ? t("editor.headingPlaceholder") : placeholder ?? t("editor.placeholder")) }),
      CharacterCount,
      TableKit.configure({ table: { resizable: false } }),
      Figure,
      Callout,
      YouTube,
    ],
    content: value,
    editorProps: {
      attributes: { class: "prose-article min-h-[24rem] outline-none", "aria-label": t("editor.ariaLabel"), role: "textbox", "aria-multiline": "true" },
      handlePaste: (_view, event) => {
        const file = [...(event.clipboardData?.files ?? [])].find((f) => f.type.startsWith("image/"));
        if (!file) return false;
        setPending(file);
        return true;
      },
      handleDrop: (_view, event) => {
        const file = [...((event as DragEvent).dataTransfer?.files ?? [])].find((f) => f.type.startsWith("image/"));
        if (!file) return false;
        event.preventDefault();
        setPending(file);
        return true;
      },
    },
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

  const commands: Cmd[] = [
    { key: "h2", label: t("editor.h2"), hint: "##", icon: Heading2, run: (e) => e.chain().focus().toggleHeading({ level: 2 }).run() },
    { key: "h3", label: t("editor.h3"), hint: "###", icon: Heading3, run: (e) => e.chain().focus().toggleHeading({ level: 3 }).run() },
    { key: "list", label: t("editor.bulletList"), hint: "-", icon: List, run: (e) => e.chain().focus().toggleBulletList().run() },
    { key: "olist", label: t("editor.orderedList"), hint: "1.", icon: ListOrdered, run: (e) => e.chain().focus().toggleOrderedList().run() },
    { key: "quote", label: t("editor.quote"), hint: ">", icon: Quote, run: (e) => e.chain().focus().toggleBlockquote().run() },
    { key: "callout", label: t("editor.callout"), hint: "", icon: Lightbulb, run: (e) => e.chain().focus().wrapIn("callout", { variant: "tip" }).run() },
    { key: "image", label: t("editor.image"), hint: "", icon: ImagePlus, run: () => fileRef.current?.click() },
    { key: "youtube", label: t("editor.youtube"), hint: "", icon: Youtube, run: (e) => insertYouTube(e) },
    { key: "table", label: t("editor.table"), hint: "", icon: TableIcon, run: (e) => e.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
    { key: "hr", label: t("editor.divider"), hint: "---", icon: Minus, run: (e) => e.chain().focus().setHorizontalRule().run() },
  ];

  function insertYouTube(_e: Editor) {
    setVideoOpen(true);
  }

  // "/" menu: only in an empty-ish paragraph whose text starts with "/".
  function updateSlash(e: Editor) {
    const { $from, empty } = e.state.selection;
    const text = $from.parent.textContent;
    if (!empty || $from.parent.type.name !== "paragraph" || !/^\/[\wáéíóúñ]*$/i.test(text)) return setSlash(null);
    const coords = e.view.coordsAtPos($from.pos);
    const box = e.view.dom.getBoundingClientRect();
    setSlash((s) => ({ query: text.slice(1).toLowerCase(), top: coords.bottom - box.top + 6, left: Math.max(0, coords.left - box.left), index: s?.query === text.slice(1).toLowerCase() ? s.index : 0 }));
  }
  const matches = slash ? commands.filter((c) => c.label.toLowerCase().includes(slash.query) || c.key.startsWith(slash.query)) : [];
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

  async function insertImage(file: File, alt: string, caption: string) {
    if (!editor) return;
    setUploading(true);
    setUploadError(null);
    try {
      const m = await onUpload(file, alt);
      editor.chain().focus().insertContent({ type: "figure", attrs: { src: m.src, srcset: m.srcset, width: m.width, height: m.height, alt, caption } }).run();
      setPending(null);
    } catch (e) {
      setUploadError(e instanceof Error ? e.message : "errors.imageUpload");
    } finally {
      setUploading(false);
    }
  }

  if (!editor) return <div className="min-h-[24rem] rounded-2xl border border-border bg-white" aria-busy />;
  const Btn = ({ on, active, label, icon: Icon, children }: { on: () => void; active?: boolean; label: string; icon?: LucideIcon; children?: ReactNode }) => (
    <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={on} aria-pressed={active} aria-label={label} title={label} className={cn("grid h-9 min-w-9 place-items-center rounded-lg px-1.5 text-navy-950 transition hover:bg-secondary", active && "bg-navy text-white hover:bg-navy")}>
      {Icon ? <Icon className="h-4 w-4" /> : children}
    </button>
  );

  return (
    <div className="relative rounded-2xl border border-border bg-white focus-within:border-pink focus-within:ring-2 focus-within:ring-pink/20">
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-0.5 rounded-t-2xl border-b border-border bg-white/95 p-1.5 backdrop-blur" role="toolbar" aria-label={t("editor.toolbar")}>
        <Btn label={t("editor.undo")} icon={Undo2} on={() => editor.chain().focus().undo().run()} />
        <Btn label={t("editor.redo")} icon={Redo2} on={() => editor.chain().focus().redo().run()} />
        <span className="mx-1 h-5 w-px bg-border" aria-hidden />
        <Btn label={t("editor.h2")} icon={Heading2} active={editor.isActive("heading", { level: 2 })} on={() => editor.chain().focus().toggleHeading({ level: 2 }).run()} />
        <Btn label={t("editor.h3")} icon={Heading3} active={editor.isActive("heading", { level: 3 })} on={() => editor.chain().focus().toggleHeading({ level: 3 }).run()} />
        <Btn label={t("editor.bold")} icon={Bold} active={editor.isActive("bold")} on={() => editor.chain().focus().toggleBold().run()} />
        <Btn label={t("editor.italic")} icon={Italic} active={editor.isActive("italic")} on={() => editor.chain().focus().toggleItalic().run()} />
        <Btn label={t("editor.underline")} icon={UnderlineIcon} active={editor.isActive("underline")} on={() => editor.chain().focus().toggleUnderline().run()} />
        <Btn label={t("editor.strike")} icon={Strikethrough} active={editor.isActive("strike")} on={() => editor.chain().focus().toggleStrike().run()} />
        <Btn label={t("editor.link")} icon={Link2} active={editor.isActive("link")} on={() => setLinkOpen(true)} />
        <span className="mx-1 h-5 w-px bg-border" aria-hidden />
        <Btn label={t("editor.bulletList")} icon={List} active={editor.isActive("bulletList")} on={() => editor.chain().focus().toggleBulletList().run()} />
        <Btn label={t("editor.orderedList")} icon={ListOrdered} active={editor.isActive("orderedList")} on={() => editor.chain().focus().toggleOrderedList().run()} />
        <Btn label={t("editor.quote")} icon={Quote} active={editor.isActive("blockquote")} on={() => editor.chain().focus().toggleBlockquote().run()} />
        <Btn label={t("editor.callout")} icon={Lightbulb} active={editor.isActive("callout")} on={() => (editor.isActive("callout") ? editor.chain().focus().lift("callout").run() : editor.chain().focus().wrapIn("callout", { variant: "tip" }).run())} />
        <span className="mx-1 h-5 w-px bg-border" aria-hidden />
        <Btn label={t("editor.image")} icon={ImagePlus} on={() => fileRef.current?.click()} />
        <Btn label={t("editor.youtube")} icon={Youtube} on={() => insertYouTube(editor)} />
        <Btn label={t("editor.table")} icon={TableIcon} on={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()} />
        <Btn label={t("editor.divider")} icon={Minus} on={() => editor.chain().focus().setHorizontalRule().run()} />
        <span className="ml-auto pr-2 text-xs text-slate-500" aria-live="polite">
          {uploading ? t("editor.uploading") : t("editor.words", { count: editor.storage.characterCount.words() })}
        </span>
      </div>

      <BubbleMenu editor={editor} options={{ placement: "top" }} shouldShow={({ editor: e, state }) => !state.selection.empty && !e.isActive("figure") && !e.isActive("youtube")}>
        <div className="flex items-center gap-0.5 rounded-xl bg-navy-950 p-1 text-white shadow-xl">
          {[
            [t("editor.bold"), Bold, "bold", () => editor.chain().focus().toggleBold().run()],
            [t("editor.italic"), Italic, "italic", () => editor.chain().focus().toggleItalic().run()],
            [t("editor.link"), Link2, "link", () => setLinkOpen(true)],
            [t("editor.h2"), Heading2, "h2", () => editor.chain().focus().toggleHeading({ level: 2 }).run()],
            [t("editor.h3"), Heading3, "h3", () => editor.chain().focus().toggleHeading({ level: 3 }).run()],
          ].map(([label, Icon, key, on]) => {
            const I = Icon as LucideIcon;
            return (
              <button key={key as string} type="button" aria-label={label as string} onMouseDown={(e) => e.preventDefault()} onClick={on as () => void} className="grid h-8 w-8 place-items-center rounded-lg hover:bg-white/15">
                <I className="h-4 w-4" />
              </button>
            );
          })}
        </div>
      </BubbleMenu>

      <div className="px-4 py-5 sm:px-6">
        <EditorContent editor={editor} />
      </div>

      {slash && matches.length ? (
        <ul role="listbox" aria-label={t("editor.commands")} className="absolute z-20 w-64 overflow-hidden rounded-xl bg-white py-1 shadow-2xl ring-1 ring-border" style={{ top: slash.top + 56, left: Math.min(slash.left + 16, 9999) }}>
          {matches.map((c, i) => (
            <li key={c.key} role="option" aria-selected={i === slash.index}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => runSlash(c)} className={cn("flex w-full items-center gap-3 px-3 py-2 text-left text-sm", i === slash.index ? "bg-navy-tint text-navy-950" : "text-slate-700 hover:bg-secondary")}>
                <c.icon className="h-4 w-4 shrink-0 text-navy" /> <span className="flex-1">{c.label}</span>
                {c.hint ? <span className="font-mono text-xs text-slate-400">{c.hint}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {linkOpen ? <LinkForm editor={editor} onClose={() => setLinkOpen(false)} /> : null}
      {videoOpen ? <VideoForm editor={editor} onClose={() => setVideoOpen(false)} /> : null}
      {pending ? <AltDialog file={pending} busy={uploading} error={uploadError} onCancel={() => (setPending(null), setUploadError(null))} onConfirm={(alt, caption) => void insertImage(pending, alt, caption)} /> : null}
      {!pending && uploadError ? (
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
          if (f) setPending(f);
          e.target.value = "";
        }}
      />
    </div>
  );
}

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
    const ok = v.startsWith("/") || /^https?:\/\/[^\s]+\.[^\s]+/.test(v) || /^mailto:/.test(v);
    if (!ok) return setError(true);
    editor.chain().focus().extendMarkRange("link").setLink({ href: v }).run();
    onClose();
  };
  return (
    <div className="absolute inset-x-3 top-14 z-30 rounded-2xl bg-white p-3 shadow-2xl ring-1 ring-border" role="dialog" aria-label={t("editor.link")}>
      <label className="block text-xs font-semibold text-navy-950" htmlFor="editor-link">
        {t("editor.linkLabel")}
      </label>
      <div className="mt-1.5 flex gap-2">
        <input id="editor-link" autoFocus value={href} onChange={(e) => (setHref(e.target.value), setError(false))} onKeyDown={(e) => (e.key === "Enter" ? (e.preventDefault(), apply()) : e.key === "Escape" ? onClose() : undefined)} placeholder="https://… o /libro" aria-invalid={error} className="min-h-10 flex-1 rounded-xl border border-border px-3 text-sm outline-none focus:border-pink" />
        <button type="button" onClick={apply} className="rounded-xl bg-navy px-4 text-sm font-semibold text-white">
          {t("editor.linkApply")}
        </button>
      </div>
      {error ? <p className="mt-1.5 text-xs text-destructive">{t("editor.linkInvalid")}</p> : <p className="mt-1.5 text-xs text-slate-500">{t("editor.linkHint")}</p>}
    </div>
  );
}

/** YouTube link → privacy-friendly embed. */
function VideoForm({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const { t } = useTranslation();
  const [url, setUrl] = useState("");
  const [error, setError] = useState(false);
  const apply = () => {
    const id = youtubeIdFrom(url);
    if (!id) return setError(true);
    editor.chain().focus().insertContent({ type: "youtube", attrs: { id } }).run();
    onClose();
  };
  return (
    <div className="absolute inset-x-3 top-14 z-30 rounded-2xl bg-white p-3 shadow-2xl ring-1 ring-border" role="dialog" aria-label={t("editor.youtube")}>
      <label className="block text-xs font-semibold text-navy-950" htmlFor="editor-video">
        {t("editor.youtubePrompt")}
      </label>
      <div className="mt-1.5 flex gap-2">
        <input id="editor-video" autoFocus value={url} onChange={(e) => (setUrl(e.target.value), setError(false))} onKeyDown={(e) => (e.key === "Enter" ? (e.preventDefault(), apply()) : e.key === "Escape" ? onClose() : undefined)} placeholder="https://youtu.be/…" aria-invalid={error} className="min-h-10 flex-1 rounded-xl border border-border px-3 text-sm outline-none focus:border-pink" />
        <button type="button" onClick={apply} className="rounded-xl bg-navy px-4 text-sm font-semibold text-white">
          {t("editor.insert")}
        </button>
      </div>
      {error ? <p className="mt-1.5 text-xs text-destructive">{t("editor.youtubeInvalid")}</p> : null}
    </div>
  );
}

/** Before any image goes in: describe it (required) and optionally caption it. */
function AltDialog({ file, busy, error, onCancel, onConfirm }: { file: File; busy: boolean; error: string | null; onCancel: () => void; onConfirm: (alt: string, caption: string) => void }) {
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
        <img src={preview} alt="" className="max-h-48 w-full rounded-2xl object-contain bg-secondary" />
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
            {t("common.cancel")}
          </button>
          <button type="submit" disabled={busy || alt.trim().length < 3} className="rounded-full bg-navy px-5 py-2 text-sm font-semibold text-white disabled:opacity-50">
            {busy ? t("editor.uploading") : t("editor.insertImage")}
          </button>
        </div>
      </form>
    </div>
  );
}
