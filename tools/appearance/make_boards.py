"""Generate XChess original board textures (1024 px, 8x8) as WebP.

Procedural, seeded and reproducible; run through tools/appearance/publish.py.
Output: public/appearance/boards/<id>.webp
"""
import pathlib

import numpy as np
from PIL import Image, ImageFilter

OUT = pathlib.Path(__file__).resolve().parents[2] / 'public' / 'appearance' / 'boards'
SIZE = 1024
SQ = SIZE // 8


def hexrgb(value):
    value = value.lstrip('#')
    return np.array([int(value[i:i + 2], 16) for i in (0, 2, 4)], dtype=np.float32)


def noise(h, w, grid, rng):
    """Smooth value noise: a random grid upscaled with bicubic filtering."""
    gh, gw = max(2, grid[0]), max(2, grid[1])
    small = Image.fromarray((rng.random((gh, gw)) * 255).astype(np.uint8))
    return np.asarray(small.resize((w, h), Image.BICUBIC), dtype=np.float32) / 255


def fbm(h, w, grid, rng, octaves=5, gain=.5):
    total, amp, norm = np.zeros((h, w), np.float32), 1., 0.
    for octave in range(octaves):
        scale = 2 ** octave
        total += amp * noise(h, w, (grid[0] * scale, grid[1] * scale), rng)
        norm += amp
        amp *= gain
    return total / norm


def ramp(t, stops):
    """Map t in [0, 1] through colour stops [(pos, '#hex'), ...]."""
    t = np.clip(t, 0, 1)
    out = np.zeros(t.shape + (3,), np.float32)
    positions = [p for p, _ in stops]
    colours = [hexrgb(c) for _, c in stops]
    for channel in range(3):
        out[..., channel] = np.interp(t, positions, [c[channel] for c in colours])
    return out


