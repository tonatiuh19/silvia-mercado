-- Blog editor v3: internal notes live in an editor-only copy of the body (readers get body_html, which
-- never contains them), and private shareable previews of unpublished versions (signed link, 7 days).
ALTER TABLE blog_posts ADD COLUMN body_editor MEDIUMTEXT NULL;
CREATE TABLE IF NOT EXISTS blog_previews (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  post_id     BIGINT UNSIGNED NULL,
  payload     MEDIUMTEXT NOT NULL,
  created_by  BIGINT UNSIGNED NULL,
  expires_at  DATETIME NOT NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_blog_previews_post (post_id),
  KEY idx_blog_previews_expires (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
