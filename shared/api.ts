/**
 * Types shared by client/ and api/index.ts.
 * The API may only `import type` from here (Vercel bundles api/index.ts alone).
 * Pure helpers used by both sides live in client/lib and are duplicated inline in the API.
 */

export type Actor = "customer" | "admin";
export type UserRole = "customer" | "admin";
/** Staff roles (table `admins`). owner: everything incl. team, prices, settings · admin: operations · content: blog + testimonials. */
export type AdminRole = "owner" | "admin" | "content";
export const ADMIN_ROLES: AdminRole[] = ["owner", "admin", "content"];

export interface AuthUser {
  id: number;
  email: string;
  first_name: string | null;
  last_name: string | null;
  phone: string | null;
  /** "customer" for customer sessions; the staff role for admin sessions. */
  role: "customer" | AdminRole;
}

export interface AdminMember {
  id: number;
  email: string;
  first_name: string | null;
  last_name: string | null;
  role: AdminRole;
  active: boolean;
  last_login_at: string | null;
  created_at: string;
}

export interface OtpRequestBody {
  email: string;
  actor: Actor;
  first_name?: string;
  last_name?: string;
  phone?: string;
  /** Honeypot: must stay empty. */
  website?: string;
}

export interface OtpVerifyBody {
  email: string;
  code: string;
  actor: Actor;
}

export interface AuthResponse {
  user: AuthUser;
}

// ── Catalog ──────────────────────────────────────────────────────────────────
export type ProductKind = "book" | "service";
export type Billing = "one_time" | "monthly";

export interface Product {
  id: number;
  sku: string;
  kind: ProductKind;
  name: string;
  description: string | null;
  price_cents: number;
  compare_at_cents: number | null;
  billing: Billing;
  duration_min: number | null;
  is_physical: boolean;
  includes_digital: boolean;
  /** Bundle: the consultation that comes with it (pick a slot at checkout). */
  includes_session_sku: string | null;
  features: string[];
  popular: boolean;
  active: boolean;
  sort_order: number;
}

export interface PublicSettings {
  whatsapp_number: string;
  contact_email: string;
  social_instagram: string;
  social_facebook: string;
  social_linkedin: string;
  social_youtube: string;
  social_tiktok: string;
}

export interface Testimonial {
  id: number;
  first_name: string;
  city: string | null;
  quote: string;
  photo_url: string | null;
  permission_confirmed: boolean;
  published: boolean;
  sort_order: number;
}

export interface PublicSiteResponse {
  products: Product[];
  testimonials: Testimonial[];
  settings: PublicSettings;
}

// ── Blog ─────────────────────────────────────────────────────────────────────
export type BlogCategory = "ahorro" | "inversion" | "deudas" | "retiro" | "habitos";
export type BlogCta = "libro" | "consulta" | "capitulo";
export type BlogStatus = "draft" | "scheduled" | "published";

/** An optimized image in Vercel Blob (api/index.ts processImage): WebP widths + a 1200×630 share crop. */
export interface MediaImage {
  id: number;
  src: string;
  srcset: string;
  width: number;
  height: number;
  alt: string | null;
  og_url: string | null;
}

export interface TocItem {
  id: string;
  text: string;
  level: 2 | 3;
}

export interface BlogPost {
  id: number;
  slug: string;
  title: string;
  excerpt: string;
  /** Legacy posts (before the rich editor); new and edited posts use body_html. */
  body_md: string;
  /** Sanitized HTML (headings carry ids for the table of contents). */
  body_html: string;
  category: BlogCategory;
  cover_url: string | null;
  cover_alt: string | null;
  cover: MediaImage | null;
  cta: BlogCta;
  status: BlogStatus;
  published_at: string | null;
  scheduled_at: string | null;
  updated_at: string;
  seo_title: string | null;
  seo_description: string | null;
  focus_keyword: string | null;
  tags: BlogTag[];
  word_count: number;
  reading_minutes: number;
  toc: TocItem[];
  /** Admin only: the editor copy with internal notes (null when there are none). */
  editor_html?: string | null;
}

/** Shareable, private preview of an unpublished version (POST /api/admin/blog/preview). */
export interface BlogPreviewLink {
  url: string;
  expires_at: string;
  /** Internal links in the text that lead nowhere. */
  broken_links: string[];
}

