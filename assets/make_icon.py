from PIL import Image, ImageDraw, ImageFilter
import numpy as np, os, math

S = 2048
PAD = 120
RADIUS = 400
img = Image.new("RGBA", (S, S), (0, 0, 0, 0))

# Diagonal teal gradient
y, x = np.mgrid[0:S, 0:S]
t = (x + y) / (2 * (S - 1))
c1 = np.array([126, 249, 227], dtype=float)   # #7ef9e3
c2 = np.array([13, 148, 136], dtype=float)    # #0d9488
rgb = (c1[None, None, :] * (1 - t[..., None]) + c2[None, None, :] * t[..., None]).astype(np.uint8)
bg = Image.fromarray(rgb, "RGB").convert("RGBA")

# Soft highlight at the top-left
glow = Image.new("L", (S, S), 0)
gd = ImageDraw.Draw(glow)
for i in range(10):
    r = 900 - i * 70
    a = 10 + i * 6
    gd.ellipse([S*0.22 - r, S*0.10 - r, S*0.22 + r, S*0.10 + r], fill=a)
glow = glow.filter(ImageFilter.GaussianBlur(90))
white = Image.new("RGBA", (S, S), (255, 255, 255, 255))
bg = Image.composite(white, bg, glow.point(lambda v: int(v*0.55)))

# Rounded-square mask
mask = Image.new("L", (S, S), 0)
ImageDraw.Draw(mask).rounded_rectangle([PAD, PAD, S-PAD, S-PAD], radius=RADIUS, fill=255)
img.paste(bg, (0, 0), mask)

# Inner hairline for a polished edge
edge = Image.new("RGBA", (S, S), (0, 0, 0, 0))
ed = ImageDraw.Draw(edge)
ed.rounded_rectangle([PAD+6, PAD+6, S-PAD-6, S-PAD-6], radius=RADIUS-6,
                     outline=(255, 255, 255, 46), width=8)
img = Image.alpha_composite(img, Image.composite(edge, Image.new("RGBA", (S, S), (0,0,0,0)), mask))

# Microphone
ink = (4, 35, 31, 255)
layer = Image.new("RGBA", (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(layer)
cx = S // 2
cap_w = 236
cap_top, cap_bot = 548, 1090
d.rounded_rectangle([cx - cap_w//2, cap_top, cx + cap_w//2, cap_bot], radius=cap_w//2, fill=ink)

arc_w = 74
arc_r = 286
cy = 1030
d.arc([cx-arc_r, cy-arc_r, cx+arc_r, cy+arc_r], start=18, end=162, fill=ink, width=arc_w)
for ang in (18, 162):
    px = cx + arc_r * math.cos(math.radians(ang))
    py = cy + arc_r * math.sin(math.radians(ang))
    d.ellipse([px-arc_w/2, py-arc_w/2, px+arc_w/2, py+arc_w/2], fill=ink)

stem_w = 70
d.rounded_rectangle([cx-stem_w//2, 1278, cx+stem_w//2, 1384], radius=stem_w//2, fill=ink)
base_w = 330
d.rounded_rectangle([cx-base_w//2, 1372, cx+base_w//2, 1372+stem_w], radius=stem_w//2, fill=ink)

img = Image.alpha_composite(img, layer)

out = img.resize((1024, 1024), Image.LANCZOS)
out.save("/tmp/AppIcon-1024.png")
print("wrote /tmp/AppIcon-1024.png")
