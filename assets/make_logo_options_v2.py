from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageChops
import numpy as np, os, math

S = 3072
OUT = 'assets/logo-options-v2'
os.makedirs(OUT, exist_ok=True)

LIGHT = {
    'tile_a': ((255, 255, 255), (255, 225, 244), (255, 190, 230)),
    'tile_b': ((255, 250, 240), (255, 226, 246), (255, 196, 230)),
    'border': (255, 255, 255),
    'rim': (255, 79, 163),
    'heart_a': ((255, 190, 225), (255, 79, 163), (196, 0, 168)),
    'heart_b': ((255, 143, 200), (255, 45, 149), (164, 0, 184)),
    'star': ((255, 214, 120), (255, 122, 0), (255, 45, 149)),
    'mic': (255, 250, 245),
    'mic_shadow': (120, 0, 90),
    'accent': (142, 214, 0),
    'spark': (255, 255, 255),
    'glow': (255, 79, 163),
}
DARK = {
    'tile_a': ((70, 15, 95), (58, 8, 90), (34, 0, 60)),
    'tile_b': ((74, 16, 100), (58, 8, 92), (30, 0, 55)),
    'border': (255, 214, 239),
    'rim': (255, 79, 163),
    'heart_a': ((255, 122, 200), (214, 0, 160), (110, 0, 110)),
    'heart_b': ((255, 143, 200), (214, 0, 170), (100, 0, 120)),
    'star': ((255, 220, 120), (255, 110, 0), (255, 45, 149)),
    'mic': (255, 240, 255),
    'mic_shadow': (20, 0, 30),
    'accent': (182, 255, 75),
    'spark': (255, 240, 255),
    'glow': (255, 45, 149),
}

def vgrad(w, h, stops):
    arr = np.zeros((h, w, 3), dtype=np.float32)
    n = len(stops) - 1
    ys = np.linspace(0, 1, h)
    for i in range(n):
        p0, p1 = i / n, (i + 1) / n
        seg = (ys >= p0) & (ys <= p1)
        t = ((ys[seg] - p0) / (p1 - p0))[:, None, None]
        c0 = np.array(stops[i], dtype=np.float32)
        c1 = np.array(stops[i + 1], dtype=np.float32)
        arr[seg] = c0[None, None, :] * (1 - t) + c1[None, None, :] * t
    arr = np.clip(arr, 0, 255).astype(np.uint8)
    return Image.fromarray(arr, 'RGB').convert('RGBA')

def radial(size, color, center, radius, power=1.6):
    yy, xx = np.mgrid[0:size, 0:size]
    d = np.sqrt((xx - center[0])**2 + (yy - center[1])**2) / radius
    a = np.clip(1 - d, 0, 1) ** power
    arr = np.zeros((size, size, 4), dtype=np.uint8)
    arr[..., 0] = color[0]; arr[..., 1] = color[1]; arr[..., 2] = color[2]
    arr[..., 3] = (a * 255).astype(np.uint8)
    return Image.fromarray(arr, 'RGBA')

def heart_poly(cx, cy, w, h, n=720):
    pts = []
    for i in range(n):
        t = 2 * math.pi * i / n
        x = 16 * math.sin(t) ** 3
        y = 13 * math.cos(t) - 5 * math.cos(2*t) - 2 * math.cos(3*t) - math.cos(4*t)
        pts.append((cx + x * (w / 32), cy - y * (h / 30)))
    return pts

def star_poly(cx, cy, outer, inner=None, points=5, rot=-math.pi/2):
    if inner is None:
        inner = outer * 0.42
    pts = []
    for i in range(points * 2):
        r = outer if i % 2 == 0 else inner
        a = rot + i * math.pi / points
        pts.append((cx + math.cos(a) * r, cy + math.sin(a) * r))
    return pts

