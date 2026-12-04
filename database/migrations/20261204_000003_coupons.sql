-- Coupons: % or fixed MXN off, scoped per coupon (all / books / services / specific SKUs),
-- optional start + expiration, total-uses cap, once per customer, minimum purchase.
-- Uses are counted only when an order is paid (coupon_redemptions, one row per order).

CREATE TABLE IF NOT EXISTS coupons (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  code                VARCHAR(40) NOT NULL,
  description         VARCHAR(255) NULL,
  discount_type       ENUM('percent','fixed') NOT NULL,
  discount_value      INT UNSIGNED NOT NULL COMMENT 'percent: 1-100 · fixed: centavos MXN',
  applies_to          ENUM('all','books','services','products') NOT NULL DEFAULT 'all',
  product_skus        JSON NULL COMMENT 'applies_to = products',
  starts_at           DATETIME NULL,
  expires_at          DATETIME NULL,
  max_uses            INT UNSIGNED NULL,
  once_per_customer   TINYINT(1) NOT NULL DEFAULT 0,
  min_purchase_cents  INT UNSIGNED NULL,
  active              TINYINT(1) NOT NULL DEFAULT 1,
  uses_count          INT UNSIGNED NOT NULL DEFAULT 0,
  created_at          DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_coupons_code (code)
) DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS coupon_redemptions (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  coupon_id   BIGINT UNSIGNED NOT NULL,
  order_id    BIGINT UNSIGNED NOT NULL,
  user_id     BIGINT UNSIGNED NOT NULL,
  discount_cents INT UNSIGNED NOT NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_redemption_order (order_id),
  KEY idx_redemption_coupon_user (coupon_id, user_id),
  CONSTRAINT fk_redemption_coupon FOREIGN KEY (coupon_id) REFERENCES coupons(id) ON DELETE RESTRICT,
  CONSTRAINT fk_redemption_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  CONSTRAINT fk_redemption_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

ALTER TABLE orders ADD COLUMN coupon_id BIGINT UNSIGNED NULL AFTER total_cents;
ALTER TABLE orders ADD COLUMN coupon_code VARCHAR(40) NULL AFTER coupon_id;
ALTER TABLE orders ADD COLUMN discount_cents INT UNSIGNED NOT NULL DEFAULT 0 AFTER coupon_code;
ALTER TABLE orders ADD KEY idx_orders_coupon (coupon_id);