export interface BlogPreviewResponse {
  post: BlogPost;
  related: BlogPostSummary[];
  seo: { title: string; description: string; image: string | null; image_alt: string; json_ld: object };
  expires_at: string;
}

export interface BlogTag {
  slug: string;
  name: string;
}

export type BlogPostSummary = Omit<BlogPost, "body_md" | "body_html" | "toc">;

/** What the editor sends. Tags are names (created on the fly); cover by media id or URL. */
export interface BlogPostInput {
  title: string;
  slug?: string;
  excerpt: string;
  body_html: string;
  category: BlogCategory;
  cover_url?: string | null;
  cover_alt?: string | null;
  cover_media_id?: number | null;
  cta: BlogCta;
  status: BlogStatus;
  scheduled_at?: string | null;
  seo_title?: string | null;
  seo_description?: string | null;
  focus_keyword?: string | null;
  tags?: string[];
  /** Optimistic locking: the updated_at the editor loaded; a newer one on the server → 409. */
  expected_updated_at?: string | null;
  /** Autosave of a draft: no revision snapshot. */
  autosave?: boolean;
}

export interface BlogRevision {
  id: number;
  created_at: string;
  admin_name: string | null;
  title: string;
}

export interface BlogListResponse {
  posts: BlogPostSummary[];
  total: number;
  page: number;
  page_size: number;
}

// ── Scheduling ───────────────────────────────────────────────────────────────
export interface DaySlots {
  /** Local date in America/Mexico_City, YYYY-MM-DD. */
  date: string;
  /** Slot start instants (ISO, UTC). */
  slots: string[];
}

export interface AvailabilityResponse {
  timezone: "America/Mexico_City";
  duration_min: number;
  days: DaySlots[];
}

export interface AvailabilityRule {
  id?: number;
  weekday: number;
  start_time: string;
  end_time: string;
}

export const BLOCK_KINDS = ["vacation", "personal", "event", "training", "health", "other"] as const;
export type BlockKind = (typeof BLOCK_KINDS)[number];

export interface AvailabilityBlock {
  id: number;
  starts_at: string;
  ends_at: string;
  /** Internal note: never shown to customers. */
  reason: string | null;
  kind: BlockKind;
  /** Whole local days (CDMX): starts/ends at midnight. */
  all_day: boolean;
  /** Occurrences created together by "repeat weekly" share it. */
  series_id: string | null;
}

/** Block form, in CDMX wall time. All-day: dates inclusive, times ignored. */
export interface BlockInput {
  kind: BlockKind;
  all_day: boolean;
  start_date: string;
  end_date: string;
  start_time?: string;
  end_time?: string;
  reason?: string;
  /** Weekly repeat (create only): weekdays 0=Sun…6, until YYYY-MM-DD inclusive. */
  repeat?: { weekdays: number[]; until: string } | null;
  /** What to do with confirmed sessions inside the block (required when there are any). */
  conflicts?: "keep" | "cancel";
}

export interface BlockPreview {
  occurrences: number;
  conflicts: Booking[];
}

export type CalendarEventType = "booking" | "hold" | "order" | "block" | "post";
export interface CalendarEvent {
  id: string;
  type: CalendarEventType;
  ref_id: number;
  starts_at: string;
  ends_at: string;
  title: string;
  subtitle: string | null;
  /** booking/order/post status, or the block kind. */
  status: string;
  all_day: boolean;
  amount_cents: number | null;
  href: string | null;
  /** Blocks only: the weekly series it belongs to. */
  series_id?: string | null;
}

export interface CalendarResponse {
  from: string;
  to: string;
  events: CalendarEvent[];
  rules: AvailabilityRule[];
  /** Layers this admin's role can see. */
  layers: CalendarEventType[];
}

export type BookingStatus = "pending_payment" | "confirmed" | "completed" | "cancelled" | "no_show" | "expired";

export interface Booking {
  id: number;
  user_id: number;
  product_id: number;
  product_name: string;
  order_id: number | null;
  starts_at: string;
  ends_at: string;
  status: BookingStatus;
  goal: string | null;
  meeting_url: string | null;
  reschedule_count: number;
  customer_name?: string;
  customer_email?: string;
  customer_phone?: string | null;
  created_at: string;
}

export interface ManageBookingResponse {
  booking: Booking;
  can_change: boolean;
  min_notice_hours: number;
}

// ── Orders & checkout ────────────────────────────────────────────────────────
export type OrderStatus = "pending" | "paid" | "fulfilled" | "shipped" | "cancelled" | "refunded" | "expired";

