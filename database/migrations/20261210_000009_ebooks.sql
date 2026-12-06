-- Digital books read online (pdf.js reader in "Mi cuenta"): the PDF lives in private Blob storage and is
-- only ever served in small ranges to a signed-in reader with access, on at most 3 devices.
CREATE TABLE IF NOT EXISTS ebooks (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  slug            VARCHAR(120) NOT NULL,
  title           VARCHAR(200) NOT NULL,
  subtitle        VARCHAR(300) NULL,
  cover_url       VARCHAR(500) NULL,
  file_path       VARCHAR(300) NULL,
  bytes           BIGINT UNSIGNED NOT NULL DEFAULT 0,
  pages           INT UNSIGNED NULL,
  allow_download  TINYINT(1) NOT NULL DEFAULT 0,
  active          TINYINT(1) NOT NULL DEFAULT 1,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_ebooks_slug (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ebook_products (
  ebook_id    BIGINT UNSIGNED NOT NULL,
  product_id  BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (ebook_id, product_id),
  KEY idx_ebook_products_product (product_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ebook_access (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  ebook_id      BIGINT UNSIGNED NOT NULL,
  user_id       BIGINT UNSIGNED NOT NULL,
  order_id      BIGINT UNSIGNED NULL,
  source        ENUM('purchase','grant') NOT NULL DEFAULT 'purchase',
  revoked_at    DATETIME NULL,
  last_page     INT UNSIGNED NOT NULL DEFAULT 1,
  last_read_at  DATETIME NULL,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_ebook_access (ebook_id, user_id),
  KEY idx_ebook_access_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ebook_devices (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  access_id     BIGINT UNSIGNED NOT NULL,
  device_hash   CHAR(64) NOT NULL,
  label         VARCHAR(120) NULL,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_ebook_device (access_id, device_hash)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- One-use sign-in links in emails ("Leer mi libro"): the click lands on a page that redeems it.
CREATE TABLE IF NOT EXISTS login_links (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id     BIGINT UNSIGNED NOT NULL,
  token_hash  CHAR(64) NOT NULL,
  redirect    VARCHAR(300) NOT NULL,
  expires_at  DATETIME NOT NULL,
  used_at     DATETIME NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_login_links_hash (token_hash),
  KEY idx_login_links_expires (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