def wood(h, w, rng, stops, rings=64., warp=.7, fibre=.22):
    """Plank texture whose grain runs horizontally: fine parallel growth lines, gently waved."""
    y = np.linspace(0, 1, h, dtype=np.float32)[:, None]
    n = fbm(h, w, (5, 2), rng, octaves=4)
    phase = (y * rings + n * warp * rings / 10) % 1
    late = np.exp(-((phase - .5) / .13) ** 2)
    fibres = fbm(h, w, (h // 2, 6), rng, octaves=2)
    tone = fbm(h, w, (3, 2), rng, 3)
    t = late * .55 + fibres * fibre + tone * .35
    return ramp(t / (.55 + fibre + .35) * 1.15, stops)


def marble(h, w, rng, stops, veins='#000000', scale=1.):
    x = np.linspace(0, 1, w, dtype=np.float32)[None, :]
    y = np.linspace(0, 1, h, dtype=np.float32)[:, None]
    base = ramp(fbm(h, w, (3, 3), rng, 5), stops)
    vein = np.zeros((h, w), np.float32)
    for k, (fx, fy, width, amp) in enumerate([(2.2, 1.3, .05, .42), (1.1, -2.6, .025, .28), (3.4, .8, .015, .2)]):
        n = fbm(h, w, (int(3 * scale) + k, int(3 * scale) + k), rng, octaves=6)
        line = np.abs(np.sin((x * fx + y * fy + n * 2.6) * np.pi))
        vein += amp * np.exp(-(line / width) ** 2)
    blurred = Image.fromarray(np.clip(vein * 255, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.4))
    vein = np.asarray(blurred, dtype=np.float32) / 255 * .85
    v = hexrgb(veins)
    return base * (1 - vein[..., None]) + v * vein[..., None]


def grain(h, w, rng, stops, streak=.25):
    """Stone-like grain with faint diagonal streaks (slate, basalt)."""
    t = fbm(h, w, (8, 8), rng, octaves=6, gain=.6)
    s = fbm(h, w, (2, 40), rng, octaves=3)
    return ramp(t * (1 - streak) + s * streak, stops)


def linen(h, w, rng, stops):
    weft = fbm(h, w, (h // 2, 4), rng, octaves=2)
    warp_ = fbm(h, w, (4, w // 2), rng, octaves=2)
    t = .5 + (weft - .5) * .9 + (warp_ - .5) * .9 + (fbm(h, w, (5, 5), rng, 3) - .5) * .5
    return ramp(t, stops)


def board(light, dark, seed, inlay=None, rotate_dark=False, bevel=.10):
    rng = np.random.default_rng(seed)
    img = np.zeros((SIZE, SIZE, 3), np.float32)
    lt, dk = light(rng), dark(rng)
    for r in range(8):
        for c in range(8):
            ys, xs = slice(r * SQ, (r + 1) * SQ), slice(c * SQ, (c + 1) * SQ)
            is_dark = (r + c) % 2
            src = dk if is_dark else lt
            ox, oy = rng.integers(0, SIZE - SQ, 2)
            tile = src[oy:oy + SQ, ox:ox + SQ]
            if rotate_dark and is_dark:
                tile = np.rot90(tile)
            img[ys, xs] = tile
    if bevel:
        # Hairline joint between squares, like real inlay.
        shade = np.ones((SIZE, SIZE), np.float32)
        for k in range(1, 8):
            shade[k * SQ - 1:k * SQ + 1, :] *= 1 - bevel
            shade[:, k * SQ - 1:k * SQ + 1] *= 1 - bevel
        img *= shade[..., None]
    if inlay:
        img = img * .97 + hexrgb(inlay) * .03
    return Image.fromarray(np.clip(img, 0, 255).astype(np.uint8))


def full(fn):
    return lambda rng: fn(SIZE, SIZE, rng)


BOARDS = {
    'xc-marqueterie': dict(
        light=full(lambda h, w, r: wood(h, w, r, [(0, '#f1d9ad'), (.55, '#e3c18c'), (1, '#c99b62')], rings=70)),
        dark=full(lambda h, w, r: wood(h, w, r, [(0, '#8a5634'), (.5, '#6c3f24'), (1, '#4a2816')], rings=58, warp=1)),
        seed=11, rotate_dark=True),
    'xc-erable': dict(
        light=full(lambda h, w, r: wood(h, w, r, [(0, '#f6e6c8'), (.6, '#ecd3a6'), (1, '#dcb882')], rings=40, fibre=.14)),
        dark=full(lambda h, w, r: wood(h, w, r, [(0, '#c99560'), (.6, '#b47d47'), (1, '#93602f')], rings=40, fibre=.14)),
        seed=23, bevel=.05),
    'xc-ebene': dict(
        light=full(lambda h, w, r: wood(h, w, r, [(0, '#e9dcc4'), (1, '#cbb795')], rings=60, fibre=.25)),
        dark=full(lambda h, w, r: wood(h, w, r, [(0, '#4b3a33'), (.5, '#33261f'), (1, '#1d1512')], rings=80, warp=.6)),
        seed=31, rotate_dark=True),
    'xc-carrare': dict(
        light=full(lambda h, w, r: marble(h, w, r, [(0, '#f4f2ee'), (1, '#dedad3')], veins='#8f8a85')),
        dark=full(lambda h, w, r: marble(h, w, r, [(0, '#466457'), (1, '#2b4239')], veins='#d6e2d8', scale=1.3)),
        seed=7),
    'xc-onyx': dict(
        light=full(lambda h, w, r: marble(h, w, r, [(0, '#e9e1d4'), (1, '#cdbfa8')], veins='#9c7f5c')),
        dark=full(lambda h, w, r: marble(h, w, r, [(0, '#3b3a40'), (1, '#1f1e23')], veins='#c9b48d', scale=1.2)),
        seed=19),
    'xc-ardoise': dict(
        light=full(lambda h, w, r: grain(h, w, r, [(0, '#d9dcdc'), (1, '#b9bec0')], streak=.15)),
        dark=full(lambda h, w, r: grain(h, w, r, [(0, '#5d6872'), (1, '#3c454e')], streak=.35)),
        seed=5),
    'xc-lin': dict(
        light=full(lambda h, w, r: linen(h, w, r, [(0, '#e7dcc6'), (1, '#f6efe0')])),
        dark=full(lambda h, w, r: linen(h, w, r, [(0, '#5b6f86'), (1, '#7d92a8')])),
        seed=3, bevel=.04),
    'xc-terrecuite': dict(
        light=full(lambda h, w, r: grain(h, w, r, [(0, '#f0dcc2'), (1, '#e1c5a2')], streak=.05)),
        dark=full(lambda h, w, r: grain(h, w, r, [(0, '#b5654a'), (1, '#8f4733')], streak=.08)),
        seed=41, bevel=.06),
}


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for name, spec in BOARDS.items():
        image = board(**spec).filter(ImageFilter.UnsharpMask(radius=1, percent=40, threshold=2))
        path = OUT / f'{name}.webp'
        image.save(path, 'WEBP', quality=82, method=6)
        print(f'{path.name}: {path.stat().st_size // 1024} KB')


if __name__ == '__main__':
    main()
