# pixelize.py: Blender render (RGBA PNG) to the game's art entry JSON.
# Area-average down to w x h, hard alpha cut, quantize to at most N colours,
# emit {w,h,pal,rows} in the same shape as assets/sprites/art-data.mjs.
# Usage: python pixelize.py in.png out.json [w] [h] [colors] [palette.json]
# With a palette.json ({"char": "#rrggbb", ...}) every pixel is mapped to the
# nearest palette colour (palette-locked); otherwise median-cut to N colours.
import sys, json
from PIL import Image

src, dst = sys.argv[1], sys.argv[2]
W = int(sys.argv[3]) if len(sys.argv) > 3 else 16
H = int(sys.argv[4]) if len(sys.argv) > 4 else 16
N = int(sys.argv[5]) if len(sys.argv) > 5 else 6
im = Image.open(src).convert('RGBA')
bbox = im.getchannel('A').point(lambda a: 255 if a > 8 else 0).getbbox()
im = im.crop(bbox)
# fit into the tile with a one pixel margin, bottom aligned
scale = min((W - 2) / im.width, (H - 2) / im.height)
nw, nh = max(1, round(im.width * scale)), max(1, round(im.height * scale))
# premultiply so thin parts keep their colour, area-average, then un-premultiply
pm = im.copy(); pp = pm.load()
for y in range(pm.height):
    for x in range(pm.width):
        r, g, b, a = pp[x, y]; f = a / 255
        pp[x, y] = (round(r * f), round(g * f), round(b * f), a)
small = pm.resize((nw, nh), Image.BOX)
sp = small.load()
for y in range(small.height):
    for x in range(small.width):
        r, g, b, a = sp[x, y]
        if a: sp[x, y] = (min(255, round(r * 255 / a)), min(255, round(g * 255 / a)), min(255, round(b * 255 / a)), a)
tile = Image.new('RGBA', (W, H), (0, 0, 0, 0))
tile.paste(small, ((W - nw) // 2, H - nh))
px = tile.load()
opaque = [(x, y) for y in range(H) for x in range(W) if px[x, y][3] >= 90]
rgb = Image.new('RGB', (len(opaque), 1))
for i, (x, y) in enumerate(opaque):
    rgb.putpixel((i, 0), px[x, y][:3])
PAL = json.load(open(sys.argv[6])) if len(sys.argv) > 6 else None
if PAL:
    pc = {k: tuple(int(v[i:i + 2], 16) for i in (1, 3, 5)) for k, v in PAL.items()}
    def near(c):
        return min(pc, key=lambda k: 0.3 * (pc[k][0] - c[0]) ** 2 + 0.59 * (pc[k][1] - c[1]) ** 2 + 0.11 * (pc[k][2] - c[2]) ** 2)
    rows = [['.'] * W for _ in range(H)]
    for (x, y) in opaque:
        rows[y][x] = near(px[x, y][:3])
    usedc = sorted(set(ch for r in rows for ch in r if ch != '.'))
    json.dump({'w': W, 'h': H, 'pal': {k: PAL[k] for k in usedc}, 'rows': [''.join(r) for r in rows]}, open(dst, 'w'))
    print('\n'.join(''.join(r) for r in rows)); print({k: PAL[k] for k in usedc}); sys.exit(0)
q = rgb.quantize(colors=N, method=Image.Quantize.MEDIANCUT)
qp = q.getpalette()
used = sorted(set(q.get_flattened_data() if hasattr(q, 'get_flattened_data') else q.getdata()))
letters = 'tmgeabcdfhijklnopqrsuvwxyz'
pal = {}
idx = {}
for n, u in enumerate(used):
    ch = letters[n]
    pal[ch] = '#%02x%02x%02x' % tuple(qp[u * 3:u * 3 + 3])
    idx[u] = ch
rows = [['.'] * W for _ in range(H)]
for i, (x, y) in enumerate(opaque):
    rows[y][x] = idx[q.getpixel((i, 0))]
json.dump({'w': W, 'h': H, 'pal': pal, 'rows': [''.join(r) for r in rows]}, open(dst, 'w'))
print('\n'.join(''.join(r) for r in rows)); print(pal)
