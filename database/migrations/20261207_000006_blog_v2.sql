-- Blog v2: rich HTML body (TipTap, sanitized server-side), per-post SEO, scheduling, tags, revisions,
-- slug redirects and an optimized media library (Vercel Blob). Old markdown posts keep body_md and are
-- rendered from it until they're edited (then body_html takes over).
ALTER TABLE blog_posts
  ADD COLUMN body_html MEDIUMTEXT NULL,
  ADD COLUMN cover_alt VARCHAR(200) NULL,
  ADD COLUMN cover_media_id BIGINT UNSIGNED NULL,
  ADD COLUMN seo_title VARCHAR(70) NULL,
  ADD COLUMN seo_description VARCHAR(170) NULL,
  ADD COLUMN focus_keyword VARCHAR(80) NULL,
  ADD COLUMN word_count INT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN reading_minutes SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  ADD COLUMN scheduled_at DATETIME NULL,
  MODIFY COLUMN status ENUM('draft','scheduled','published') NOT NULL DEFAULT 'draft';
CREATE INDEX idx_blog_scheduled ON blog_posts (status, scheduled_at);

CREATE TABLE IF NOT EXISTS media (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  sha         CHAR(40) NOT NULL,
  base_url    VARCHAR(500) NOT NULL,
  variants    JSON NOT NULL,
  og_url      VARCHAR(500) DEFAULT NULL,
  width       INT UNSIGNED NOT NULL,
  height      INT UNSIGNED NOT NULL,
  bytes       INT UNSIGNED NOT NULL,
  alt         VARCHAR(200) DEFAULT NULL,
  created_by  BIGINT UNSIGNED DEFAULT NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_media_sha (sha),
  KEY idx_media_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS blog_tags (
  id    BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  slug  VARCHAR(60) NOT NULL,
  name  VARCHAR(40) NOT NULL,
  UNIQUE KEY uq_blog_tag_slug (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS blog_post_tags (
  post_id BIGINT UNSIGNED NOT NULL,
  tag_id  BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (post_id, tag_id),
  KEY idx_bpt_tag (tag_id),
  CONSTRAINT fk_bpt_post FOREIGN KEY (post_id) REFERENCES blog_posts (id) ON DELETE CASCADE,
  CONSTRAINT fk_bpt_tag FOREIGN KEY (tag_id) REFERENCES blog_tags (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS blog_post_revisions (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  post_id    BIGINT UNSIGNED NOT NULL,
  snapshot   JSON NOT NULL,
  admin_id   BIGINT UNSIGNED DEFAULT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_bpr_post (post_id, id),
  CONSTRAINT fk_bpr_post FOREIGN KEY (post_id) REFERENCES blog_posts (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Old URL → post, so renamed posts 301 instead of 404 (rankings and shared links survive).
CREATE TABLE IF NOT EXISTS blog_slug_redirects (
  old_slug   VARCHAR(160) NOT NULL PRIMARY KEY,
  post_id    BIGINT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_bsr_post (post_id),
  CONSTRAINT fk_bsr_post FOREIGN KEY (post_id) REFERENCES blog_posts (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
