-- The bundle shipped with an invented "reference price" ($296 MXN). Only real prices are shown on the site:
-- clear it. Silvia can set a real one in /admin/precios if she wants a strikethrough price.
UPDATE products SET compare_at_cents = NULL WHERE sku = 'book-bundle';