def tile(p, size=S, pad=150, radius=610):
    im = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    # glow / shadow
    sh = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    sd = ImageDraw.Draw(sh)
    sd.rounded_rectangle([pad, pad, size-pad, size-pad], radius=radius, fill=(*p['glow'], 90))
    sh = sh.filter(ImageFilter.GaussianBlur(90))
    im = Image.alpha_composite(im, sh)
    # tile
    grad = vgrad(size, size, p['tile_b'])
    mask = Image.new('L', (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle([pad, pad, size-pad, size-pad], radius=radius, fill=255)
    body = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    body.paste(grad, (0, 0), mask)
    # top gloss
    gloss = radial(size, (255, 255, 255), (size*0.38, size*0.18), size*0.6, 2.2)
    gloss.putalpha(gloss.getchannel('A').point(lambda v: int(v*0.45)))
    body = Image.alpha_composite(body, Image.composite(gloss, Image.new('RGBA', (size,size), (0,0,0,0)), mask))
    im = Image.alpha_composite(im, body)
    # border
    bd = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    ImageDraw.Draw(bd).rounded_rectangle([pad, pad, size-pad, size-pad], radius=radius,
                                         outline=(*p['border'], 255), width=18)
    im = Image.alpha_composite(im, bd)
    return im

def draw_mic(base, p, cx, cy, w, h):
    # subtle shadow
    sh = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    sd = ImageDraw.Draw(sh)
    cw = w * 0.36
    ch = h * 0.54
    x0, y0 = cx - cw/2, cy - ch*0.55
    rad = cw/2
    sd.rounded_rectangle([x0, y0, x0+cw, y0+ch], radius=rad, fill=(*p['mic_shadow'], 150))
    r = w * 0.5
    sd.arc([cx-r, cy-r*0.15, cx+r, cy+r*1.6], start=0, end=180, fill=(*p['mic_shadow'], 150), width=max(1, int(w*0.11)))
    sd.rounded_rectangle([cx-w*0.055, cy+r*1.55, cx+w*0.055, cy+r*1.55+h*0.16], radius=w*0.055, fill=(*p['mic_shadow'], 150))
    sd.rounded_rectangle([cx-w*0.23, cy+r*1.55+h*0.14, cx+w*0.23, cy+r*1.55+h*0.14+w*0.09], radius=w*0.05, fill=(*p['mic_shadow'], 150))
    sh = sh.filter(ImageFilter.GaussianBlur(22))
    base.alpha_composite(sh)
    d = ImageDraw.Draw(base)
    # capsule
    d.rounded_rectangle([x0, y0, x0+cw, y0+ch], radius=rad, fill=(*p['mic'], 255))
    # highlight
    d.rounded_rectangle([x0+cw*0.16, y0+ch*0.12, x0+cw*0.45, y0+ch*0.42], radius=cw*0.12, fill=(255,255,255,225))
    # U holder
    d.arc([cx-r, cy-r*0.15, cx+r, cy+r*1.6], start=0, end=180, fill=(*p['mic'], 255), width=max(1, int(w*0.11)))
    # round the arc ends
    for ang in (0, 180):
        ex = cx + math.cos(math.radians(ang)) * r
        ey = cy - r*0.15 + math.sin(math.radians(ang)) * 0  # arc box center offset handled visually
    # stem + base
    d.rounded_rectangle([cx-w*0.055, cy+r*1.55, cx+w*0.055, cy+r*1.55+h*0.16], radius=w*0.055, fill=(*p['mic'], 255))
    d.rounded_rectangle([cx-w*0.23, cy+r*1.55+h*0.14, cx+w*0.23, cy+r*1.55+h*0.14+w*0.09], radius=w*0.05, fill=(*p['mic'], 255))

def sparkle(d, x, y, r, color, glow=True):
    pts = [(x, y-r), (x+r*0.18, y-r*0.18), (x+r, y), (x+r*0.18, y+r*0.18),
           (x, y+r), (x-r*0.18, y+r*0.18), (x-r, y), (x-r*0.18, y-r*0.18)]
    d.polygon(pts, fill=color)

def option_a(p):
    im = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    # soft halo
    halo = radial(S, p['glow'], (S*0.5, S*0.48), S*0.44, 1.8)
    halo.putalpha(halo.getchannel('A').point(lambda v: int(v*0.22)))
    im = Image.alpha_composite(im, halo)
    cx, cy = S*0.5, S*0.49
    w, hgt = S*0.74, S*0.68
    pts = heart_poly(cx, cy, w, hgt)
    # shadow + border
    sh = Image.new('RGBA', (S, S), (0,0,0,0))
    ImageDraw.Draw(sh).polygon(pts, fill=(*p['glow'], 115))
    sh = sh.filter(ImageFilter.GaussianBlur(45))
    im = Image.alpha_composite(im, sh)
    d = ImageDraw.Draw(im)
    d.polygon(pts, fill=(*p['border'], 255))
    inner = heart_poly(cx, cy, w*0.92, hgt*0.92)
    # gradient fill clipped to heart
    fill = vgrad(S, S, p['heart_a'])
    mask = Image.new('L', (S, S), 0)
    ImageDraw.Draw(mask).polygon(inner, fill=255)
    layer = Image.new('RGBA', (S, S), (0,0,0,0))
    layer.paste(fill, (0,0), mask)
    # gloss
    gloss = radial(S, (255,255,255), (cx-w*0.22, cy-hgt*0.30), w*0.5, 2.2)
    gloss.putalpha(gloss.getchannel('A').point(lambda v: int(v*0.55)))
    layer = Image.alpha_composite(layer, Image.composite(gloss, Image.new('RGBA',(S,S),(0,0,0,0)), mask))
    im = Image.alpha_composite(im, layer)
    draw_mic(im, p, cx, cy-hgt*0.02, w*0.38, hgt*0.55)
    d = ImageDraw.Draw(im)
    sparkle(d, cx-w*0.36, cy-hgt*0.30, w*0.04, (*p['spark'], 255))
    sparkle(d, cx+w*0.34, cy-hgt*0.08, w*0.035, (*p['accent'], 255))
    sparkle(d, cx+w*0.24, cy+hgt*0.28, w*0.03, (*p['spark'], 255))
    return im

def option_b(p):
    im = tile(p)
    cx, cy = S*0.5, S*0.51
    outer = star_poly(cx, cy, S*0.355, S*0.17, 5, -math.pi/2)
    # border star
    d = ImageDraw.Draw(im)
    d.polygon(star_poly(cx, cy, S*0.385, S*0.19, 5, -math.pi/2), fill=(*p['accent'], 255))
    d.polygon(outer, fill=(*p['border'], 255))
    inner = star_poly(cx, cy, S*0.355, S*0.17, 5, -math.pi/2)
    starfill = vgrad(S, S, p['star'])
    mask = Image.new('L', (S, S), 0)
    ImageDraw.Draw(mask).polygon(inner, fill=255)
    layer = Image.new('RGBA', (S,S), (0,0,0,0))
    layer.paste(starfill, (0,0), mask)
    gloss = radial(S, (255,255,255), (cx-S*0.09, cy-S*0.12), S*0.34, 2.2)
    gloss.putalpha(gloss.getchannel('A').point(lambda v: int(v*0.38)))
    layer = Image.alpha_composite(layer, Image.composite(gloss, Image.new('RGBA', (S,S),(0,0,0,0)), mask))
    im = Image.alpha_composite(im, layer)
    # heart cutout
    hw, hh = S*0.245, S*0.225
    heart = heart_poly(cx, cy+S*0.02, hw, hh)
    d = ImageDraw.Draw(im)
    d.polygon(heart_poly(cx, cy+S*0.02, hw*1.06, hh*1.06), fill=(*p['border'], 255))
    d.polygon(heart, fill=(*p['tile_b'][0], 255))
    draw_mic(im, p, cx, cy+S*0.00, hw*0.52, hh*0.75)
    d = ImageDraw.Draw(im)
    sparkle(d, S*0.26, S*0.23, S*0.025, (*p['spark'], 255))
    sparkle(d, S*0.75, S*0.72, S*0.022, (*p['accent'], 255))
    return im

def option_c(p):
    im = tile(p)
    cx, cy = S*0.5, S*0.52
    # star halo outline behind heart
    halo = Image.new('RGBA', (S,S), (0,0,0,0))
    hd = ImageDraw.Draw(halo)
    hd.polygon(star_poly(cx, cy, S*0.40, S*0.19, 5, -math.pi/2), outline=(*p['accent'], 230), width=22)
    halo = halo.filter(ImageFilter.GaussianBlur(10))
    im = Image.alpha_composite(im, halo)
    # heart
    hw, hh = S*0.60, S*0.55
    sh = Image.new('RGBA', (S,S), (0,0,0,0))
    ImageDraw.Draw(sh).polygon(heart_poly(cx, cy, hw, hh), fill=(*p['mic_shadow'], 140))
    sh = sh.filter(ImageFilter.GaussianBlur(35))
    im = Image.alpha_composite(im, sh)
    d = ImageDraw.Draw(im)
    d.polygon(heart_poly(cx, cy, hw*1.04, hh*1.04), fill=(*p['border'], 255))
    heart = heart_poly(cx, cy, hw, hh)
    mask = Image.new('L', (S,S), 0)
    ImageDraw.Draw(mask).polygon(heart, fill=255)
    fill = vgrad(S, S, p['heart_b'])
    layer = Image.new('RGBA', (S,S), (0,0,0,0))
    layer.paste(fill, (0,0), mask)
    gloss = radial(S, (255,255,255), (cx-hw*0.20, cy-hh*0.30), hw*0.45, 2.2)
    gloss.putalpha(gloss.getchannel('A').point(lambda v: int(v*0.5)))
    layer = Image.alpha_composite(layer, Image.composite(gloss, Image.new('RGBA',(S,S),(0,0,0,0)), mask))
    im = Image.alpha_composite(im, layer)
    draw_mic(im, p, cx, cy-hh*0.02, hw*0.40, hh*0.55)
    d = ImageDraw.Draw(im)
    sparkle(d, cx-hw*0.60, cy-hh*0.42, hw*0.032, (*p['spark'], 255))
    sparkle(d, cx+hw*0.55, cy-hh*0.12, hw*0.028, (*p['accent'], 255))
    return im

opts = {'A': ('Heart Gem', option_a), 'B': ('Star & Heart', option_b), 'C': ('Heart Halo', option_c)}
for key, (name, fn) in opts.items():
    for mode, p in (('light', LIGHT), ('dark', DARK)):
        img = fn(p)
        img.resize((1024, 1024), Image.LANCZOS).save(f'{OUT}/logo-{key.lower()}-{mode}-1024.png')
        img.resize((256, 256), Image.LANCZOS).save(f'{OUT}/logo-{key.lower()}-{mode}-256.png')

def font(size, bold=True):
    paths = ['/System/Library/Fonts/Supplemental/Arial Bold.ttf' if bold else '/System/Library/Fonts/Supplemental/Arial.ttf',
             '/System/Library/Fonts/Helvetica.ttc']
    for path in paths:
        if os.path.exists(path):
            try: return ImageFont.truetype(path, size)
            except Exception: pass
    return ImageFont.load_default()

W, H = 1560, 1320
sheet = Image.new('RGB', (W,H), (255, 240, 250))
sd = ImageDraw.Draw(sheet)
sd.rectangle([0,0,W,112], fill=(230,0,126))
sd.text((44,26), 'TRANSCRIBER  —  PICK A LOGO', font=font(42), fill=(255,255,255))
sd.text((44,78), '3 smooth, glossy directions  ·  light + dark previews', font=font(20, False), fill=(255,220,245))
col_x = {'light': 500, 'dark': 1060}
row_y = {'A': 150, 'B': 500, 'C': 850}
sw, sh = 400, 320
for key, (name, fn) in opts.items():
    y = row_y[key]
    sd.text((40, y+110), key, font=font(70), fill=(230,0,126))
    sd.text((40, y+190), name, font=font(24), fill=(90,0,74))
    for mode, p in (('light', LIGHT), ('dark', DARK)):
        x = col_x[mode]
        bg = (244,255,214) if mode == 'light' else (26,0,51)
        fg = (90,0,74) if mode == 'light' else (255,230,255)
        sd.rounded_rectangle([x, y, x+sw, y+sh], radius=24, fill=bg)
        sd.text((x+18, y+12), mode.upper(), font=font(18), fill=fg)
        icon = fn(p).resize((280,280), Image.LANCZOS)
        sheet.paste(icon, (x+60, y+30), icon)
sheet.save('assets/logo-options-v2.png')
print('done')
