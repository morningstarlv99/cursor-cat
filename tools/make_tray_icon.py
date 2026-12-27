# Cursor Cat — tray icon generator.
# Draws the v1 cat's face procedurally (same palette as renderer.js) at each
# size Windows actually asks for, with per-size hinting: heavy strokes and a
# stripped-back face at 16-24px, full detail at 32px+. Emits a multi-frame
# .ico (BMP frames <=128, PNG frame at 256) plus a 256px .png fallback.
#
#   python3 tools/make_tray_icon.py
import struct, io, os
from PIL import Image, ImageDraw

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets')
SIZES = [16, 20, 24, 32, 40, 48, 64, 256]   # tray uses 16-40; 256 for shell/large icons

# palette lifted straight from renderer.js so the tray matches the cat
BODY   = (252, 252, 254, 255)
CAP    = (170, 176, 185, 255)
CAPSH  = (148, 155, 166, 255)
LINE   = (67, 67, 77, 255)
EARIN  = (244, 178, 198, 255)
IRIS   = (90, 176, 232, 255)
IRISDK = (46, 126, 198, 255)
EYELN  = (52, 52, 60, 255)
BLUSH  = (247, 169, 197, 190)
NOSE   = (243, 147, 159, 255)
MOUTH  = (90, 90, 100, 255)
WHITE  = (255, 255, 255, 255)


def lerp(a, b, t):
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(4))


