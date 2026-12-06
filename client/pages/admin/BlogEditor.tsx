import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { AlertTriangle, ArrowLeft, Check, CircleAlert, CloudCheck, ExternalLink, Eye, History, ImagePlus, Loader2, Maximize2, Minimize2, PanelRight, Trash2, X } from "lucide-react";
import type { Editor } from "@tiptap/react";
import type { BlogCategory, BlogCta, BlogPost, BlogPostInput, BlogRevision, BlogStatus, MediaImage } from "@shared/api";
import { PortalPage } from "@/components/portal/PortalShell";
import { Field, FormError, Spinner, btnPrimary, btnSmall, inputClass } from "@/components/site/primitives";
import { RichEditor, type EditorProduct } from "@/components/editor/RichEditor";
import { BlogReview } from "@/components/admin/BlogReview";
import { cn } from "@/lib/cn";
import { translateApiError } from "@/lib/api";
import { formatShortDate, formatWhen, isoToLocalInput, localInputToIso } from "@/lib/format";
import { ImagePrepError, prepareImage } from "@/lib/imagePrep";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { autosavePost, clearPost, deletePost, fetchAdminPost, fetchRevision, fetchRevisions, savePost, uploadMedia } from "@/store/slices/adminSlice";
import { fetchSite } from "@/store/slices/siteSlice";
import { BLOG_CATEGORIES } from "@/pages/Blog";
import { Sk, SkeletonRegion } from "@/components/ui/Skeleton";
import { SITE_URL } from "@/seo/pages";

type Draft = {
  title: string;
  slug: string;
  excerpt: string;
  body_html: string;
  category: BlogCategory;
  cta: BlogCta;
  status: BlogStatus;
  scheduled_local: string;
  cover: MediaImage | null;
  cover_url: string;
  cover_alt: string;
  seo_title: string;
  seo_description: string;
  focus_keyword: string;
  tags: string[];
};
const EMPTY: Draft = { title: "", slug: "", excerpt: "", body_html: "", category: "ahorro", cta: "libro", status: "draft", scheduled_local: "", cover: null, cover_url: "", cover_alt: "", seo_title: "", seo_description: "", focus_keyword: "", tags: [] };

const fromPost = (p: BlogPost): Draft => ({
  title: p.title,
  slug: p.slug,
  excerpt: p.excerpt,
  // The editor copy keeps internal notes; readers get body_html without them.
  body_html: p.editor_html ?? p.body_html,
  category: p.category,
  cta: p.cta,
  status: p.status,
  scheduled_local: p.scheduled_at ? isoToLocalInput(p.scheduled_at) : "",
  cover: p.cover,
  cover_url: p.cover ? "" : p.cover_url ?? "",
  cover_alt: p.cover?.alt ?? p.cover_alt ?? "",
  seo_title: p.seo_title ?? "",
  seo_description: p.seo_description ?? "",
  focus_keyword: p.focus_keyword ?? "",
  tags: p.tags.map((x) => x.name),
});

export const toInput = (d: Draft, expected: string | null): BlogPostInput => ({
  title: d.title.trim(),
  slug: d.slug.trim() || undefined,
  excerpt: d.excerpt.trim(),
  body_html: d.body_html,
  category: d.category,
  cta: d.cta,
  status: d.status,
  scheduled_at: d.status === "scheduled" && d.scheduled_local ? localInputToIso(d.scheduled_local) : null,
  cover_media_id: d.cover?.id ?? null,
  cover_url: d.cover ? null : d.cover_url.trim() || null,
  cover_alt: d.cover_alt.trim() || null,
  seo_title: d.seo_title.trim() || null,
  seo_description: d.seo_description.trim() || null,
  focus_keyword: d.focus_keyword.trim() || null,
  tags: d.tags,
  expected_updated_at: expected,
});

const slugifyClient = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 150);
/** While typing: same rules, but a trailing "-" survives (so spaces / hyphens can be typed); tidied on blur. */
const slugTyping = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+/, "")
    .slice(0, 150);
const textOf = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