export interface ShippingAddress {
  street: string;
  ext_number: string;
  int_number?: string;
  neighborhood: string;
  city: string;
  state: string;
  postal_code: string;
  references?: string;
}

export interface InvoiceRequest {
  rfc: string;
  legal_name: string;
  tax_regime: string;
  postal_code: string;
  cfdi_use: string;
}

export interface CheckoutRequest {
  sku: string;
  /** Optional coupon; the server re-validates it and computes the price. */
  coupon_code?: string;
  contact: { first_name: string; last_name: string; phone: string };
  shipping?: ShippingAddress;
  needs_invoice?: boolean;
  invoice?: InvoiceRequest;
  /** Products with a consultation (services, bundle): the chosen slot. */
  starts_at?: string;
  goal?: string;
  marketing_opt_in?: boolean;
  accept_terms: boolean;
}

export type PaymentMethodKind = "card" | "oxxo";

/** Order created + Stripe payment ready: the client mounts the Payment Element with `client_secret`. */
export interface CheckoutResponse {
  order_number: string;
  /** Free order (100% coupon): already fulfilled, no payment step. */
  free: boolean;
  client_secret: string;
  publishable_key: string;
  amount_cents: number;
  methods: PaymentMethodKind[];
  /** Consultations: the slot is held until this time while the client pays. */
  hold_expires_at: string | null;
}

export interface OrderItem {
  sku: string;
  name: string;
  unit_price_cents: number;
  quantity: number;
}

export interface Order {
  id: number;
  order_number: string;
  kind: ProductKind;
  status: OrderStatus;
  currency: "MXN";
  subtotal_cents: number;
  discount_cents: number;
  coupon_code: string | null;
  shipping_cents: number;
  total_cents: number;
  contact_name: string;
  contact_email: string;
  contact_phone: string | null;
  shipping: ShippingAddress | null;
  carrier: string | null;
  tracking_number: string | null;
  shipped_at: string | null;
  needs_invoice: boolean;
  invoice: InvoiceRequest | null;
  invoice_sent_at: string | null;
  payment_method: string | null;
  paid_at: string | null;
  notes: string | null;
  items: OrderItem[];
  booking: Booking | null;
  /** Digital editions the order unlocks (only once paid). */
  downloads: DownloadAsset[];
  /** Books read online ("Mis libros") that this order unlocked. */
  ebooks: Array<{ slug: string; title: string }>;
  created_at: string;
}

export type DownloadFormat = "pdf" | "epub" | "mobi";
export interface DownloadAsset {
  format: DownloadFormat;
  available: boolean;
}

export interface CheckoutConfirmResponse {
  order: Order;
  /** Live Stripe status when the order was still pending ("processing" = OXXO voucher waiting). */
  payment_status: "paid" | "processing" | "requires_payment" | "canceled" | null;
}

// ── Leads & forms ────────────────────────────────────────────────────────────
export type LeadSource = "free_chapter" | "newsletter" | "checkout" | "contact";
export type LeadStatus = "pending" | "confirmed" | "unsubscribed";

export interface LeadRequest {
  email: string;
  first_name?: string;
  source: "free_chapter" | "newsletter";
  website?: string;
}

export interface Lead {
  id: number;
  email: string;
  first_name: string | null;
  source: LeadSource;
  status: LeadStatus;
  nurture_step: number;
  confirmed_at: string | null;
  created_at: string;
}

export type ContactTopic = "consulta" | "libro" | "empresas" | "otro";
export interface ContactRequest {
  name: string;
  email: string;
  phone?: string;
  topic: ContactTopic;
  message: string;
  website?: string;
}

export interface ContactMessage extends Omit<ContactRequest, "website"> {
  id: number;
  status: "new" | "replied" | "archived";
  created_at: string;
}

export type EmployeesRange = "1-50" | "51-200" | "201-500" | "500+";
export type CorporateFormat = "presencial" | "en_linea" | "platica" | "multisesion";
export interface CorporateRequest {
  company: string;
  contact_name: string;
  email: string;
  phone?: string;
  employees_range: EmployeesRange;
  format: CorporateFormat;
  topics: string[];
  tentative_date?: string;
  city: string;
  message?: string;
  website?: string;
}

export interface CorporateLead extends Omit<CorporateRequest, "website"> {
  id: number;
  status: "new" | "quoted" | "won" | "lost" | "archived";
  created_at: string;
}

