-- Silvia Mercado · initial schema (TiDB Cloud Serverless / MySQL 8.0 compatible)
-- Money is stored in centavos (INT) and always MXN. Times are UTC (DATETIME, pool timezone "Z").

-- ── Settings ────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS system_settings (
  setting_key   VARCHAR(100) NOT NULL PRIMARY KEY,
  setting_value TEXT NULL,
  description   VARCHAR(255) NULL,
  updated_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

-- ── People & passwordless auth ──────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS users (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  email             VARCHAR(190) NOT NULL,
  first_name        VARCHAR(80)  NULL,
  last_name         VARCHAR(80)  NULL,
  phone             VARCHAR(30)  NULL,
  role              ENUM('customer','admin') NOT NULL DEFAULT 'customer',
  marketing_opt_in  TINYINT(1) NOT NULL DEFAULT 0,
  last_login_at     DATETIME NULL,
  created_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_users_email (email),
  KEY idx_users_role (role)
) DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS otp_codes (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id      BIGINT UNSIGNED NOT NULL,
  code_hash    CHAR(64) NOT NULL,
  purpose      ENUM('login','checkout') NOT NULL DEFAULT 'login',
  attempts     TINYINT UNSIGNED NOT NULL DEFAULT 0,
  expires_at   DATETIME NOT NULL,
  consumed_at  DATETIME NULL,
  ip_address   VARCHAR(64) NULL,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_otp_user_created (user_id, created_at),
  CONSTRAINT fk_otp_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sessions (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id     BIGINT UNSIGNED NOT NULL,
  token_hash  CHAR(64) NOT NULL,
  expires_at  DATETIME NOT NULL,
  ip_address  VARCHAR(64) NULL,
  user_agent  VARCHAR(255) NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_sessions_token (token_hash),
  KEY idx_sessions_user (user_id),
  KEY idx_sessions_expires (expires_at),
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

-- ── Catalog (book formats + consultation services) ──────────────────────────
CREATE TABLE IF NOT EXISTS products (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  sku            VARCHAR(60) NOT NULL,
  kind           ENUM('book','service') NOT NULL,
  name           VARCHAR(120) NOT NULL,
  description    VARCHAR(500) NULL,
  price_cents    INT UNSIGNED NOT NULL,
  compare_at_cents INT UNSIGNED NULL,
  billing        ENUM('one_time','monthly') NOT NULL DEFAULT 'one_time',
  duration_min   SMALLINT UNSIGNED NULL,
  is_physical    TINYINT(1) NOT NULL DEFAULT 0,
  includes_digital TINYINT(1) NOT NULL DEFAULT 0,
  includes_session_sku VARCHAR(60) NULL,
  features_json  JSON NULL,
  popular        TINYINT(1) NOT NULL DEFAULT 0,
  active         TINYINT(1) NOT NULL DEFAULT 1,
  sort_order     SMALLINT NOT NULL DEFAULT 0,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_products_sku (sku),
  KEY idx_products_kind (kind, active, sort_order)
) DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

-- ── Scheduling ──────────────────────────────────────────────────────────────
-- Weekly opening hours in America/Mexico_City local time (weekday 0 = Sunday).
CREATE TABLE IF NOT EXISTS availability_rules (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  weekday     TINYINT UNSIGNED NOT NULL,
  start_time  TIME NOT NULL,
  end_time    TIME NOT NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_avail_weekday (weekday)
) DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

-- Days off / blocked ranges (UTC).
CREATE TABLE IF NOT EXISTS availability_blocks (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  starts_at   DATETIME NOT NULL,
  ends_at     DATETIME NOT NULL,
  reason      VARCHAR(160) NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_blocks_range (starts_at, ends_at)
) DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS orders (
  id                   BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  order_number         VARCHAR(20) NOT NULL,
  user_id              BIGINT UNSIGNED NOT NULL,
  kind                 ENUM('book','service') NOT NULL,
  status               ENUM('pending','paid','fulfilled','shipped','cancelled','refunded','expired') NOT NULL DEFAULT 'pending',
  currency             CHAR(3) NOT NULL DEFAULT 'MXN',
  subtotal_cents       INT UNSIGNED NOT NULL,
  shipping_cents       INT UNSIGNED NOT NULL DEFAULT 0,
  total_cents          INT UNSIGNED NOT NULL,
  contact_name         VARCHAR(160) NOT NULL,
  contact_email        VARCHAR(190) NOT NULL,
  contact_phone        VARCHAR(30) NULL,
  -- Shipping (physical editions)
  ship_street          VARCHAR(190) NULL,
  ship_ext_number      VARCHAR(30) NULL,
  ship_int_number      VARCHAR(30) NULL,
  ship_neighborhood    VARCHAR(120) NULL,
  ship_city            VARCHAR(120) NULL,
  ship_state           VARCHAR(80) NULL,
  ship_postal_code     VARCHAR(10) NULL,
  ship_references      VARCHAR(255) NULL,
  carrier              VARCHAR(60) NULL,
  tracking_number      VARCHAR(80) NULL,
  shipped_at           DATETIME NULL,
  -- CFDI invoicing request (issued manually by Silvia)
  needs_invoice        TINYINT(1) NOT NULL DEFAULT 0,
  invoice_rfc          VARCHAR(13) NULL,
  invoice_legal_name   VARCHAR(190) NULL,
  invoice_tax_regime   VARCHAR(10) NULL,
  invoice_postal_code  VARCHAR(5) NULL,
  invoice_cfdi_use     VARCHAR(10) NULL,
  invoice_sent_at      DATETIME NULL,
  -- Payment
  stripe_session_id    VARCHAR(255) NULL,
  stripe_payment_intent VARCHAR(255) NULL,
  stripe_subscription_id VARCHAR(255) NULL,
  payment_method       VARCHAR(30) NULL,
  paid_at              DATETIME NULL,
  notes                TEXT NULL,
  created_at           DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at           DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_orders_number (order_number),
  UNIQUE KEY uq_orders_stripe_session (stripe_session_id),
  KEY idx_orders_user (user_id, created_at),
  KEY idx_orders_status (status, created_at),
  CONSTRAINT fk_orders_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT
) DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS order_items (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  order_id          BIGINT UNSIGNED NOT NULL,
  product_id        BIGINT UNSIGNED NOT NULL,
  sku               VARCHAR(60) NOT NULL,
  name              VARCHAR(120) NOT NULL,
  unit_price_cents  INT UNSIGNED NOT NULL,
  quantity          SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  KEY idx_items_order (order_id),
  CONSTRAINT fk_items_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  CONSTRAINT fk_items_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT
) DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS bookings (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id           BIGINT UNSIGNED NOT NULL,
  product_id        BIGINT UNSIGNED NOT NULL,
  order_id          BIGINT UNSIGNED NULL,
  starts_at         DATETIME NOT NULL,
  ends_at           DATETIME NOT NULL,
  status            ENUM('pending_payment','confirmed','completed','cancelled','no_show','expired') NOT NULL DEFAULT 'pending_payment',
  goal              VARCHAR(1000) NULL,
  manage_token_hash CHAR(64) NOT NULL,
  meeting_url       VARCHAR(500) NULL,
  hold_expires_at   DATETIME NULL,
  reminder_sent_at  DATETIME NULL,
  cancelled_at      DATETIME NULL,
  cancel_reason     VARCHAR(255) NULL,
  reschedule_count  TINYINT UNSIGNED NOT NULL DEFAULT 0,
  created_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_bookings_manage (manage_token_hash),
  KEY idx_bookings_start (starts_at, status),
  KEY idx_bookings_user (user_id, starts_at),
  KEY idx_bookings_order (order_id),
  CONSTRAINT fk_bookings_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_bookings_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT,
  CONSTRAINT fk_bookings_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE SET NULL
) DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

-- Signed, expiring download links for digital editions.
CREATE TABLE IF NOT EXISTS download_tokens (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  order_id        BIGINT UNSIGNED NOT NULL,
  token_hash      CHAR(64) NOT NULL,
  asset_key       VARCHAR(40) NOT NULL,
  expires_at      DATETIME NOT NULL,
  download_count  INT UNSIGNED NOT NULL DEFAULT 0,
  max_downloads   INT UNSIGNED NOT NULL DEFAULT 10,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_download_token (token_hash),
  KEY idx_download_order (order_id),
  CONSTRAINT fk_download_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
) DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

-- Stripe webhook idempotency.
CREATE TABLE IF NOT EXISTS stripe_events (
  event_id     VARCHAR(255) NOT NULL PRIMARY KEY,
  type         VARCHAR(80) NOT NULL,
  processed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

-- ── Marketing ───────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS leads (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  email               VARCHAR(190) NOT NULL,
  first_name          VARCHAR(80) NULL,
  source              ENUM('free_chapter','newsletter','checkout','contact') NOT NULL,
  status              ENUM('pending','confirmed','unsubscribed') NOT NULL DEFAULT 'pending',
  confirm_token_hash  CHAR(64) NULL,
  unsubscribe_token   CHAR(32) NOT NULL,
  confirmed_at        DATETIME NULL,
  unsubscribed_at     DATETIME NULL,
  nurture_step        TINYINT UNSIGNED NOT NULL DEFAULT 0,
  nurture_last_at     DATETIME NULL,
  ip_address          VARCHAR(64) NULL,
  created_at          DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_leads_email (email),
  UNIQUE KEY uq_leads_unsub (unsubscribe_token),
  KEY idx_leads_confirm (confirm_token_hash),
  KEY idx_leads_nurture (status, nurture_step, nurture_last_at)
) DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS contact_messages (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name        VARCHAR(160) NOT NULL,
  email       VARCHAR(190) NOT NULL,
  phone       VARCHAR(30) NULL,
  topic       ENUM('consulta','libro','empresas','otro') NOT NULL,
  message     TEXT NOT NULL,
  status      ENUM('new','replied','archived') NOT NULL DEFAULT 'new',
  ip_address  VARCHAR(64) NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_contact_status (status, created_at)
) DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS corporate_requests (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  company         VARCHAR(160) NOT NULL,
  contact_name    VARCHAR(160) NOT NULL,
  email           VARCHAR(190) NOT NULL,
  phone           VARCHAR(30) NULL,
  employees_range ENUM('1-50','51-200','201-500','500+') NOT NULL,
  format          ENUM('presencial','en_linea','platica','multisesion') NOT NULL,
  topics_json     JSON NULL,
  tentative_date  DATE NULL,
  city            VARCHAR(120) NOT NULL,
  message         TEXT NULL,
  status          ENUM('new','quoted','won','lost','archived') NOT NULL DEFAULT 'new',
  ip_address      VARCHAR(64) NULL,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_corporate_status (status, created_at)
) DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

-- Real testimonials only (with the client's permission).
CREATE TABLE IF NOT EXISTS testimonials (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  first_name    VARCHAR(80) NOT NULL,
  city          VARCHAR(120) NULL,
  quote         VARCHAR(1000) NOT NULL,
  photo_url     VARCHAR(500) NULL,
  permission_confirmed TINYINT(1) NOT NULL DEFAULT 0,
  published     TINYINT(1) NOT NULL DEFAULT 0,
  sort_order    SMALLINT NOT NULL DEFAULT 0,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_testimonials_published (published, sort_order)
) DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS blog_posts (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  slug          VARCHAR(160) NOT NULL,
  title         VARCHAR(200) NOT NULL,
  excerpt       VARCHAR(400) NOT NULL,
  body_md       MEDIUMTEXT NOT NULL,
  category      ENUM('ahorro','inversion','deudas','retiro','habitos') NOT NULL,
  cover_url     VARCHAR(500) NULL,
  cta           ENUM('libro','consulta','capitulo') NOT NULL DEFAULT 'libro',
  status        ENUM('draft','published') NOT NULL DEFAULT 'draft',
  published_at  DATETIME NULL,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_blog_slug (slug),
  KEY idx_blog_published (status, published_at)
) DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

-- Every automatic email (live or dry-run) for support / audit.
CREATE TABLE IF NOT EXISTS email_log (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  to_email      VARCHAR(190) NOT NULL,
  template      VARCHAR(60) NOT NULL,
  subject       VARCHAR(255) NOT NULL,
  provider_id   VARCHAR(120) NULL,
  status        ENUM('sent','dry_run','failed') NOT NULL,
  error         VARCHAR(500) NULL,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_email_to (to_email, created_at),
  KEY idx_email_created (created_at)
) DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

-- ── Seed data ───────────────────────────────────────────────────────────────
INSERT INTO products (sku, kind, name, description, price_cents, compare_at_cents, billing, duration_min, is_physical, includes_digital, includes_session_sku, features_json, popular, sort_order) VALUES
  ('book-digital',  'book', 'Edición Digital', 'Descarga inmediata', 2900, NULL, 'one_time', NULL, 0, 1, NULL, JSON_ARRAY('PDF, EPUB y MOBI','Descarga inmediata','Acceso de por vida'), 0, 1),
  ('book-physical', 'book', 'Edición Física', 'Pasta dura + edición digital', 4700, NULL, 'one_time', NULL, 1, 1, NULL, JSON_ARRAY('Pasta dura','Edición digital incluida','Envío gratis en México'), 1, 2),
  ('book-bundle',   'book', 'Bundle', 'Libro + consultoría de 1 hora', 9700, NULL, 'one_time', 60, 1, 1, 'svc-wealth-plan', JSON_ARRAY('Edición física y digital','Consultoría telefónica de 1 hora','Plan de acción personalizado','Acceso prioritario'), 0, 3),
  ('svc-audit',       'service', 'Auditoría Financiera', 'Revisión financiera completa', 29700, NULL, 'one_time', 30, 0, 0, NULL, JSON_ARRAY('Revisión financiera completa','Reporte personalizado en PDF','Plan de acción'), 0, 1),
  ('svc-wealth-plan', 'service', 'Plan de Construcción de Riqueza', 'Sesión de 60 minutos', 59700, NULL, 'one_time', 60, 0, 0, NULL, JSON_ARRAY('Todo lo de la Auditoría','Estrategia de riqueza a tu medida','Recomendaciones de inversión','2 semanas de soporte por correo'), 1, 2),
  ('svc-vip',         'service', 'Coaching VIP', 'Acompañamiento mensual', 199700, NULL, 'monthly', 60, 0, 0, NULL, JSON_ARRAY('Todo lo del Plan','Llamadas 1 a 1 cada mes','Soporte ilimitado por correo','Acceso prioritario a contenido nuevo'), 0, 3)
ON DUPLICATE KEY UPDATE sku = sku;

-- Monday–Friday 10:00–18:00 (Mexico City). Editable in /admin/disponibilidad.
INSERT INTO availability_rules (weekday, start_time, end_time)
SELECT d.weekday, '10:00:00', '18:00:00'
  FROM (SELECT 1 AS weekday UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5) d
 WHERE NOT EXISTS (SELECT 1 FROM availability_rules);

INSERT INTO system_settings (setting_key, setting_value, description) VALUES
  ('meeting_url', '', 'Video link (Zoom / Meet personal room) sent with every confirmed consultation.'),
  ('admin_notify_email', '', 'Where new orders, bookings, invoice requests and messages are announced (defaults to ADMIN_EMAILS).'),
  ('whatsapp_number', '', 'WhatsApp in international format without + (e.g. 5215512345678). Empty hides the button.'),
  ('contact_email', '', 'Public contact email shown on the site.'),
  ('social_instagram', '', 'Instagram URL'),
  ('social_facebook', '', 'Facebook URL'),
  ('social_linkedin', '', 'LinkedIn URL'),
  ('social_youtube', '', 'YouTube URL'),
  ('social_tiktok', '', 'TikTok URL'),
  ('free_chapter_url', '', 'Public or signed URL of the free chapter PDF.'),
  ('asset_pdf_url', '', 'Private URL of the digital edition (PDF).'),
  ('asset_epub_url', '', 'Private URL of the digital edition (EPUB).'),
  ('asset_mobi_url', '', 'Private URL of the digital edition (MOBI).'),
  ('booking_min_notice_hours', '24', 'Earliest a slot can be booked or changed.'),
  ('booking_max_days_ahead', '60', 'How far ahead clients can book.'),
  ('app_version', '0.0.0', 'Current deployed application version.')
ON DUPLICATE KEY UPDATE setting_key = setting_key;