/** Simple, honest SEO checks (green = done, amber = worth fixing). */
export function seoChecks(d: Draft, words: number, t: (k: string, o?: Record<string, unknown>) => string) {
  const title = d.seo_title || d.title;
  const desc = d.seo_description || d.excerpt;
  const kw = d.focus_keyword.trim().toLowerCase();
  const firstPara = textOf((/<p>([\s\S]*?)<\/p>/.exec(d.body_html) ?? ["", ""])[1]).toLowerCase();
  const images = [...d.body_html.matchAll(/<img\b[^>]*>/g)].map((m) => m[0]);
  const list: Array<{ ok: boolean; label: string }> = [
    { ok: title.length >= 30 && title.length <= 60, label: t("seo.checkTitle", { count: title.length }) },
    { ok: desc.length >= 70 && desc.length <= 160, label: t("seo.checkDescription", { count: desc.length }) },
    { ok: words >= 300, label: t("seo.checkWords", { count: words }) },
    { ok: (d.body_html.match(/<h2[\s>]/g) ?? []).length >= 2, label: t("seo.checkHeadings") },
    { ok: /<a [^>]*href="\/(?!\/)/.test(d.body_html), label: t("seo.checkInternalLink") },
    { ok: Boolean(d.cover || d.cover_url) && Boolean(d.cover_alt.trim()), label: t("seo.checkCover") },
    { ok: images.every((i) => /\balt="[^"]+"/.test(i)), label: t("seo.checkAlts") },
  ];
  if (kw) {
    list.push(
      { ok: title.toLowerCase().includes(kw), label: t("seo.checkKwTitle") },
      { ok: firstPara.includes(kw), label: t("seo.checkKwIntro") },
      { ok: (d.slug || slugifyClient(d.title)).includes(slugifyClient(kw)), label: t("seo.checkKwSlug") },
    );
  }
  return list;
}

type Tab = "settings" | "seo" | "outline" | "notes" | "history";
type NoteItem = { id: string; note: string; by: string; text: string; from: number };

/** Title / summary textareas grow with their text (no inner scrollbar). */
const autoGrow = (el: HTMLTextAreaElement) => {
  el.style.height = "auto";
  el.style.height = `${el.scrollHeight}px`;
};

function Counter({ value, ideal: [min, max] }: { value: number; ideal: [number, number] }) {
  return <span className={cn("text-xs tabular-nums", value === 0 ? "text-slate-400" : value < min || value > max ? "text-amber-600" : "text-emerald-600")}>{value}</span>;
}

function Panel({ title, children, icon }: { title: string; children: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <section className="rounded-3xl bg-white p-5 ring-1 ring-border">
      <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-slate-500">
        {icon} {title}
      </h2>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

export default function BlogEditor() {
  const { t } = useTranslation();
  const { id = "nuevo" } = useParams();
  const isNew = id === "nuevo";
  const postId = isNew ? null : Number(id);
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const { post, saving, error, loading, loaded } = useAppSelector((s) => s.admin);
  const [d, setD] = useState<Draft>(EMPTY);
  const [words, setWords] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [autosaveState, setAutosaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [conflict, setConflict] = useState(false);
  const [backup, setBackup] = useState<{ draft: Draft; at: string } | null>(null);
  const [tagText, setTagText] = useState("");
  const [revisions, setRevisions] = useState<BlogRevision[] | null>(null);
  const [coverBusy, setCoverBusy] = useState(false);
  const [coverError, setCoverError] = useState<string | null>(null);
  const [savedFlash, setSavedFlash] = useState(false);
  const serverUpdatedAt = useRef<string | null>(null);
  const backupKey = `sm-blog-backup-${id}`;
  const [editor, setEditor] = useState<Editor | null>(null);
  const [tab, setTab] = useState<Tab>("settings");
  const [panelOpen, setPanelOpen] = useState(() => typeof window === "undefined" || window.innerWidth >= 1024);
  const [focus, setFocus] = useState(false);
  const [review, setReview] = useState<null | "preview" | "publish">(null);
  const [outline, setOutline] = useState<Array<{ level: number; text: string; pos: number }>>([]);
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const goalKey = `sm-blog-goal-${id}`;
  const [goal, setGoal] = useState<number>(() => {
    try {
      return Number(localStorage.getItem(goalKey)) || 0;
    } catch {
      return 0;
    }
  });
  const saveGoal = (n: number) => {
    setGoal(n);
    try {
      localStorage.setItem(goalKey, String(n));
    } catch {
      /* private mode */
    }
  };
  const siteProducts = useAppSelector((s) => s.site.data?.products);
  const me = useAppSelector((s) => [s.auth.admin.user?.first_name, s.auth.admin.user?.last_name].filter(Boolean).join(" ") || s.auth.admin.user?.email || "");
  const editorProducts: EditorProduct[] = useMemo(() => (siteProducts ?? []).filter((p) => p.active).map((p) => ({ sku: p.sku, name: p.name })), [siteProducts]);
  useEffect(() => {
    if (!siteProducts) void dispatch(fetchSite());
  }, [siteProducts, dispatch]);

  // Focus mode: the admin menu steps aside (restored when leaving the editor).
  useEffect(() => {
    const root = document.documentElement;
    if (focus) root.dataset.focus = "1";
    else delete root.dataset.focus;
    return () => {
      delete root.dataset.focus;
    };
  }, [focus]);

  // Outline + notes follow the document.
  useEffect(() => {
    if (!editor) return;
    const read = () => {
      const heads: Array<{ level: number; text: string; pos: number }> = [];
      const byId = new Map<string, NoteItem>();
      editor.state.doc.descendants((node, pos) => {
        if (node.type.name === "heading") heads.push({ level: node.attrs.level, text: node.textContent, pos });
        if (node.isText) {
          const m = node.marks.find((x) => x.type.name === "note");
          if (m) {
            const key = String(m.attrs.id || `${m.attrs.note}`);
            const hit = byId.get(key);
            if (hit) hit.text += node.text ?? "";
            else byId.set(key, { id: key, note: m.attrs.note, by: m.attrs.by, text: node.text ?? "", from: pos });
          }
        }
      });
      setOutline(heads);
      setNotes([...byId.values()]);
    };
    read();
    editor.on("update", read);
    return () => {
      editor.off("update", read);
    };
  }, [editor]);
  const jumpTo = (pos: number) => {
    if (!editor) return;
    editor.chain().focus().setTextSelection(pos + 1).run();
    const at = editor.view.domAtPos(pos + 1).node;
    (at instanceof HTMLElement ? at : at.parentElement)?.scrollIntoView?.({ block: "center", behavior: "smooth" });
  };
  const resolveNote = (noteId: string) => {
    if (!editor) return;
    const type = editor.schema.marks.note;
    const tr = editor.state.tr;
    editor.state.doc.descendants((node, pos) => {
      if (node.isText && node.marks.some((m) => m.type === type && String(m.attrs.id || m.attrs.note) === noteId)) tr.removeMark(pos, pos + node.nodeSize, type);
    });
    editor.view.dispatch(tr);
  };

  useEffect(() => {
    if (isNew) dispatch(clearPost());
    else void dispatch(fetchAdminPost(Number(id)));
  }, [dispatch, id, isNew]);

  // Loaded (or switched post): fill the form; offer a newer local backup if there is one.
  useEffect(() => {
    if (!isNew && post?.id === postId) {
      setD(fromPost(post));
      setWords(post.word_count);
      serverUpdatedAt.current = post.updated_at;
      setDirty(false);
      try {
        const raw = localStorage.getItem(backupKey);
        const b = raw ? (JSON.parse(raw) as { draft: Draft; at: string }) : null;
        if (b && new Date(b.at) > new Date(post.updated_at) && JSON.stringify(b.draft) !== JSON.stringify(fromPost(post))) setBackup(b);
      } catch {
        /* no storage */
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [post?.id, post?.updated_at, isNew, postId]);

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => {
    setD((x) => ({ ...x, [k]: v }));
    setDirty(true);
  };

  // Local backup of every change (live posts aren't autosaved to the server on purpose).
  useEffect(() => {
    if (!dirty) return;
    try {
      localStorage.setItem(backupKey, JSON.stringify({ draft: d, at: new Date().toISOString() }));
    } catch {
      /* private mode */
    }
  }, [d, dirty, backupKey]);

  // Drafts autosave to the server after 4 s without typing.
  useEffect(() => {
    if (!dirty || !postId || d.status !== "draft" || conflict) return;
    const timer = window.setTimeout(async () => {
      setAutosaveState("saving");
      const r = await dispatch(autosavePost({ id: postId, body: toInput(d, serverUpdatedAt.current) }));
      if (autosavePost.fulfilled.match(r)) {
        serverUpdatedAt.current = r.payload.updated_at;
        setAutosaveState("saved");
        setDirty(false);
      } else {
        setAutosaveState("error");
        if (r.payload === "errors.blogConflict") setConflict(true);
      }
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [d, dirty, postId, conflict, dispatch]);

  // Unsaved changes: warn before leaving the page.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const save = useCallback(
    async (status?: BlogStatus) => {
      const body = toInput(status ? { ...d, status } : d, serverUpdatedAt.current);
      const r = await dispatch(savePost({ id: postId, body }));
      if (savePost.fulfilled.match(r)) {
        serverUpdatedAt.current = r.payload.updated_at;
        setD(fromPost(r.payload));
        setDirty(false);
        setSavedFlash(true);
        window.setTimeout(() => setSavedFlash(false), 2000);
        try {
          localStorage.removeItem(backupKey);
        } catch {
          /* ignore */
        }
        if (isNew) navigate(`/admin/blog/${r.payload.id}`, { replace: true });
        return true;
      }
      if (r.payload === "errors.blogConflict") setConflict(true);
      return false;
    },
    [d, dispatch, postId, isNew, navigate, backupKey],
  );

  // Cmd/Ctrl + S saves.
  const onKeyDown = (e: ReactKeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      void save();
    }
  };

  const upload = useCallback(
    async (file: File, alt: string) => {
      let blob: Blob;
      try {
        blob = await prepareImage(file);
      } catch (e) {
        throw new Error(e instanceof ImagePrepError ? e.message : "errors.imageType");
      }
      const r = await dispatch(uploadMedia({ blob, alt }));
      if (uploadMedia.fulfilled.match(r)) return r.payload;
      throw new Error((r.payload as string) || "errors.imageUpload");
    },
    [dispatch],
  );

  const addTag = (raw: string) => {
    const name = raw.trim().replace(/^#/, "");
    if (name.length < 2 || d.tags.length >= 8 || d.tags.some((x) => x.toLowerCase() === name.toLowerCase())) return setTagText("");
    set("tags", [...d.tags, name.slice(0, 40)]);
    setTagText("");
  };

  const checks = useMemo(() => seoChecks(d, words, t), [d, words, t]);
  const passed = checks.filter((c) => c.ok).length;
  const slugPreview = d.slug || slugifyClient(d.title) || "tu-articulo";
  const liveUrl = post && (post.status === "published" || post.status === "scheduled") ? `/blog/${post.slug}` : null;
  const slugChanged = Boolean(post && post.status === "published" && d.slug && d.slug !== post.slug);

  if (!isNew && post?.id !== postId) {
    const stillLoading = loading["admin/post"] || !loaded["admin/post"];
    return (
      <PortalPage title={t("admin.nav.blog")} actions={<Link to="/admin/blog" className={btnSmall}><ArrowLeft className="h-4 w-4" /> {t("admin.blog.back")}</Link>}>
        {stillLoading ? (
          <SkeletonRegion className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
            <div className="space-y-4">
              <Sk className="h-12 w-full rounded-2xl" />
              <Sk className="h-20 w-full rounded-2xl" />
              <Sk className="h-96 w-full rounded-2xl" />
            </div>
            <div className="space-y-4">
              <Sk className="h-64 rounded-3xl" />
              <Sk className="h-48 rounded-3xl" />
            </div>
          </SkeletonRegion>
        ) : (
          <FormError error={error ?? "errors.notFound"} />
        )}
      </PortalPage>
    );
  }

  const statusLabel = { draft: t("admin.blog.statuses.draft"), scheduled: t("admin.blog.statuses.scheduled"), published: t("admin.blog.statuses.published") };
  const coverSrc = d.cover?.src ?? (d.cover_url || null);
  const firstPublish = (d.status === "published" && post?.status !== "published") || (d.status === "scheduled" && (post?.status !== "scheduled" || dirty));
  const primaryLabel = d.status === "published" ? (post?.status === "published" ? t("admin.blog.update") : t("admin.blog.reviewPublish")) : d.status === "scheduled" ? t("admin.blog.reviewSchedule") : t("admin.blog.saveDraft");
  const onPrimary = () => (firstPublish ? setReview("publish") : void save());
  const checkInput = { title: d.title, seo_title: d.seo_title, excerpt: d.excerpt, seo_description: d.seo_description, body_html: d.body_html, hasCover: Boolean(coverSrc), cover_alt: d.cover_alt, words };
  const tabs: Array<[Tab, string, number?]> = [
    ["settings", t("admin.blog.tabs.settings")],
    ["seo", t("admin.blog.tabs.seo"), checks.length - passed || undefined],
    ["outline", t("admin.blog.tabs.outline")],
    ["notes", t("admin.blog.tabs.notes"), notes.length || undefined],
    ...(postId ? ([["history", t("admin.blog.tabs.history")]] as Array<[Tab, string]>) : []),
  ];

  const coverInput = (
    <input
      type="file"
      accept="image/*"
      className="sr-only"
      aria-label={t("admin.blog.coverPick")}
      onChange={async (e) => {
        const f = e.target.files?.[0];
        e.target.value = "";
        if (!f) return;
        setCoverBusy(true);
        setCoverError(null);
        try {
          const m = await upload(f, d.cover_alt || d.title);
          set("cover", m);
          if (!d.cover_alt) set("cover_alt", d.title);
        } catch (err) {
          setCoverError((err as Error).message);
        } finally {
          setCoverBusy(false);
        }
      }}
    />
  );

  return (
    <div onKeyDown={onKeyDown} className="-mx-1">
      <h1 className="sr-only">{isNew ? t("admin.blog.new") : d.title || t("admin.nav.blog")}</h1>
      {/* Top bar: where you are, save state, view controls, the one main action. */}
      <div className="sticky top-0 z-30 -mt-2 mb-4 flex flex-wrap items-center gap-2 rounded-2xl bg-white/90 px-3 py-2 shadow-sm ring-1 ring-border backdrop-blur">
        <Link to="/admin/blog" className="inline-flex h-9 items-center gap-1 rounded-full px-2 text-sm font-semibold text-navy hover:bg-secondary" aria-label={t("admin.blog.back")}>
          <ArrowLeft className="h-4 w-4" /> <span className="hidden sm:inline">{t("admin.blog.back")}</span>
        </Link>
        <span className={cn("rounded-full px-3 py-1 text-xs font-semibold", d.status === "published" ? "bg-emerald-50 text-emerald-800" : d.status === "scheduled" ? "bg-navy-tint text-navy" : "bg-pink-tint text-pink-ink")}>{statusLabel[d.status]}</span>
        <span className="min-w-0 truncate text-xs" aria-live="polite">
          {autosaveState === "saving" ? (
            <span className="inline-flex items-center gap-1 text-slate-500"><Loader2 className="h-3.5 w-3.5 animate-spin" /> {t("admin.blog.autosaving")}</span>
          ) : autosaveState === "saved" && !dirty ? (
            <span className="inline-flex items-center gap-1 text-emerald-700"><CloudCheck className="h-3.5 w-3.5" /> {t("admin.blog.autosaved")}</span>
          ) : dirty ? (
            <span className="text-amber-700">{d.status === "draft" && postId ? t("admin.blog.unsavedDraft") : t("admin.blog.unsaved")}</span>
          ) : savedFlash ? (
            <span className="inline-flex items-center gap-1 text-emerald-700"><Check className="h-3.5 w-3.5" /> {t("admin.blog.saved")}</span>
          ) : post?.updated_at && !isNew ? (
            <span className="hidden text-slate-400 md:inline">{t("admin.blog.lastSaved", { when: formatWhen(post.updated_at) })}</span>
          ) : null}
        </span>
        <div className="ml-auto flex items-center gap-1">
          {liveUrl ? (
            <a href={liveUrl} target="_blank" rel="noreferrer" className="grid h-9 w-9 place-items-center rounded-full text-slate-500 hover:bg-secondary hover:text-navy" aria-label={t("admin.blog.view")} title={t("admin.blog.view")}>
              <ExternalLink className="h-4 w-4" />
            </a>
          ) : null}
          <button type="button" onClick={() => setFocus((f) => !f)} aria-pressed={focus} aria-label={t("admin.blog.focus")} title={t("admin.blog.focus")} className={cn("hidden h-9 w-9 place-items-center rounded-full hover:bg-secondary lg:grid", focus ? "bg-navy text-white hover:bg-navy" : "text-slate-500")}>
            {focus ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>
          <button type="button" onClick={() => setPanelOpen((o) => !o)} aria-pressed={panelOpen} aria-label={t("admin.blog.panel")} title={t("admin.blog.panel")} className={cn("grid h-9 w-9 place-items-center rounded-full hover:bg-secondary", panelOpen ? "text-navy" : "text-slate-500")}>
            <PanelRight className="h-4 w-4" />
          </button>
          <button type="button" className={cn(btnSmall, "min-h-9 px-3 py-1.5")} onClick={() => setReview("preview")}>
            <Eye className="h-4 w-4" /> <span className="hidden sm:inline">{t("admin.blog.preview")}</span>
          </button>
          <button type="button" className={cn(btnPrimary, "min-h-9 px-4 py-1.5 text-sm")} disabled={saving || conflict} onClick={onPrimary}>
            {saving ? <Spinner /> : null} {primaryLabel}
          </button>
        </div>
      </div>

      {conflict ? (
        <div role="alert" className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl bg-amber-50 p-4 text-sm text-amber-900 ring-1 ring-amber-200">
          <AlertTriangle className="h-5 w-5 shrink-0" /> <span className="flex-1">{t("admin.blog.conflict")}</span>
          <button type="button" className={btnSmall} onClick={() => window.location.reload()}>{t("admin.blog.reload")}</button>
        </div>
      ) : null}
      {backup ? (
        <div role="status" className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl bg-navy-tint p-4 text-sm text-navy-950">
          <History className="h-5 w-5 shrink-0 text-navy" /> <span className="flex-1">{t("admin.blog.backupFound", { when: formatWhen(backup.at) })}</span>
          <button type="button" className={btnSmall} onClick={() => (setD(backup.draft), setDirty(true), setBackup(null))}>{t("admin.blog.restoreBackup")}</button>
          <button type="button" className="text-sm font-semibold text-slate-500" onClick={() => { try { localStorage.removeItem(backupKey); } catch { /* ignore */ } setBackup(null); }}>{t("admin.blog.discard")}</button>
        </div>
      ) : null}

      <div className={cn("grid gap-6", panelOpen && "lg:grid-cols-[minmax(0,1fr)_22rem]")}>
        {/* Canvas */}
        <div className="min-w-0">
          <div className="mx-auto max-w-3xl rounded-[2rem] bg-white px-4 pb-16 pt-6 shadow-sm ring-1 ring-border sm:px-8 sm:pt-8">
            {coverSrc ? (
              <figure className="group relative -mx-4 -mt-6 mb-6 sm:-mx-8 sm:-mt-8">
                <img src={coverSrc} alt="" data-testid="cover-image" className="aspect-[1200/500] w-full rounded-t-[2rem] object-cover" />
                <div className="absolute right-3 top-3 flex gap-2 opacity-100 transition sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                  <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full bg-white/95 px-3 text-xs font-semibold text-navy shadow">
                    {coverBusy ? <Spinner className="h-4 w-4" /> : <ImagePlus className="h-4 w-4" />} {t("admin.blog.coverChange")}
                    {coverInput}
                  </label>
                  <button type="button" onClick={() => (set("cover", null), set("cover_url", ""))} className="grid h-9 w-9 place-items-center rounded-full bg-white/95 text-navy shadow" aria-label={t("admin.blog.removeCover")}><Trash2 className="h-4 w-4" /></button>
                </div>
                <input value={d.cover_alt} maxLength={200} onChange={(e) => set("cover_alt", e.target.value)} aria-label={t("admin.blog.coverAlt")} placeholder={t("admin.blog.coverAltHint")} className="mx-4 mt-2 w-[calc(100%-2rem)] rounded-lg border border-transparent bg-transparent px-2 py-1 text-xs text-slate-500 outline-none focus:border-border sm:mx-8 sm:w-[calc(100%-4rem)]" />
              </figure>
            ) : (
              <label className="mb-3 inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-sm text-slate-400 hover:bg-secondary hover:text-navy">
                {coverBusy ? <Spinner className="h-4 w-4" /> : <ImagePlus className="h-4 w-4" />} {coverBusy ? t("editor.uploading") : t("admin.blog.coverAdd")}
                {coverInput}
              </label>
            )}
            {coverError ? <p role="alert" className="mb-2 text-sm text-destructive">{t(coverError)}</p> : null}
            <p className="mb-1 text-xs font-semibold uppercase tracking-[0.18em] text-pink-ink">{t(`blog.categories.${d.category}`)}</p>
            <textarea
              rows={1}
              value={d.title}
              onChange={(e) => set("title", e.target.value.replace(/\n/g, " "))}
              onInput={(e) => autoGrow(e.currentTarget)}
              ref={(el) => el && autoGrow(el)}
              maxLength={200}
              placeholder={t("admin.blog.titlePlaceholder")}
              aria-label={t("admin.blog.titlePlaceholder")}
              className="w-full resize-none overflow-hidden bg-transparent font-display text-[2rem] font-semibold leading-tight text-navy-950 outline-none placeholder:text-slate-300 sm:text-5xl"
            />
            <textarea
              rows={1}
              maxLength={400}
              value={d.excerpt}
              onChange={(e) => set("excerpt", e.target.value)}
              onInput={(e) => autoGrow(e.currentTarget)}
              ref={(el) => el && autoGrow(el)}
              placeholder={t("admin.blog.excerptPlaceholder")}
              aria-label={t("admin.blog.excerpt")}
              className="mt-3 w-full resize-none overflow-hidden bg-transparent text-lg text-slate-600 outline-none placeholder:text-slate-300"
            />
            <div className="my-6 h-px bg-border" />
            <RichEditor
              value={d.body_html}
              onChange={(html, w) => (setD((x) => ({ ...x, body_html: html })), setWords(w), setDirty(true))}
              onUpload={upload}
              onReady={setEditor}
              products={editorProducts}
              noteAuthor={me}
            />
            <FormError error={translateApiError(t, error)} />
          </div>
        </div>

        {/* Side panel (drawer on phones) */}
        {panelOpen ? (
          <aside className="fixed inset-x-0 bottom-0 z-40 max-h-[80dvh] overflow-y-auto rounded-t-3xl bg-white p-4 shadow-2xl ring-1 ring-border lg:static lg:z-auto lg:max-h-[calc(100dvh-6rem)] lg:rounded-3xl lg:p-0 lg:shadow-none lg:ring-0 lg:[background:transparent] lg:sticky lg:top-20" aria-label={t("admin.blog.panel")}>
            <div className="mb-3 flex items-center justify-between lg:hidden">
              <span className="font-semibold text-navy-950">{t("admin.blog.panel")}</span>
              <button type="button" onClick={() => setPanelOpen(false)} aria-label={t("common.close")} className="grid h-9 w-9 place-items-center rounded-full hover:bg-secondary"><X className="h-4 w-4" /></button>
            </div>
            <div className="mb-3 flex flex-wrap gap-1 rounded-2xl bg-secondary p-1" role="tablist" aria-label={t("admin.blog.panel")}>
              {tabs.map(([k, label, badge]) => (
                <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={cn("inline-flex flex-1 items-center justify-center gap-1 rounded-xl px-2 py-1.5 text-xs font-semibold transition", tab === k ? "bg-white text-navy shadow" : "text-slate-500 hover:text-navy")}>
                  {label}
                  {badge ? <span className="rounded-full bg-amber-100 px-1.5 text-[10px] text-amber-800">{badge}</span> : null}
                </button>
              ))}
            </div>
            <div className="space-y-4" role="tabpanel">
              {tab === "settings" ? (
                <Panel title={t("admin.blog.publishing")}>
                  <fieldset>
                    <legend className="mb-2 text-sm font-semibold text-navy-950">{t("common.status")}</legend>
                    <div className="grid grid-cols-3 gap-1 rounded-2xl bg-secondary p-1">
                      {(["draft", "scheduled", "published"] as const).map((st) => (
                        <label key={st} className={cn("cursor-pointer rounded-xl px-2 py-2 text-center text-xs font-semibold transition", d.status === st ? "bg-white text-navy shadow" : "text-slate-500")}>
                          <input type="radio" name="status" className="sr-only" checked={d.status === st} onChange={() => set("status", st)} />
                          {statusLabel[st]}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  {d.status === "scheduled" ? (
                    <Field label={t("admin.blog.scheduledAt")} hint={t("admin.blog.scheduledHint")}>
                      <input type="datetime-local" value={d.scheduled_local} min={isoToLocalInput(new Date(Date.now() + 5 * 60_000).toISOString())} onChange={(e) => set("scheduled_local", e.target.value)} className={inputClass} />
                    </Field>
                  ) : null}
                  <Field label={t("admin.blog.category")}>
                    <select value={d.category} onChange={(e) => set("category", e.target.value as BlogCategory)} className={inputClass}>
                      {BLOG_CATEGORIES.map((c) => <option key={c} value={c}>{t(`blog.categories.${c}`)}</option>)}
                    </select>
                  </Field>
                  <Field label={t("admin.blog.cta")}>
                    <select value={d.cta} onChange={(e) => set("cta", e.target.value as BlogCta)} className={inputClass}>
                      {(["libro", "consulta", "capitulo"] as const).map((c) => <option key={c} value={c}>{t(`blog.ctas.${c}.button`)}</option>)}
                    </select>
                  </Field>
                  <div>
                    <label htmlFor="tag-input" className="mb-1.5 block text-sm font-semibold text-navy-950">{t("admin.blog.tags")} <span className="font-normal text-slate-500">({d.tags.length}/8)</span></label>
                    <div className="flex flex-wrap gap-1.5 rounded-2xl border border-border bg-white p-2 focus-within:border-pink">
                      {d.tags.map((x) => (
                        <span key={x} className="inline-flex items-center gap-1 rounded-full bg-navy-tint px-2.5 py-1 text-xs font-medium text-navy">
                          #{x}
                          <button type="button" aria-label={t("admin.blog.removeTag", { tag: x })} onClick={() => set("tags", d.tags.filter((y) => y !== x))}><X className="h-3 w-3" /></button>
                        </span>
                      ))}
                      <input id="tag-input" value={tagText} onChange={(e) => (e.target.value.endsWith(",") ? addTag(e.target.value.slice(0, -1)) : setTagText(e.target.value))} onKeyDown={(e) => (e.key === "Enter" ? (e.preventDefault(), addTag(tagText)) : e.key === "Backspace" && !tagText && d.tags.length ? set("tags", d.tags.slice(0, -1)) : undefined)} onBlur={() => tagText && addTag(tagText)} disabled={d.tags.length >= 8} placeholder={d.tags.length ? "" : t("admin.blog.tagsPlaceholder")} className="min-w-24 flex-1 bg-transparent px-1 py-1 text-sm outline-none" />
                    </div>
                  </div>
                  <Field label={t("admin.blog.slug")} hint={slugChanged ? t("admin.blog.slugRedirect") : `${SITE_URL.replace(/^https:\/\//, "")}/blog/${slugPreview}`}>
                    <input value={d.slug} onChange={(e) => set("slug", slugTyping(e.target.value))} onBlur={() => d.slug && set("slug", slugifyClient(d.slug))} placeholder={slugifyClient(d.title)} className={inputClass} />
                  </Field>
                  {!coverSrc ? (
                    <Field label={t("admin.blog.coverAlt")} hint={t("admin.blog.coverAltHint")}>
                      <input value={d.cover_alt} maxLength={200} onChange={(e) => set("cover_alt", e.target.value)} className={inputClass} />
                    </Field>
                  ) : null}
                  {postId ? (
                    <button
                      type="button"
                      className="w-full pt-2 text-center text-xs font-semibold text-destructive"
                      onClick={async () => {
                        if (!window.confirm(t("common.confirmDelete"))) return;
                        const r = await dispatch(deletePost(postId));
                        if (deletePost.fulfilled.match(r)) {
                          try { localStorage.removeItem(backupKey); } catch { /* ignore */ }
                          navigate("/admin/blog", { replace: true });
                        }
                      }}
                    >
                      {t("common.delete")}
                    </button>
                  ) : null}
                  {post?.published_at && post.status === "published" ? <p className="text-center text-xs text-slate-400">{t("admin.blog.publishedOn", { date: formatShortDate(post.published_at) })}</p> : null}
                  <p className="text-center text-xs text-slate-500">{t("admin.blog.shortcut")}</p>
                </Panel>
              ) : null}

              {tab === "seo" ? (
                <Panel title={t("seo.title")} icon={<span className={cn("rounded-full px-2 py-0.5 text-[11px] normal-case tracking-normal", passed === checks.length ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700")}>{passed}/{checks.length}</span>}>
                  <Field label={<span className="flex w-full justify-between">{t("seo.metaTitle")} <Counter value={(d.seo_title || d.title).length} ideal={[30, 60]} /></span>} hint={t("seo.metaTitleHint")}>
                    <input value={d.seo_title} maxLength={70} placeholder={d.title} onChange={(e) => set("seo_title", e.target.value)} className={inputClass} />
                  </Field>
                  <Field label={<span className="flex w-full justify-between">{t("seo.metaDescription")} <Counter value={(d.seo_description || d.excerpt).length} ideal={[70, 160]} /></span>}>
                    <textarea rows={3} maxLength={170} value={d.seo_description} placeholder={d.excerpt} onChange={(e) => set("seo_description", e.target.value)} className={inputClass} />
                  </Field>
                  <Field label={t("seo.keyword")} hint={t("seo.keywordHint")}>
                    <input value={d.focus_keyword} maxLength={80} onChange={(e) => set("focus_keyword", e.target.value)} className={inputClass} />
                  </Field>
                  <div>
                    <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">{t("seo.googlePreview")}</p>
                    <div className="rounded-2xl bg-white p-3 ring-1 ring-border" data-testid="google-preview">
                      <p className="truncate text-xs text-slate-600">silviamercadofinanzas.com › blog › {slugPreview}</p>
                      <p className="mt-0.5 line-clamp-1 text-lg leading-snug text-[#1a0dab]">{(d.seo_title || d.title || t("admin.blog.titlePlaceholder")).slice(0, 60)}{(d.seo_title || d.title).length > 60 ? "…" : ""} · Silvia Mercado</p>
                      <p className="mt-0.5 line-clamp-2 text-sm text-slate-600">{(d.seo_description || d.excerpt || t("seo.descriptionMissing")).slice(0, 160)}</p>
                    </div>
                  </div>
                  <ul className="space-y-1.5 text-sm" aria-label={t("seo.checks")}>
                    {checks.map((c) => (
                      <li key={c.label} className="flex items-start gap-2">
                        {c.ok ? <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-label={t("seo.ok")} /> : <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-label={t("seo.todo")} />}
                        <span className={c.ok ? "text-slate-600" : "text-navy-950"}>{c.label}</span>
                      </li>
                    ))}
                  </ul>
                </Panel>
              ) : null}

              {tab === "outline" ? (
                <Panel title={t("admin.blog.outline")}>
                  {outline.length ? (
                    <ol className="space-y-1 text-sm">
                      {outline.map((h) => (
                        <li key={h.pos} className={h.level === 3 ? "pl-4" : ""}>
                          <button type="button" onClick={() => jumpTo(h.pos)} className="w-full truncate rounded-lg px-2 py-1 text-left text-slate-700 hover:bg-secondary hover:text-navy">
                            {h.text || <span className="text-slate-400">{t("admin.blog.emptyHeading")}</span>}
                          </button>
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p className="text-sm text-slate-500">{t("admin.blog.outlineEmpty")}</p>
                  )}
                  <div className="space-y-2 border-t border-border pt-4">
                    <p className="flex justify-between text-sm text-navy-950">
                      <span>{t("editor.words", { count: words })}</span>
                      <span className="text-slate-500">{t("blog.readingTime", { count: Math.max(1, Math.round(words / 200)) })}</span>
                    </p>
                    <label className="flex items-center justify-between gap-3 text-sm text-slate-600">
                      {t("admin.blog.goal")}
                      <input type="number" min={0} step={100} value={goal || ""} placeholder="1200" onChange={(e) => saveGoal(Number(e.target.value) || 0)} className="w-24 rounded-xl border border-border px-2 py-1 text-right text-sm" />
                    </label>
                    {goal ? (
                      <div className="h-2 overflow-hidden rounded-full bg-secondary" role="progressbar" aria-label={t("admin.blog.goal")} aria-valuemin={0} aria-valuemax={goal} aria-valuenow={Math.min(words, goal)}>
                        <div className={cn("h-full rounded-full transition-all", words >= goal ? "bg-emerald-500" : "bg-pink")} style={{ width: `${Math.min(100, (words / goal) * 100)}%` }} />
                      </div>
                    ) : null}
                  </div>
                </Panel>
              ) : null}

              {tab === "notes" ? (
                <Panel title={t("admin.blog.notes")}>
                  <p className="text-xs text-slate-500">{t("admin.blog.notesHint")}</p>
                  {notes.length ? (
                    <ul className="space-y-2 text-sm">
                      {notes.map((n) => (
                        <li key={n.id} className="rounded-2xl bg-amber-50 p-3 ring-1 ring-amber-200">
                          <button type="button" onClick={() => jumpTo(n.from)} className="block w-full text-left">
                            <span className="line-clamp-1 text-xs italic text-amber-900">“{n.text}”</span>
                            <span className="mt-1 block text-navy-950">{n.note}</span>
                            {n.by ? <span className="mt-0.5 block text-xs text-slate-500">— {n.by}</span> : null}
                          </button>
                          <button type="button" onClick={() => resolveNote(n.id)} className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline">
                            <Check className="h-3.5 w-3.5" /> {t("admin.blog.resolveNote")}
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-slate-500">{t("admin.blog.noNotes")}</p>
                  )}
                </Panel>
              ) : null}

              {tab === "history" && postId ? (
                <Panel title={t("admin.blog.history")} icon={<History className="h-4 w-4" />}>
                  {revisions === null ? (
                    <button type="button" className={btnSmall} onClick={async () => { const r = await dispatch(fetchRevisions(postId)); if (fetchRevisions.fulfilled.match(r)) setRevisions(r.payload); }}>
                      {t("admin.blog.showHistory")}
                    </button>
                  ) : revisions.length ? (
                    <ul className="space-y-2 text-sm">
                      {revisions.map((rv) => (
                        <li key={rv.id} className="flex items-center justify-between gap-2">
                          <span className="min-w-0">
                            <span className="block truncate text-navy-950">{formatWhen(rv.created_at)}</span>
                            <span className="block truncate text-xs text-slate-500">{rv.admin_name ?? "—"} · {rv.title}</span>
                          </span>
                          <button
                            type="button"
                            className="shrink-0 text-xs font-semibold text-navy hover:text-pink-ink"
                            onClick={async () => {
                              if (dirty && !window.confirm(t("admin.blog.restoreConfirm"))) return;
                              const r = await dispatch(fetchRevision({ postId, id: rv.id }));
                              if (!fetchRevision.fulfilled.match(r)) return;
                              const snap = r.payload as Record<string, any>;
                              setD((x) => ({ ...x, title: snap.title ?? x.title, slug: snap.slug ?? x.slug, excerpt: snap.excerpt ?? x.excerpt, body_html: snap.body_editor ?? snap.body_html ?? x.body_html, category: snap.category ?? x.category, cta: snap.cta ?? x.cta, seo_title: snap.seo_title ?? "", seo_description: snap.seo_description ?? "", focus_keyword: snap.focus_keyword ?? "", tags: Array.isArray(snap.tags) ? snap.tags : x.tags, cover_alt: snap.cover_alt ?? x.cover_alt }));
                              setDirty(true);
                            }}
                          >
                            {t("admin.blog.restore")}
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-slate-500">{t("admin.blog.noHistory")}</p>
                  )}
                </Panel>
              ) : null}
            </div>
          </aside>
        ) : null}
      </div>

      <BlogReview
        open={Boolean(review)}
        onClose={() => setReview(null)}
        input={toInput(d, serverUpdatedAt.current)}
        postId={postId}
        check={checkInput}
        slug={slugPreview}
        image={d.cover?.og_url ?? d.cover?.src ?? (d.cover_url || null)}
        confirm={
          review === "publish"
            ? {
                label: d.status === "scheduled" ? t("admin.blog.schedule") : t("admin.blog.publish"),
                busy: saving,
                error: translateApiError(t, error),
                onConfirm: async () => {
                  if (await save()) setReview(null);
                },
              }
            : undefined
        }
      />
    </div>
  );
}
