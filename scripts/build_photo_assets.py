"""Turn licensed source photos into the crops and shader maps the site ships.

For every photo: a responsive WebP set plus `<name>-map.webp`, a greyscale atlas of three
square tiles (depth | food mask | relative heat). Greyscale keeps the three fields free of
chroma-subsampling bleed. Depth comes from Depth Anything V2 (small) and masks from BiRefNet,
both run locally. The heat tile is a modelled 0-1 field, not a thermal photograph.

Usage: python -I scripts/build_photo_assets.py <work_dir> <out_dir> [name ...]
  work_dir holds src/*.jpg, depth/*.png and mask/*.png. Names limit the run to those photos.
"""
import glob, os, sys
import numpy as np
from PIL import Image
from scipy import ndimage as nd

W, OUT, *ONLY = sys.argv[1:]
T = 512
# Crops chosen by hand: this photo carries lettering across its top edge.
FRAMES = {"item-verde-miso": (76, 152, 641, 717)}
os.makedirs(OUT, exist_ok=True)

def norm(a, lo=1, hi=99):
    p, q = np.percentile(a, [lo, hi]); return np.clip((a - p) / max(q - p, 1e-6), 0, 1)

def crop_box(mask, w, h, pad=1.22):
    m = mask / 255.0; ys, xs = m.sum(1).cumsum(), m.sum(0).cumsum()
    def span(c): return np.searchsorted(c, c[-1] * 0.02), np.searchsorted(c, c[-1] * 0.98)
    (y0, y1), (x0, x1) = span(ys), span(xs); sx, sy = w / mask.shape[1], h / mask.shape[0]
    side = min(max((x1 - x0) * sx, (y1 - y0) * sy) * pad, w, h)
    cx, cy = (x0 + x1) / 2 * sx, (y0 + y1) / 2 * sy
    x = min(max(cx - side / 2, 0), w - side); y = min(max(cy - side / 2, 0), h - side)
    return tuple(int(round(v)) for v in (x, y, x + side, y + side))

def maps(name, box, size, out, w, h):
    dep = Image.open(f"{W}/depth/{name}.png").convert("L").resize((w, h), Image.BICUBIC).crop(box).resize(size, Image.LANCZOS)
    msk = Image.open(f"{W}/mask/{name}.png").convert("L").resize((w, h), Image.BICUBIC).crop(box).resize(size, Image.LANCZOS)
    lum = Image.open(f"{W}/src/{name}.jpg").convert("L").crop(box).resize(size, Image.LANCZOS)
    d, m, l = (np.asarray(x, np.float32) / 255 for x in (dep, msk, lum))
    d = nd.gaussian_filter(norm(d, 0.5, 99.5), 1.5); s = size[0]
    core = nd.distance_transform_edt(m > 0.5); core = np.clip(core / max(core.max() * 0.7, 1), 0, 1)
    tex = norm(nd.gaussian_filter(l, s / 110)) if (m > 0.5).any() else l
    fine = np.clip((l - nd.gaussian_filter(l, s / 60)) * 1.2, -0.12, 0.12)
    soft = nd.gaussian_filter(m, s / 170)
    heat = soft * (0.56 + 0.26 * np.sqrt(core) + 0.18 * tex + fine)
    halo = 0.17 * nd.gaussian_filter(m, s / 14) * (1 - soft)  # warmth spreading into the table
    heat = np.clip(heat + halo, 0, 1)
    at = np.concatenate([d, m, heat], 1)
    Image.fromarray((at * 255 + 0.5).astype(np.uint8)).save(out, quality=86, method=6)

def save(im, name, widths, q=80):
    for w in widths:
        if w <= im.width * 1.05:
            # Phones with sharp screens load the 960 to 1200 sizes first. Shown at half size, tighter compression can't be seen.
            im.resize((w, round(im.height * w / im.width)), Image.LANCZOS).save(f"{OUT}/{name}-{w}.webp", quality=min(q, 66) if 960 <= w <= 1200 else q, method=6)

for f in sorted(glob.glob(f"{W}/src/*.jpg")):
    n = os.path.basename(f)[:-4]
    if ONLY and n not in ONLY: continue
    im = Image.open(f).convert("RGB"); w, h = im.size
    if n.startswith("item-"):
        mask = np.asarray(Image.open(f"{W}/mask/{n}.png").convert("L"), np.float32)
        lab, k = nd.label(mask > 128)
        if k > 1:  # frame the main subject, not stray garnish
            sz = nd.sum(mask, lab, range(1, k + 1)); mask = np.where(np.isin(lab, 1 + np.where(sz > sz.max() * 0.3)[0]), mask, 0)
        box = FRAMES.get(n) or crop_box(mask, w, h); c = im.crop(box)
        if c.width < 960: c = c.resize((960, 960), Image.LANCZOS)
        save(c, n, (320, 640, 960, 1400)); maps(n, box, (T, T), f"{OUT}/{n}-map.webp", w, h)
    else:
        if n in ("k-flame", "k-oven", "k-sushi", "k-hands", "table"):  # 3:2 kitchen covers
            hh = min(h, round(w * 2 / 3)); y = (h - hh) // 2 if n != "k-sushi" else round((h - hh) * 0.62); box = (0, y, w, y + hh)
        else: box = (0, 0, w, h)
        save(im.crop(box), n, (640, 1200, 2000), 78); bw, bh = box[2] - box[0], box[3] - box[1]
        if n in ("rider-night", "k-flame", "k-oven", "k-chef"): maps(n, box, (T, round(T * bh / bw)), f"{OUT}/{n}-map.webp", w, h)

# hero: the full ramen frame, wide and tall
if ONLY and "item-ramen-black" not in ONLY: sys.exit()
n = "item-ramen-black"; im = Image.open(f"{W}/src/{n}.jpg").convert("RGB"); w, h = im.size
wide = (0, 0, w, h); save(im, "hero-wide", (1200, 2000), 80); maps(n, wide, (768, round(768 * h / w)), f"{OUT}/hero-wide-map.webp", w, h)
tw = round(h * 0.74); x = min(max(round(w * 0.47 - tw / 2), 0), w - tw); tall = (x, 0, x + tw, h)
save(im.crop(tall), "hero-tall", (640, 760, 960), 74); maps(n, tall, (512, round(512 * h / tw)), f"{OUT}/hero-tall-map.webp", w, h)
print(len(os.listdir(OUT)), sum(os.path.getsize(f"{OUT}/{x}") for x in os.listdir(OUT)) // 1024, "KB")
