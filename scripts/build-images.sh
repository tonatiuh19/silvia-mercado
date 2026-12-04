#!/usr/bin/env bash
# Rebuild the optimized site images (public/images) from the raw photos.
#   SRC=~/Downloads/assets/images npm run images:build
# Needs cwebp (brew install webp). Produces .webp at 2 widths + a .jpg fallback for social cards.
set -euo pipefail
SRC="${SRC:-$HOME/Downloads/assets/images}"
OUT="$(cd "$(dirname "$0")/.." && pwd)/public/images"
mkdir -p "$OUT/silvia" "$OUT/clients"

photo() { # src name
  local src="$SRC/$1" name="$2"
  for w in 640 1200; do
    cwebp -quiet -q 80 -resize "$w" 0 "$src" -o "$OUT/silvia/$name-$w.webp"
  done
}
photo "photo-main.png" "silvia-hero"
photo "photo-book.png" "silvia-libro"
photo "IMG-20250117-WA0026.jpg" "silvia-blanco" 2>/dev/null || photo "IMG-20250117-WA0026.png" "silvia-blanco"
photo "2025-02-18_13_22_19.464-0600-removebg-preview.png" "silvia-rosa"
photo "Image 2025-02-24 at 6.26.10 PM.png" "silvia-oscuro"
# Open Graph card (1200x630 crop of the hero photo)
python3 "$(dirname "$0")/build-og.py" "$SRC" "$OUT"

for f in "$SRC"/carousel/*.png; do
  cwebp -quiet -q 85 -alpha_q 90 "$f" -o "$OUT/clients/$(basename "${f%.png}").webp"
done
echo "✅ Images written to $OUT"
ls -la "$OUT/silvia" "$OUT/clients"
