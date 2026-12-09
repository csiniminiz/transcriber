from PIL import Image, ImageDraw

S = 32

DARK = {
    'bg': (26, 11, 42, 255),
    'bg2': (58, 30, 85, 255),
    'border': (255, 143, 200, 255),
    'cream': (255, 234, 247, 255),
    'pink': (255, 79, 163, 255),
    'lav': (199, 125, 255, 255),
    'dark': (18, 6, 30, 255),
    'soft': (255, 182, 221, 255),
    'spark1': (255, 234, 247, 255),
    'spark2': (199, 125, 255, 255),
    'spark3': (255, 79, 163, 255),
    'dot': (255, 234, 247, 255),
}
LIGHT = {
    'bg': (255, 244, 251, 255),
    'bg2': (232, 200, 238, 255),
    'border': (255, 143, 200, 255),
    'cream': (255, 234, 247, 255),
    'pink': (255, 79, 163, 255),
    'lav': (176, 79, 196, 255),
    'dark': (74, 29, 107, 255),
    'soft': (199, 125, 255, 255),
    'spark1': (176, 79, 196, 255),
    'spark2': (255, 79, 163, 255),
    'spark3': (255, 143, 200, 255),
    'dot': (176, 79, 196, 255),
}

def make(p):
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    d.rounded_rectangle([0, 0, 31, 31], radius=5, fill=p['border'])
    d.rounded_rectangle([1, 1, 30, 30], radius=4, fill=p['bg'])
    d.rounded_rectangle([3, 3, 28, 28], radius=3, outline=p['bg2'], width=1)

    def sparkle(x, y, c):
        d.point((x, y), fill=c)
        d.point((x - 1, y), fill=c)
        d.point((x + 1, y), fill=c)
        d.point((x, y - 1), fill=c)
        d.point((x, y + 1), fill=c)

    sparkle(7, 7, p['spark1'])
    sparkle(26, 15, p['spark2'])
    sparkle(8, 24, p['spark3'])
    d.point((24, 26), fill=p['dot'])

    heart = [
        (22, 4), (23, 4), (26, 4), (27, 4),
        (22, 5), (23, 5), (24, 5), (25, 5), (26, 5), (27, 5),
        (22, 6), (23, 6), (24, 6), (25, 6), (26, 6), (27, 6),
        (23, 7), (24, 7), (25, 7), (26, 7),
        (24, 8), (25, 8),
    ]
    for x, y in heart:
        d.point((x, y), fill=p['pink'])
    d.point((23, 5), fill=(255, 255, 255, 255))

    # capsule with dark outline
    d.rectangle([13, 7, 18, 7], fill=p['dark'])
    d.rectangle([12, 8, 19, 17], fill=p['dark'])
    d.rectangle([13, 18, 18, 18], fill=p['dark'])
    d.rectangle([14, 8, 17, 17], fill=p['cream'])
    d.rectangle([13, 9, 18, 16], fill=p['cream'])
    d.rectangle([14, 9, 15, 12], fill=(255, 255, 255, 255))
    d.rectangle([17, 13, 17, 15], fill=p['soft'])

    # U holder
    for y in range(13, 19):
        d.point((10, y), fill=p['lav'])
        d.point((21, y), fill=p['lav'])
    d.rectangle([11, 19, 20, 19], fill=p['lav'])
    d.rectangle([12, 20, 19, 20], fill=p['lav'])
    d.point((10, 13), fill=p['pink'])
    d.point((21, 13), fill=p['pink'])
    d.point((11, 20), fill=p['soft'])
    d.point((20, 20), fill=p['soft'])

    # stem / base
    d.rectangle([15, 21, 16, 23], fill=p['lav'])
    d.rectangle([13, 24, 18, 25], fill=p['lav'])
    d.point((12, 24), fill=p['pink'])
    d.point((19, 24), fill=p['pink'])
    d.point((14, 25), fill=p['soft'])
    d.point((17, 25), fill=p['soft'])
    return img

for name, palette in (('dark', DARK), ('light', LIGHT)):
    icon = make(palette)
    icon.save('/tmp/icon32-%s.png' % name)
    for size in (1024, 512, 256, 128, 64, 32, 16):
        icon.resize((size, size), Image.NEAREST).save('/tmp/icon-%s-%d.png' % (name, size))
    print(name, 'done')