// ── Admin ────────────────────────────────────────────────────────────────────
export interface AdminStats {
  revenue_month_cents: number;
  orders_paid_month: number;
  orders_to_ship: number;
  invoices_pending: number;
  upcoming_bookings: number;
  leads_confirmed: number;
  leads_month: number;
  messages_new: number;
}

export interface AdminOrderPatch {
  status?: OrderStatus;
  carrier?: string;
  tracking_number?: string;
  invoice_sent?: boolean;
  notes?: string;
}

export interface AdminProductPatch {
  name?: string;
  description?: string | null;
  price_cents?: number;
  compare_at_cents?: number | null;
  features?: string[];
  popular?: boolean;
  active?: boolean;
}

export type SettingKey =
  | "meeting_url"
  | "admin_notify_email"
  | "whatsapp_number"
  | "contact_email"
  | "social_instagram"
  | "social_facebook"
  | "social_linkedin"
  | "social_youtube"
  | "social_tiktok"
  | "free_chapter_url"
  | "asset_pdf_url"
  | "asset_epub_url"
  | "asset_mobi_url"
  | "booking_min_notice_hours"
  | "booking_max_days_ahead";

export type AdminSettings = Record<SettingKey, string>;

export interface ApiError {
  /** i18n key (errors.* / validation.*) or a plain message. */
  error: string;
}

// ── Coupons ──────────────────────────────────────────────────────────────────
export type CouponDiscountType = "percent" | "fixed";
export type CouponScope = "all" | "books" | "services" | "products";

export interface Coupon {
  id: number;
  code: string;
  description: string | null;
  discount_type: CouponDiscountType;
  /** percent: 1-100 · fixed: centavos MXN */
  discount_value: number;
  applies_to: CouponScope;
  product_skus: string[];
  starts_at: string | null;
  expires_at: string | null;
  max_uses: number | null;
  once_per_customer: boolean;
  min_purchase_cents: number | null;
  active: boolean;
  uses_count: number;
  created_at: string;
}

export type CouponInput = Omit<Coupon, "id" | "uses_count" | "created_at">;

export interface CouponPreviewRequest {
  sku: string;
  code: string;
}

/** What the customer would pay with the coupon (server-computed). */
export interface CouponPreview {
  code: string;
  description: string | null;
  subtotal_cents: number;
  discount_cents: number;
  total_cents: number;
  /** total is $0: no payment step. */
  free: boolean;
  /** The total was raised to Stripe's $10 MXN minimum. */
  min_charge_applied: boolean;
  /** Monthly products: the discount applies to the first month only. */
  first_month_only: boolean;
}

// ── Digital books (online reader) ──

export interface Ebook {
  id: number;
  slug: string;
  title: string;
  subtitle: string | null;
  cover_url: string | null;
  pages: number | null;
  bytes: number;
  has_file: boolean;
  allow_download: boolean;
  active: boolean;
  /** Buying any of these products unlocks the book. */
  product_ids: number[];
  readers: number;
  updated_at: string;
}

export interface EbookInput {
  title: string;
  slug?: string;
  subtitle?: string | null;
  cover_url?: string | null;
  allow_download: boolean;
  active: boolean;
  product_ids: number[];
  /** A freshly uploaded PDF (from /admin/ebooks/upload-token). */
  file_path?: string | null;
  pages?: number | null;
}

export type EbookUploadTicket = { mode: "blob"; pathname: string; token: string; access: "private" | "public" } | { mode: "direct"; pathname: string; url: string };

export interface EbookReader {
  access_id: number;
  user_id: number;
  email: string;
  name: string;
  source: "purchase" | "grant";
  order_number: string | null;
  created_at: string;
  last_read_at: string | null;
  last_page: number;
  devices: number;
  revoked: boolean;
}

/** A book in "Mi cuenta → Mis libros". */
export interface MyEbook {
  slug: string;
  title: string;
  subtitle: string | null;
  cover_url: string | null;
  pages: number | null;
  allow_download: boolean;
  last_page: number;
  last_read_at: string | null;
}

/** What the reader needs to open a book (the bytes come in ranges from /data). */
export interface ReaderSession extends MyEbook {
  bytes: number;
  /** Max bytes per range request. */
  chunk: number;
  /** Stamped faintly on every page. */
  watermark: string;
}
