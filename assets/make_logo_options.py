from PIL import Image, ImageDraw, ImageFont
import os, math

S = 32
OUT = 'assets/logo-options'
os.makedirs(OUT, exist_ok=True)

LIGHT = {
    'tile': (255, 244, 251, 255),
    'tile2': (255, 227, 243, 255),
    'border': (255, 45, 149, 255),
    'lime': (142, 214, 0, 255),
    'pink': (255, 45, 149, 255),
    'hot': (255, 79, 163, 255),
    'orange': (255, 122, 0, 255),
    'teal': (0, 193, 193, 255),
    'cream': (255, 250, 240, 255),
    'plum': (90, 0, 74, 255),
    'shadow': (196, 0, 168, 255),
    'white': (255, 255, 255, 255),
}
DARK = {
    'tile': (43, 11, 69, 255),
    'tile2': (58, 16, 92, 255),
    'border': (255, 79, 163, 255),
    'lime': (182, 255, 75, 255),
    'pink': (255, 79, 163, 255),
    'hot': (255, 45, 149, 255),
    'orange': (255, 122, 0, 255),
    'teal': (0, 224, 224, 255),
    'cream': (255, 230, 255, 255),
    'plum': (26, 0, 51, 255),
    'shadow': (164, 0, 184, 255),
    'white': (255, 255, 255, 255),
}

def blank():
    return Image.new('RGBA', (S, S), (0, 0, 0, 0))

def tile_base(p, radius=6):
    im = blank(); d = ImageDraw.Draw(im)
    d.rounded_rectangle([0, 0, 31, 31], radius=radius, fill=p['border'])
    d.rounded_rectangle([1, 1, 30, 30], radius=radius-1, fill=p['tile'])
    d.rounded_rectangle([3, 3, 28, 28], radius=3, outline=p['tile2'], width=1)
    return im, d

def sparkle(d, x, y, c):
    d.point((x, y), fill=c); d.point((x-1, y), fill=c); d.point((x+1, y), fill=c)
    d.point((x, y-1), fill=c); d.point((x, y+1), fill=c)

