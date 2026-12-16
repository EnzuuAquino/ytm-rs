"""Draws the PWA's icons into public/icons/ (python3 scripts/make-icons.py, needs Pillow)."""
from pathlib import Path
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / "public" / "icons"
BG = (15, 15, 15, 255)
ACCENT = (124, 77, 255, 255)
WHITE = (255, 255, 255, 255)
SS = 4  # supersampling, for smooth edges
BARS = [0.45, 0.85, 0.6, 1.0, 0.35]  # equalizer bar heights


def draw(size: int, maskable: bool) -> Image.Image:
    s = size * SS
    img = Image.new("RGBA", (s, s), ACCENT if maskable else (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if not maskable:
        m = s * 0.04
        d.rounded_rectangle((m, m, s - m, s - m), radius=s * 0.22, fill=ACCENT)
    # A maskable icon's content must fit the middle 80%; keep bars well inside.
    box = s * (0.46 if maskable else 0.56)
    x0, y1 = (s - box) / 2, (s + box) / 2
    w = box / (len(BARS) * 2 - 1)
    for i, h in enumerate(BARS):
        x = x0 + i * 2 * w
        d.rounded_rectangle((x, y1 - box * h, x + w, y1), radius=w / 2, fill=WHITE)
    return img.resize((size, size), Image.LANCZOS)


OUT.mkdir(parents=True, exist_ok=True)
draw(192, False).save(OUT / "icon-192.png")
draw(512, False).save(OUT / "icon-512.png")
draw(512, True).save(OUT / "maskable-512.png")
print("icons in", OUT)
