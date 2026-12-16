"""Generate the site's icons and social share images from the portrait.

    .venv\\Scripts\\python.exe make_brand_assets.py

Source: assets/shakespeare-portrait.jpg (the Chandos portrait of Shakespeare, public domain).
Needs Pillow (uv pip install pillow). Uses Garamond from C:\\Windows\\Fonts for the share image.

Writes, in frontend/:
  app/favicon.ico                       16, 32 and 48 px, tight crop on the face
  app/icon.png                          192 px
  app/apple-icon.png                    180 px
  public/icons/icon-192.png, icon-512.png, maskable-512.png   for the web app manifest
  public/icons/logo-96.png              round logo shown in the chat pane
  app/opengraph-image.jpg, twitter-image.jpg (1200x630) and their .alt.txt files
"""
import os
import shutil

from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "assets", "shakespeare-portrait.jpg")
APP = os.path.join(HERE, "frontend", "app")
ICONS = os.path.join(HERE, "frontend", "public", "icons")
FONTS = os.path.join(os.environ.get("WINDIR", r"C:\Windows"), "Fonts")

BACKGROUND = (10, 10, 10)        # the app's page colour, #0a0a0a
PARCHMENT = (241, 230, 208)      # title colour
MUTED = (168, 160, 148)

TITLE = "Shakespeare GPT"
FOOTER = "Runs in your browser  ·  816K parameters"
ALT = "Portrait of William Shakespeare beside the title Shakespeare GPT: a tiny GPT that writes in Shakespeare's style"

# Crops of the 999x1280 portrait, as (left, top, right, bottom)
FACE_TIGHT = (255, 165, 715, 625)    # head and hair against the background: reads at 16-48 px
FACE = (225, 150, 745, 670)          # head and collar: app icons
BUST = (60, 90, 960, 1170)           # head and shoulders: share image


def square(img: Image.Image, box, size: int) -> Image.Image:
    return img.crop(box).resize((size, size), Image.LANCZOS)


def font(names, size):
    for name in names:
        path = os.path.join(FONTS, name)
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    return ImageFont.load_default(size)


def small_png(img: Image.Image, path: str) -> None:
    """PNG reduced to 256 colours: the painting's canvas texture makes full-colour PNGs large."""
    img.quantize(colors=256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG).save(path, optimize=True)


def round_logo(img: Image.Image, size: int) -> Image.Image:
    big = square(img, FACE, size * 4)
    mask = Image.new("L", big.size, 0)
    ImageDraw.Draw(mask).ellipse((0, 0, big.width - 1, big.height - 1), fill=255)
    big.putalpha(mask)
    return big.resize((size, size), Image.LANCZOS)


def share_image(img: Image.Image) -> Image.Image:
    W, H = 1200, 630
    canvas = Image.new("RGB", (W, H), BACKGROUND)

    # Portrait on the left, full height, fading into the background on its right edge.
    bust = img.crop(BUST)
    pw = round(bust.width * H / bust.height)
    bust = bust.resize((pw, H), Image.LANCZOS)
    fade = Image.new("L", (pw, H), 255)
    draw = ImageDraw.Draw(fade)
    fade_from = int(pw * 0.62)
    for x in range(fade_from, pw):
        draw.line([(x, 0), (x, H)], fill=int(255 * (1 - (x - fade_from) / (pw - fade_from)) ** 1.6))
    canvas.paste(bust, (0, 0), fade)

    d = ImageDraw.Draw(canvas)
    left = pw - 40
    # Largest title size that fits between the portrait and a 60 px right margin.
    size = 104
    while size > 40:
        title_font = font(["GARABD.TTF", "georgiab.ttf"], size)
        if d.textlength(TITLE, font=title_font) <= W - left - 60:
            break
        size -= 2
    tag_font = font(["GARAIT.TTF", "georgiai.ttf", "GARA.TTF"], 42)
    foot_font = font(["GARA.TTF", "georgia.ttf"], 28)

    d.text((left, 190), TITLE, font=title_font, fill=PARCHMENT)
    d.line([(left + 4, 330), (left + 220, 330)], fill=(120, 72, 52), width=3)
    tag_lines = ["A tiny GPT that writes", "in Shakespeare’s style"]
    for i, line in enumerate(tag_lines):
        d.text((left, 355 + i * 54), line, font=tag_font, fill=PARCHMENT)
    d.text((left, 540), FOOTER, font=foot_font, fill=MUTED)
    return canvas


def main():
    img = Image.open(SRC).convert("RGB")
    os.makedirs(ICONS, exist_ok=True)

    # Favicon: sharpen the tight face crop a little so it survives 16 px.
    fav = square(img, FACE_TIGHT, 256).filter(ImageFilter.UnsharpMask(radius=2, percent=80))
    # RGBA: Next.js can't read .ico files whose embedded PNGs are plain RGB.
    fav.convert("RGBA").save(os.path.join(APP, "favicon.ico"), sizes=[(16, 16), (32, 32), (48, 48)])

    small_png(square(img, FACE, 192), os.path.join(APP, "icon.png"))
    square(img, FACE, 180).save(os.path.join(APP, "apple-icon.png"), optimize=True)
    small_png(square(img, FACE, 192), os.path.join(ICONS, "icon-192.png"))
    small_png(square(img, FACE, 512), os.path.join(ICONS, "icon-512.png"))

    # Maskable: the face inside the central 80% safe zone, on the page colour.
    maskable = Image.new("RGB", (512, 512), BACKGROUND)
    maskable.paste(square(img, FACE, 410), (51, 51))
    small_png(maskable, os.path.join(ICONS, "maskable-512.png"))

    round_logo(img, 96).save(os.path.join(ICONS, "logo-96.png"), optimize=True)

    og = share_image(img)
    for old in ("opengraph-image.png", "twitter-image.png"):
        if os.path.exists(os.path.join(APP, old)):
            os.remove(os.path.join(APP, old))
    og.save(os.path.join(APP, "opengraph-image.jpg"), quality=86, optimize=True, progressive=True)
    shutil.copyfile(os.path.join(APP, "opengraph-image.jpg"), os.path.join(APP, "twitter-image.jpg"))
    for name in ("opengraph-image.alt.txt", "twitter-image.alt.txt"):
        with open(os.path.join(APP, name), "w", encoding="utf-8") as f:
            f.write(ALT)

    for path in [os.path.join(APP, f) for f in ("favicon.ico", "icon.png", "apple-icon.png", "opengraph-image.jpg")] + [
        os.path.join(ICONS, f) for f in sorted(os.listdir(ICONS))
    ]:
        print(f"{os.path.relpath(path, HERE)}: {os.path.getsize(path) / 1024:.0f} KB")


if __name__ == "__main__":
    main()
