# compare.py: parity check between golden captures.
# Usage: python compare.py <candidateDir> <baselineDir1> <baselineDir2> [<baselineDirN> ...]
# Needs Pillow (pip install pillow). The baseline directories are repeat captures
# of the SAME build; pixels that differ between any two of them are animation
# noise (idle blinks, wandering NPCs) and form a mask, dilated by 2 px. The
# candidate passes a view when it differs from the first baseline in ZERO pixels
# outside that mask. Exit code 1 on any failing view.
import sys, os, json
from PIL import Image, ImageChops, ImageFilter

cand, bases = sys.argv[1], sys.argv[2:]
if len(bases) < 2:
    sys.exit('need at least two baseline directories to learn the noise mask')
views = sorted(k for k in json.load(open(os.path.join(bases[0], 'manifest.json'))))
bad = 0
for v in views:
    imgs = [Image.open(os.path.join(b, v + '.png')).convert('RGB') for b in bases]
    mask = Image.new('L', imgs[0].size, 0)
    for i in range(len(imgs)):
        for j in range(i + 1, len(imgs)):
            d = ImageChops.difference(imgs[i], imgs[j]).convert('L').point(lambda p: 255 if p else 0)
            mask = ImageChops.lighter(mask, d)
    mask = mask.filter(ImageFilter.MaxFilter(5))
    c = Image.open(os.path.join(cand, v + '.png')).convert('RGB')
    diff = ImageChops.difference(c, imgs[0]).convert('L').point(lambda p: 255 if p else 0)
    outside = ImageChops.subtract(diff, mask)
    n = sum(1 for p in outside.get_flattened_data() if p) if hasattr(outside, 'get_flattened_data') else sum(1 for p in outside.getdata() if p)
    noise = sum(1 for p in (mask.get_flattened_data() if hasattr(mask, 'get_flattened_data') else mask.getdata()) if p)
    print(('PASS' if n == 0 else 'FAIL'), v, 'changed px outside noise mask:', n, '(mask px:', noise, ')')
    if n: bad = 1
sys.exit(bad)