def draw_face(size):
    """Render one tray frame at `size` px, supersampled."""
    ss = 8 if size <= 64 else 4
    S = size * ss
    detail = size >= 32
    fine = size >= 48

    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    def px(u):
        return u * S

    def box(cx, cy, rx, ry):
        return [px(cx - rx), px(cy - ry), px(cx + rx), px(cy + ry)]

    def poly(pts):
        return [(px(x), px(y)) for x, y in pts]

    # stroke weight: thicker (relative) the smaller the icon, so the outline
    # survives the downsample instead of turning into grey haze
    lw = max(0.030, 1.45 / size)
    W = max(1, int(round(px(lw))))

    HC, HY, HRX, HRY = 0.5, 0.605, 0.395, 0.350

    # ---- ears (drawn first; head covers their bases) ----------------------
    def ear(side):
        outer = [(0.5 + side * 0.325, 0.455),
                 (0.5 + side * 0.315, 0.070),
                 (0.5 + side * 0.045, 0.300)]
        d.polygon(poly(outer), fill=CAP, outline=LINE, width=W)
        # pink inner, shrunk toward the ear's centroid
        gx = sum(p[0] for p in outer) / 3.0
        gy = sum(p[1] for p in outer) / 3.0
        k = 0.46 if size >= 24 else 0.40
        inner = [(gx + (x - gx) * k, gy + (y - gy) * k) for x, y in outer]
        d.polygon(poly(inner), fill=EARIN)

    ear(-1)
    ear(1)

    # ---- head ------------------------------------------------------------
    d.ellipse(box(HC, HY, HRX, HRY), fill=BODY, outline=LINE, width=W)

    # ---- grey cap: head ellipse ∩ a big downward-bulging circle -----------
    cap = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    cd = ImageDraw.Draw(cap)
    cd.ellipse(box(0.5, 0.105, 0.455, 0.455), fill=CAP)
    head = Image.new('L', (S, S), 0)
    ImageDraw.Draw(head).ellipse(box(HC, HY, HRX - lw * 0.45, HRY - lw * 0.45), fill=255)
    cap.putalpha(Image.composite(cap.getchannel('A'), Image.new('L', (S, S), 0), head))
    img.alpha_composite(cap)
    if fine:  # soft shade line under the cap
        sh = Image.new('RGBA', (S, S), (0, 0, 0, 0))
        sd = ImageDraw.Draw(sh)
        sd.arc(box(0.5, 0.105, 0.455, 0.455), 20, 160, fill=CAPSH, width=max(1, W // 2))
        sh.putalpha(Image.composite(sh.getchannel('A'), Image.new('L', (S, S), 0), head))
        img.alpha_composite(sh)

    # ---- eyes ------------------------------------------------------------
    ey = 0.665
    ex = 0.163            # offset from centre
    if detail:
        erx, ery = 0.108, 0.128
        for s in (-1, 1):
            cx = 0.5 + s * ex
            d.ellipse(box(cx, ey, erx, ery), fill=WHITE, outline=EYELN, width=W)
            d.ellipse(box(cx, ey + 0.012, erx * 0.80, ery * 0.80), fill=IRIS)
            d.ellipse(box(cx, ey + 0.052, erx * 0.78, ery * 0.42), fill=IRISDK)
            d.ellipse(box(cx, ey + 0.018, erx * 0.34, ery * 0.30), fill=EYELN)
            d.ellipse(box(cx - s * 0.030, ey - 0.055, erx * 0.30, ery * 0.26), fill=WHITE)
            if fine:
                d.ellipse(box(cx + s * 0.034, ey + 0.062, erx * 0.18, ery * 0.15), fill=WHITE)
    else:
        # tiny sizes: a rimmed white eye collapses to grey mush — use a solid
        # dark-blue eye with one glint, which still reads as an anime eye at 16px
        erx, ery = 0.112, 0.135
        for s in (-1, 1):
            cx = 0.5 + s * ex
            d.ellipse(box(cx, ey, erx, ery), fill=IRISDK, outline=EYELN, width=max(1, W // 2))
            d.ellipse(box(cx - s * 0.030, ey - 0.048, erx * 0.36, ery * 0.30), fill=WHITE)

    # ---- nose / mouth / blush / whiskers ---------------------------------
    if size >= 20:
        ny = 0.800
        d.polygon(poly([(0.5 - 0.040, ny - 0.020), (0.5 + 0.040, ny - 0.020), (0.5, ny + 0.030)]),
                  fill=NOSE)
    if detail:
        my = 0.842                       # small "ω" mouth tucked under the nose
        for s in (-1, 1):
            d.arc(box(0.5 + s * 0.036, my, 0.036, 0.032), 200, 340,
                  fill=MOUTH, width=max(1, int(W * 0.6)))
        for s in (-1, 1):
            d.ellipse(box(0.5 + s * 0.298, 0.748, 0.060, 0.038), fill=BLUSH)
    if fine:
        # whiskers sweep outward across the cheek — kept clear of the mouth so
        # they don't collapse into a smudge when the frame is downsampled
        for s in (-1, 1):
            for y0, y1 in ((0.812, 0.792), (0.840, 0.846), (0.862, 0.898)):
                d.line([(px(0.5 + s * 0.120), px(y0)), (px(0.5 + s * 0.330), px(y1))],
                       fill=(126, 126, 138, 175), width=max(1, int(W * 0.5)))

    return img.resize((size, size), Image.LANCZOS)


# ---------------------------------------------------------------------------
# .ico writer: BMP (DIB) frames for <=128 px, PNG frame at 256 px.
# ---------------------------------------------------------------------------
def bmp_frame(im):
    w, h = im.size
    px = im.load()
    xor = bytearray()
    for y in range(h - 1, -1, -1):              # DIB rows are bottom-up
        for x in range(w):
            r, g, b, a = px[x, y]
            xor += bytes((b, g, r, a))
    row = ((w + 31) // 32) * 4                  # 1bpp AND mask, 4-byte aligned
    and_mask = bytes(row * h)
    hdr = struct.pack('<IiiHHIIiiII', 40, w, h * 2, 1, 32, 0, len(xor) + len(and_mask),
                      0, 0, 0, 0)
    return bytes(hdr + xor + and_mask)


def png_frame(im):
    buf = io.BytesIO()
    im.save(buf, format='PNG', optimize=True)
    return buf.getvalue()


def write_ico(frames, path):
    blobs = [(im.size[0], png_frame(im) if im.size[0] >= 256 else bmp_frame(im))
             for im in frames]
    off = 6 + 16 * len(blobs)
    out = bytearray(struct.pack('<HHH', 0, 1, len(blobs)))
    for size, data in blobs:
        b = 0 if size >= 256 else size
        out += struct.pack('<BBBBHHII', b, b, 0, 0, 1, 32, len(data), off)
        off += len(data)
    for _, data in blobs:
        out += data
    open(path, 'wb').write(bytes(out))


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    frames = [draw_face(s) for s in SIZES]
    write_ico(frames, os.path.join(OUT, 'tray.ico'))
    frames[SIZES.index(256)].save(os.path.join(OUT, 'tray.png'))

    # contact sheet for eyeballing: true size + 8x nearest-neighbour blow-up
    pad, sheet_w = 12, sum(min(s, 128) for s in SIZES) + 12 * (len(SIZES) + 1)
    sheet = Image.new('RGBA', (sheet_w, 300), (32, 34, 40, 255))
    x = pad
    for s, f in zip(SIZES, frames):
        sheet.alpha_composite(f, (x, 20))
        big = f.resize((min(s, 128) if s > 16 else 128, min(s, 128) if s > 16 else 128),
                       Image.NEAREST)
        sheet.alpha_composite(big.resize((110, 110), Image.NEAREST), (x, 150))
        x += min(s, 128) + pad
    sheet.save(os.path.join(OUT, '..', 'tools', 'tray_sheet.png'))
    print('wrote tray.ico (%d frames), tray.png, tools/tray_sheet.png' % len(frames))
    print('ico bytes:', os.path.getsize(os.path.join(OUT, 'tray.ico')))