def mic(d, p, x=16, top=9, scale=1):
    # simple pixel mic: cream capsule, colored holder
    w = 4 if scale == 1 else 6
    d.rectangle([x-w//2-1, top-1, x+w//2, top+8], fill=p['plum'])
    d.rectangle([x-w//2, top, x+w//2-1, top+7], fill=p['cream'])
    d.rectangle([x-w//2, top+1, x-w//2+1, top+4], fill=p['white'])
    # U
    for yy in range(top+5, top+10):
        d.point((x-4, yy), fill=p['plum'])
        d.point((x+3, yy), fill=p['plum'])
    d.rectangle([x-4, top+10, x+3, top+10], fill=p['plum'])
    d.rectangle([x-1, top+11, x, top+13], fill=p['plum'])
    d.rectangle([x-3, top+14, x+2, top+15], fill=p['plum'])
    d.point((x-4, top+5), fill=p['cream'])
    d.point((x+3, top+5), fill=p['cream'])

def option_a(p):
    # heart-shaped sticker
    im = blank(); d = ImageDraw.Draw(im)
    rows = [
        (4, [(6,11),(19,24)]), (5, [(5,12),(18,25)]), (6, [(4,13),(17,26)]),
        (7, [(3,14),(16,27)]), (8, [(2,29)]), (9, [(2,29)]), (10, [(2,29)]),
        (11, [(2,29)]), (12, [(3,28)]), (13, [(3,28)]), (14, [(4,27)]),
        (15, [(5,26)]), (16, [(6,25)]), (17, [(7,24)]), (18, [(8,23)]),
        (19, [(9,22)]), (20, [(10,21)]), (21, [(11,20)]), (22, [(12,19)]),
        (23, [(13,18)]), (24, [(14,17)]), (25, [(15,16)]),
    ]
    # outer outline
    for y, spans in rows:
        for x0, x1 in spans:
            d.rectangle([x0-1, y-1, x1+1, y+1], fill=p['lime'])
    # inner heart
    for y, spans in rows:
        for x0, x1 in spans:
            d.rectangle([x0, y, x1, y], fill=p['pink'])
    # highlights
    d.rectangle([7, 8, 10, 9], fill=p['hot'])
    d.point((6, 10), fill=p['hot'])
    d.point((21, 20), fill=p['shadow'])
    # mic
    mic(d, p, x=16, top=10, scale=1)
    # stars
    sparkle(d, 26, 5, p['cream'])
    sparkle(d, 5, 20, p['lime'])
    d.point((27, 22), fill=p['cream'])
    return im

def option_b(p):
    im, d = tile_base(p)
    cx, cy = 16, 16
    outer = [(16,2),(20,11),(30,12),(22,18),(25,28),(16,22),(7,28),(10,18),(2,12),(12,11)]
    inner = [(16,5),(19,12),(26,13),(21,18),(23,25),(16,21),(9,25),(11,18),(6,13),(13,12)]
    d.polygon(outer, fill=p['lime'])
    d.polygon(inner, fill=p['orange'])
    # hot-pink inner star
    d.polygon([(16,7),(18,13),(24,14),(20,18),(21,23),(16,20),(11,23),(12,18),(8,14),(14,13)], fill=p['pink'])
    # mic
    mic(d, p, x=16, top=9, scale=1)
    sparkle(d, 26, 6, p['cream'])
    sparkle(d, 5, 25, p['lime'])
    d.point((27, 26), fill=p['cream'])
    return im

def option_c(p):
    im, d = tile_base(p)
    # compact body
    d.ellipse([3, 5, 29, 29], fill=p['border'])
    d.ellipse([4, 6, 28, 28], fill=p['pink'])
    d.ellipse([7, 8, 25, 26], fill=p['hot'])
    # lid line
    d.rectangle([5, 16, 27, 17], fill=p['lime'])
    # lower half darker
    for y in range(18, 27):
        for x in range(6, 27):
            if (x-16)**2 + (y-17)**2 <= 10**2:
                d.point((x, y), fill=p['shadow'])
    # heart clasp
    heart = [(12,4),(13,4),(16,4),(17,4),(11,5),(12,5),(13,5),(14,5),(15,5),(16,5),(17,5),(18,5),(12,6),(13,6),(14,6),(15,6),(16,6),(17,6),(13,7),(14,7),(15,7),(16,7),(14,8),(15,8)]
    for x, y in heart:
        d.point((x, y), fill=p['lime'])
    # star on lid
    star = [(16,8),(17,11),(20,12),(17,13),(16,16),(15,13),(12,12),(15,11)]
    d.polygon(star, fill=p['cream'])
    # sparkle
    sparkle(d, 26, 7, p['cream'])
    sparkle(d, 5, 25, p['lime'])
    return im

options = {
    'A': ('Heart Mic', option_a),
    'B': ('Star Agent', option_b),
    'C': ('Spy Compact', option_c),
}

for key, (name, fn) in options.items():
    for mode, palette in (('light', LIGHT), ('dark', DARK)):
        icon = fn(palette)
        for size in (16, 32, 64, 128, 256, 512, 1024):
            icon.resize((size, size), Image.NEAREST).save(f'{OUT}/logo-{key.lower()}-{mode}-{size}.png')

def font(size, bold=True):
    paths = [
        '/System/Library/Fonts/Supplemental/Arial Bold.ttf' if bold else '/System/Library/Fonts/Supplemental/Arial.ttf',
        '/System/Library/Fonts/Helvetica.ttc',
    ]
    for path in paths:
        if os.path.exists(path):
            try:
                return ImageFont.truetype(path, size)
            except Exception:
                pass
    return ImageFont.load_default()

W, H = 1560, 1320
sheet = Image.new('RGB', (W, H), (255, 240, 250))
sd = ImageDraw.Draw(sheet)
sd.rectangle([0, 0, W, 112], fill=(230, 0, 126))
sd.text((44, 28), 'TRANSCRIBER  —  PICK A LOGO', font=font(42), fill=(255, 255, 255))
sd.text((44, 80), '3 pixel-art directions  ·  light + dark previews', font=font(20, False), fill=(255, 220, 245))

col_x = { 'light': 500, 'dark': 1060 }
row_y = { 'A': 150, 'B': 500, 'C': 850 }
sw_w, sw_h = 400, 320
for key, (name, fn) in options.items():
    y = row_y[key]
    sd.text((40, y + 110), key, font=font(70), fill=(230, 0, 126))
    sd.text((40, y + 190), name, font=font(24), fill=(90, 0, 74))
    for mode, palette in (('light', LIGHT), ('dark', DARK)):
        x = col_x[mode]
        bg = (244, 255, 214) if mode == 'light' else (26, 0, 51)
        fg = (90, 0, 74) if mode == 'light' else (255, 230, 255)
        sd.rounded_rectangle([x, y, x + sw_w, y + sw_h], radius=24, fill=bg)
        sd.text((x + 18, y + 12), mode.upper(), font=font(18), fill=fg)
        icon = fn(palette).resize((280, 280), Image.NEAREST)
        sheet.paste(icon, (x + 60, y + 30), icon)

sheet.save('assets/logo-options.png')
print('wrote assets/logo-options.png and', OUT)
