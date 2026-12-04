import { createAsyncThunk, createSlice, isFulfilled, isPending, isRejected } from "@reduxjs/toolkit";
import type {
  AdminMember,
  AdminOrderPatch,
  AdminRole,
  AdminProductPatch,
  AdminSettings,
  AdminStats,
  AvailabilityBlock,
  AvailabilityRule,
  BlogPost,
  BlogPostSummary,
  Booking,
  BookingStatus,
  ContactMessage,
  CorporateLead,
  Coupon,
  CouponInput,
  Lead,
  Order,
  Product,
  Testimonial,
} from "@shared/api";
import { api, formatAxiosError } from "@/lib/api";

type State = {
  stats: AdminStats | null;
  orders: Order[];
  order: Order | null;
  bookings: Booking[];
  bookingsScope: "upcoming" | "past";
  rules: AvailabilityRule[];
  blocks: AvailabilityBlock[];
  leads: Lead[];
  contact: ContactMessage[];
  corporate: CorporateLead[];
  posts: BlogPostSummary[];
  post: BlogPost | null;
  testimonials: Testimonial[];
  products: Product[];
  settings: AdminSettings | null;
  coupons: Coupon[];
  team: AdminMember[];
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
  orders: [],
  order: null,
  bookings: [],
  bookingsScope: "upcoming",
  rules: [],
  blocks: [],
  leads: [],
  contact: [],
  corporate: [],
  posts: [],
  team: [],
  post: null,
  testimonials: [],
  products: [],
  settings: null,
  coupons: [],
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
export const fetchOrders = call("admin/orders", async (status: string) => (await api.get<{ orders: Order[] }>("/admin/orders", { params: status ? { status } : {} })).data.orders);
export const fetchOrder = call("admin/order", async (id: number) => (await api.get<{ order: Order }>(`/admin/orders/${id}`)).data.order);
export const fetchBookings = call("admin/bookings", async (scope: "upcoming" | "past") => (await api.get<{ bookings: Booking[] }>("/admin/bookings", { params: { scope } })).data.bookings);
export const fetchAvailabilityAdmin = call("admin/availability", async () => (await api.get<{ rules: AvailabilityRule[]; blocks: AvailabilityBlock[] }>("/admin/availability")).data);
export const fetchLeads = call("admin/leads", async () => (await api.get<{ leads: Lead[] }>("/admin/leads")).data.leads);
export const fetchMessages = call("admin/messages", async () => (await api.get<{ contact: ContactMessage[]; corporate: CorporateLead[] }>("/admin/messages")).data);
export const fetchAdminPosts = call("admin/posts", async () => (await api.get<{ posts: BlogPostSummary[] }>("/admin/blog")).data.posts);
export const fetchAdminPost = call("admin/post", async (id: number) => (await api.get<{ post: BlogPost }>(`/admin/blog/${id}`)).data.post);
export const fetchTestimonials = call("admin/testimonials", async () => (await api.get<{ testimonials: Testimonial[] }>("/admin/testimonials")).data.testimonials);
export const fetchProducts = call("admin/products", async () => (await api.get<{ products: Product[] }>("/admin/products")).data.products);
export const fetchCoupons = call("admin/coupons", async () => (await api.get<{ coupons: Coupon[] }>("/admin/coupons")).data.coupons);
export const fetchSettings = call("admin/settings", async () => (await api.get<{ settings: AdminSettings }>("/admin/settings")).data.settings);

// ── Writes ──
export const patchOrder = call("admin/patchOrder", async (q: { id: number; patch: AdminOrderPatch }) => (await api.patch<{ order: Order }>(`/admin/orders/${q.id}`, q.patch)).data.order);
export const patchBooking = call("admin/patchBooking", async (q: { id: number; status: BookingStatus; reason?: string }) => (await api.patch<{ booking: Booking }>(`/admin/bookings/${q.id}`, q)).data.booking);
export const saveRules = call("admin/saveRules", async (rules: AvailabilityRule[]) => (await api.put<{ rules: AvailabilityRule[] }>("/admin/availability", { rules })).data.rules);
export const addBlock = call("admin/addBlock", async (b: { starts_at: string; ends_at: string; reason: string }) => (await api.post<{ block: AvailabilityBlock }>("/admin/availability/blocks", b)).data.block);
export const deleteBlock = call("admin/deleteBlock", async (id: number) => (await api.delete(`/admin/availability/blocks/${id}`), id));
export const patchContact = call("admin/patchContact", async (q: { id: number; status: ContactMessage["status"] }) => (await api.patch(`/admin/contact/${q.id}`, { status: q.status }), q));
export const patchCorporate = call("admin/patchCorporate", async (q: { id: number; status: CorporateLead["status"] }) => (await api.patch(`/admin/corporate/${q.id}`, { status: q.status }), q));
export const savePost = call("admin/savePost", async (q: { id: number | null; body: Partial<BlogPost> }) =>
  (q.id ? await api.put<{ post: BlogPost }>(`/admin/blog/${q.id}`, q.body) : await api.post<{ post: BlogPost }>("/admin/blog", q.body)).data.post,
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

export const fetchTeam = call("admin/team", async () => (await api.get<{ admins: AdminMember[] }>("/admin/team")).data.admins);
export const inviteMember = call("admin/inviteMember", async (body: { email: string; first_name?: string; last_name?: string; role: AdminRole }) => (await api.post<{ admin: AdminMember }>("/admin/team", body)).data.admin);
export const updateMember = call("admin/updateMember", async (q: { id: number; patch: Partial<Pick<AdminMember, "role" | "active" | "first_name" | "last_name">> }) => (await api.patch<{ admin: AdminMember }>(`/admin/team/${q.id}`, q.patch)).data.admin);

const READS = [fetchStats, fetchOrders, fetchOrder, fetchBookings, fetchAvailabilityAdmin, fetchLeads, fetchMessages, fetchAdminPosts, fetchAdminPost, fetchTestimonials, fetchProducts, fetchSettings, fetchCoupons, fetchTeam] as const;
const WRITES = [patchOrder, patchBooking, saveRules, addBlock, deleteBlock, patchContact, patchCorporate, savePost, deletePost, saveTestimonial, deleteTestimonial, patchProduct, saveSettings, saveCoupon, deleteCoupon, inviteMember, updateMember] as const;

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
      .addCase(fetchOrders.fulfilled, (s, a) => void (s.orders = a.payload))
      .addCase(fetchOrder.fulfilled, (s, a) => void (s.order = a.payload))
      .addCase(fetchBookings.fulfilled, (s, a) => {
        s.bookings = a.payload;
        s.bookingsScope = a.meta.arg;
      })
      .addCase(fetchAvailabilityAdmin.fulfilled, (s, a) => {
        s.rules = a.payload.rules;
        s.blocks = a.payload.blocks;
      })
      .addCase(fetchLeads.fulfilled, (s, a) => void (s.leads = a.payload))
      .addCase(fetchMessages.fulfilled, (s, a) => {
        s.contact = a.payload.contact;
        s.corporate = a.payload.corporate;
      })
      .addCase(fetchAdminPosts.fulfilled, (s, a) => void (s.posts = a.payload))
      .addCase(fetchAdminPost.fulfilled, (s, a) => void (s.post = a.payload))
      .addCase(fetchTestimonials.fulfilled, (s, a) => void (s.testimonials = a.payload))
      .addCase(fetchProducts.fulfilled, (s, a) => void (s.products = a.payload))
      .addCase(fetchSettings.fulfilled, (s, a) => void (s.settings = a.payload))
      .addCase(patchOrder.fulfilled, (s, a) => {
        s.order = a.payload;
        s.orders = s.orders.map((o) => (o.id === a.payload.id ? a.payload : o));
      })
      .addCase(patchBooking.fulfilled, (s, a) => {
        s.bookings = s.bookings.map((x) => (x.id === a.payload.id ? a.payload : x));
      })
      .addCase(saveRules.fulfilled, (s, a) => void (s.rules = a.payload))
      .addCase(addBlock.fulfilled, (s, a) => void s.blocks.push(a.payload))
      .addCase(deleteBlock.fulfilled, (s, a) => void (s.blocks = s.blocks.filter((x) => x.id !== a.payload)))
      .addCase(patchContact.fulfilled, (s, a) => {
        s.contact = s.contact.map((m) => (m.id === a.payload.id ? { ...m, status: a.payload.status } : m));
      })
      .addCase(patchCorporate.fulfilled, (s, a) => {
        s.corporate = s.corporate.map((m) => (m.id === a.payload.id ? { ...m, status: a.payload.status } : m));
      })
      .addCase(savePost.fulfilled, (s, a) => void (s.post = a.payload))
      .addCase(deletePost.fulfilled, (s, a) => void (s.posts = s.posts.filter((p) => p.id !== a.payload)))
      .addCase(saveTestimonial.fulfilled, (s, a) => {
        const i = s.testimonials.findIndex((x) => x.id === a.payload.id);
        if (i >= 0) s.testimonials[i] = a.payload;
        else s.testimonials.push(a.payload);
      })
      .addCase(deleteTestimonial.fulfilled, (s, a) => void (s.testimonials = s.testimonials.filter((x) => x.id !== a.payload)))
      .addCase(patchProduct.fulfilled, (s, a) => {
        s.products = s.products.map((p) => (p.sku === a.payload.sku ? a.payload : p));
      })
      .addCase(saveSettings.fulfilled, (s, a) => void (s.settings = a.payload))
      .addCase(fetchCoupons.fulfilled, (s, a) => void (s.coupons = a.payload))
      .addCase(saveCoupon.fulfilled, (s, a) => {
        const i = s.coupons.findIndex((c) => c.id === a.payload.id);
        if (i >= 0) s.coupons[i] = a.payload;
        else s.coupons.unshift(a.payload);
      })
      .addCase(deleteCoupon.fulfilled, (s, a) => void (s.coupons = s.coupons.filter((c) => c.id !== a.payload)))
      .addCase(fetchTeam.fulfilled, (s, a) => void (s.team = a.payload))
      .addCase(inviteMember.fulfilled, (s, a) => void s.team.push(a.payload))
      .addCase(updateMember.fulfilled, (s, a) => {
        s.team = s.team.map((m) => (m.id === a.payload.id ? a.payload : m));
      });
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
