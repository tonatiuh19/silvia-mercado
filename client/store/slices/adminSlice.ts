import { createAsyncThunk, createSlice, isFulfilled, isPending, isRejected } from "@reduxjs/toolkit";
import type {
  BlogPostInput,
  BlogRevision,
  MediaImage,
  AdminMember,
  AdminOrderPatch,
  AdminRole,
  AdminProductPatch,
  AdminSettings,
  AdminStats,
  AvailabilityBlock,
  AvailabilityRule,
  BlockInput,
  BlogPost,
  Booking,
  BookingStatus,
  ContactMessage,
  CorporateLead,
  Coupon,
  CouponInput,
  Order,
  Product,
  Testimonial,
} from "@shared/api";
import { api, formatAxiosError } from "@/lib/api";

type State = {
  stats: AdminStats | null;
  order: Order | null;
  rules: AvailabilityRule[];
  blocks: AvailabilityBlock[];
  post: BlogPost | null;
  products: Product[];
  settings: AdminSettings | null;
  /** Keyed by thunk type prefix, e.g. "admin/orders". */
  loading: Record<string, boolean>;
  /** Set once a read has answered (ok or error): before that, pages show skeletons, never "empty". */
  loaded: Record<string, boolean>;
  saving: boolean;
  error: string | null;
  /** Bumped after every successful save (drives "Guardado" toasts). */
  savedAt: number;
};

const initialState: State = {
  stats: null,
  order: null,
  rules: [],
  blocks: [],
  post: null,
  products: [],
  settings: null,
  loading: {},
  loaded: {},
  saving: false,
  error: null,
  savedAt: 0,
};

const call = <R, A = void>(type: string, fn: (arg: A) => Promise<R>) =>
  createAsyncThunk<R, A, { rejectValue: string }>(type, async (arg, { rejectWithValue }) => {
    try {
      return await fn(arg);
    } catch (e) {
      return rejectWithValue(formatAxiosError(e));
    }
  });

// ── Reads ──
export const fetchStats = call("admin/stats", async () => (await api.get<{ stats: AdminStats }>("/admin/stats")).data.stats);
export const fetchOrder = call("admin/order", async (id: number) => (await api.get<{ order: Order }>(`/admin/orders/${id}`)).data.order);
export const fetchAvailabilityAdmin = call("admin/availability", async () => (await api.get<{ rules: AvailabilityRule[]; blocks: AvailabilityBlock[] }>("/admin/availability")).data);
export const fetchAdminPost = call("admin/post", async (id: number) => (await api.get<{ post: BlogPost }>(`/admin/blog/${id}`)).data.post);
export const fetchProducts = call("admin/products", async () => (await api.get<{ products: Product[] }>("/admin/products")).data.products);
export const fetchSettings = call("admin/settings", async () => (await api.get<{ settings: AdminSettings }>("/admin/settings")).data.settings);

