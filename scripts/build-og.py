"""Branded Open Graph cards (1200x630): navy panel + copy on the left, a Silvia cut-out on the right.
Usage: python3 scripts/build-og.py <photos dir> <out dir>
One card per public section (see CARDS); client/seo/pages.ts maps each page to its card."""
import sys, os
from PIL import Image, ImageDraw, ImageFont

src_dir, out_dir = sys.argv[1], sys.argv[2]
W, H = 1200, 630
PINK = (240, 98, 168)
CARDS = {
    # file: (photo, eyebrow, [title lines], [subtitle lines])
    "og-silvia-mercado": ("photo-main.png", "MÉTODO F.E.L.I.Z.", ["Finanzas", "Felices"], ["Ahorra e invierte sin arriesgar", "tu patrimonio · Silvia Mercado"]),
    "og-libro": ("photo-book.png", "EL LIBRO", ["Finanzas Felices"], ["El Método F.E.L.I.Z. paso a paso.", "Digital, pasta dura o bundle."]),
    "og-servicios": ("photo-main.png", "ASESORÍA CERTIFICADA CNSG", ["Agenda tu", "consulta"], ["Auditoría, plan de riqueza y", "coaching VIP · Silvia Mercado"]),
    "og-empresas": ("IMG-20250117-WA0016.png", "EMPRESAS", ["Bienestar", "financiero"], ["Talleres para tu equipo,", "presenciales o en línea."]),
    "og-sobre-mi": ("IMG-20250117-WA0026.png", "SOBRE MÍ", ["Silvia", "Mercado"], ["Coach financiera certificada", "y autora · 14+ años"]),
    "og-capitulo": ("2025-02-18_13_22_19.464-0600-removebg-preview.png", "GRATIS", ["Lee el primer", "capítulo"], ["Finanzas Felices en tu correo,", "en un minuto."]),
}

def font(size, bold=False):
    names = (["/System/Library/Fonts/Supplemental/Georgia Bold.ttf"] if bold else []) + ["/System/Library/Fonts/Supplemental/Georgia.ttf", "/System/Library/Fonts/Helvetica.ttc"]
    for n in names:
        try:
            return ImageFont.truetype(n, size)
        except OSError:
            pass
    return ImageFont.load_default()

def card(photo, eyebrow, title, sub, out):
    img = Image.new("RGB", (W, H))
    d = ImageDraw.Draw(img)
    for y in range(H):
        t = y / H
        d.line([(0, y), (W, y)], fill=(int(11 - 4 * t), int(58 - 30 * t), int(120 - 60 * t)))
    p = Image.open(os.path.join(src_dir, photo)).convert("RGBA")
    if p.getchannel("A").getextrema()[0] == 255:  # opaque photo: soft circle crop instead of a cut-out
        size = 560
        p = p.resize((int(p.width * size / p.height), size), Image.LANCZOS)
        left = (p.width - size) // 2
        p = p.crop((left, 0, left + size, size))
        mask = Image.new("L", (size, size), 0)
        ImageDraw.Draw(mask).ellipse([0, 0, size, size], fill=255)
        img.paste(p, (W - size - 30, (H - size) // 2), mask)
    else:
        ph = int(H * 1.18)
        p = p.resize((int(p.width * ph / p.height), ph), Image.LANCZOS)
        img.paste(p, (W - p.width + 40, 0), p)
    d.text((64, 150), eyebrow, font=font(26), fill=PINK)
    y = 200
    big = font(84 if len(title) > 1 else 72, True)
    for line in title:
        d.text((64, y), line, font=big, fill="white")
        y += 92
    d.rectangle([64, y + 18, 150, y + 24], fill=PINK)
    y += 50
    for line in sub:
        d.text((64, y), line, font=font(30), fill=(230, 236, 245))
        y += 40
    img.save(out, "JPEG", quality=86, optimize=True)

os.makedirs(out_dir, exist_ok=True)
for name, (photo, eyebrow, title, sub) in CARDS.items():
    card(photo, eyebrow, title, sub, os.path.join(out_dir, f"{name}.jpg"))
print("og ok:", ", ".join(CARDS))