// ── Writes ──
export const patchOrder = call("admin/patchOrder", async (q: { id: number; patch: AdminOrderPatch }) => (await api.patch<{ order: Order }>(`/admin/orders/${q.id}`, q.patch)).data.order);
export const patchBooking = call("admin/patchBooking", async (q: { id: number; status: BookingStatus; reason?: string }) => (await api.patch<{ booking: Booking }>(`/admin/bookings/${q.id}`, q)).data.booking);
export const saveRules = call("admin/saveRules", async (rules: AvailabilityRule[]) => (await api.put<{ rules: AvailabilityRule[] }>("/admin/availability", { rules })).data.rules);
/** Create (may be a weekly series) or edit one block. Returns every saved occurrence. */
export const saveBlock = call("admin/saveBlock", async (q: { id?: number; input: BlockInput }) => {
  if (q.id) {
    const r = (await api.put<{ block: AvailabilityBlock; cancelled: number }>(`/admin/availability/blocks/${q.id}`, q.input)).data;
    return { blocks: [r.block], cancelled: r.cancelled, replaced: q.id };
  }
  const r = (await api.post<{ blocks: AvailabilityBlock[]; cancelled: number }>("/admin/availability/blocks", q.input)).data;
  return { blocks: r.blocks, cancelled: r.cancelled, replaced: null as number | null };
});
/** "series": this occurrence and the following ones of its weekly repeat. */
export const deleteBlock = call("admin/deleteBlock", async (q: { id: number; scope?: "one" | "series" }) => {
  await api.delete(`/admin/availability/blocks/${q.id}${q.scope === "series" ? "?scope=series" : ""}`);
  return q;
});
export const patchContact = call("admin/patchContact", async (q: { id: number; status: ContactMessage["status"] }) => (await api.patch(`/admin/contact/${q.id}`, { status: q.status }), q));
export const patchCorporate = call("admin/patchCorporate", async (q: { id: number; status: CorporateLead["status"] }) => (await api.patch(`/admin/corporate/${q.id}`, { status: q.status }), q));
export const savePost = call("admin/savePost", async (q: { id: number | null; body: BlogPostInput }) =>
  (q.id ? await api.put<{ post: BlogPost }>(`/admin/blog/${q.id}`, q.body) : await api.post<{ post: BlogPost }>("/admin/blog", q.body)).data.post,
);
/** Quiet draft autosave (no global "saving" spinner, no revision on the server). */
export const autosavePost = call("admin/autosavePost", async (q: { id: number; body: BlogPostInput }) => (await api.put<{ post: BlogPost }>(`/admin/blog/${q.id}`, { ...q.body, autosave: true })).data.post);
export const fetchRevisions = call("admin/revisions", async (postId: number) => (await api.get<{ revisions: BlogRevision[] }>(`/admin/blog/${postId}/revisions`)).data.revisions);
export const fetchRevision = call("admin/revision", async (q: { postId: number; id: number }) => (await api.get<{ snapshot: Record<string, unknown> }>(`/admin/blog/${q.postId}/revisions/${q.id}`)).data.snapshot);
/** Raw image bytes (already downsized in the browser) → optimized WebP sizes in Vercel Blob. */
export const uploadMedia = call("admin/uploadMedia", async (q: { blob: Blob; alt: string }) =>
  (await api.post<{ media: MediaImage }>("/admin/media", q.blob, { headers: { "Content-Type": q.blob.type || "image/webp", "X-Alt-Text": encodeURIComponent(q.alt) }, transformRequest: [(d) => d] })).data.media,
);
export const deletePost = call("admin/deletePost", async (id: number) => (await api.delete(`/admin/blog/${id}`), id));
export const saveTestimonial = call("admin/saveTestimonial", async (q: { id: number | null; body: Omit<Testimonial, "id"> }) =>
  (q.id ? await api.put<{ testimonial: Testimonial }>(`/admin/testimonials/${q.id}`, q.body) : await api.post<{ testimonial: Testimonial }>("/admin/testimonials", q.body)).data.testimonial,
);
export const deleteTestimonial = call("admin/deleteTestimonial", async (id: number) => (await api.delete(`/admin/testimonials/${id}`), id));
export const patchProduct = call("admin/patchProduct", async (q: { sku: string; patch: AdminProductPatch }) => (await api.patch<{ product: Product }>(`/admin/products/${q.sku}`, q.patch)).data.product);
export const saveCoupon = call("admin/saveCoupon", async (q: { id: number | null; body: CouponInput }) =>
  (q.id ? await api.put<{ coupon: Coupon }>(`/admin/coupons/${q.id}`, q.body) : await api.post<{ coupon: Coupon }>("/admin/coupons", q.body)).data.coupon,
);
export const deleteCoupon = call("admin/deleteCoupon", async (id: number) => (await api.delete(`/admin/coupons/${id}`), id));
export const saveSettings = call("admin/saveSettings", async (values: Partial<AdminSettings>) => (await api.put<{ settings: AdminSettings }>("/admin/settings", values)).data.settings);

export const inviteMember = call("admin/inviteMember", async (body: { email: string; first_name?: string; last_name?: string; role: AdminRole }) => (await api.post<{ admin: AdminMember }>("/admin/team", body)).data.admin);
export const updateMember = call("admin/updateMember", async (q: { id: number; patch: Partial<Pick<AdminMember, "role" | "active" | "first_name" | "last_name">> }) => (await api.patch<{ admin: AdminMember }>(`/admin/team/${q.id}`, q.patch)).data.admin);

const READS = [fetchStats, fetchOrder, fetchAvailabilityAdmin, fetchAdminPost, fetchProducts, fetchSettings] as const;
const WRITES = [patchOrder, patchBooking, saveRules, saveBlock, deleteBlock, patchContact, patchCorporate, savePost, deletePost, saveTestimonial, deleteTestimonial, patchProduct, saveSettings, saveCoupon, deleteCoupon, inviteMember, updateMember] as const;

const adminSlice = createSlice({
  name: "admin",
  initialState,
  reducers: {
    clearAdminError(s) {
      s.error = null;
    },
    clearPost(s) {
      s.post = null;
    },
  },
  extraReducers: (b) => {
    b.addCase(fetchStats.fulfilled, (s, a) => void (s.stats = a.payload))
      .addCase(fetchOrder.fulfilled, (s, a) => void (s.order = a.payload))
      .addCase(fetchAvailabilityAdmin.fulfilled, (s, a) => {
        s.rules = a.payload.rules;
        s.blocks = a.payload.blocks;
      })
      .addCase(fetchAdminPost.fulfilled, (s, a) => void (s.post = a.payload))
      .addCase(fetchProducts.fulfilled, (s, a) => void (s.products = a.payload))
      .addCase(fetchSettings.fulfilled, (s, a) => void (s.settings = a.payload))
      // Lists live in the server grids (gridSlice) and are re-fetched after a change.
      .addCase(patchOrder.fulfilled, (s, a) => void (s.order = a.payload))
      .addCase(saveRules.fulfilled, (s, a) => void (s.rules = a.payload))
      .addCase(saveBlock.fulfilled, (s, a) => {
        s.blocks = [...s.blocks.filter((x) => x.id !== a.payload.replaced), ...a.payload.blocks].sort((x, y) => x.starts_at.localeCompare(y.starts_at) || x.id - y.id);
      })
      .addCase(deleteBlock.fulfilled, (s, a) => {
        const target = s.blocks.find((x) => x.id === a.payload.id);
        s.blocks = s.blocks.filter((x) => x.id !== a.payload.id && !(a.payload.scope === "series" && target?.series_id && x.series_id === target.series_id && x.starts_at >= target.starts_at));
      })
      .addCase(savePost.fulfilled, (s, a) => void (s.post = a.payload))
      .addCase(autosavePost.fulfilled, (s, a) => void (s.post = a.payload))
      .addCase(patchProduct.fulfilled, (s, a) => {
        s.products = s.products.map((p) => (p.sku === a.payload.sku ? a.payload : p));
      })
      .addCase(saveSettings.fulfilled, (s, a) => void (s.settings = a.payload))
;
    // Generic loading / saving flags via matchers (a second addCase for the same type would throw).
    const prefix = (type: string) => type.slice(0, type.lastIndexOf("/"));
    b.addMatcher(isPending(...READS), (s, a) => {
      s.loading[prefix(a.type)] = true;
      s.error = null;
    })
      .addMatcher(isFulfilled(...READS), (s, a) => {
        s.loading[prefix(a.type)] = false;
        s.loaded[prefix(a.type)] = true;
      })
      .addMatcher(isRejected(...READS), (s, a) => {
        s.loading[prefix(a.type)] = false;
        s.loaded[prefix(a.type)] = true;
        s.error = (a.payload as string) || "errors.server";
      })
      .addMatcher(isPending(...WRITES), (s) => {
        s.saving = true;
        s.error = null;
      })
      .addMatcher(isFulfilled(...WRITES), (s) => {
        s.saving = false;
        s.savedAt = Date.now();
      })
      .addMatcher(isRejected(...WRITES), (s, a) => {
        s.saving = false;
        s.error = (a.payload as string) || "errors.server";
      });
  },
});

export const { clearAdminError, clearPost } = adminSlice.actions;
export default adminSlice.reducer;
