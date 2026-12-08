"""Derive XChess piece sets from free Lichess sets by restyling their fills and strokes.

Run through tools/appearance/publish.py; writes public/appearance/pieces/<id>/<wP..bK>.svg.
Sources keep their licence: cburnett GPLv2+, chessnut Apache 2.0, merida GPLv2+.
"""
import pathlib
import re

ROOT = pathlib.Path(__file__).parent
SRC = ROOT / 'vendor' / 'pieces'
OUT = ROOT.resolve().parents[1] / 'public' / 'appearance' / 'pieces'
NAMES = [side + role for side in 'wb' for role in 'PNBRQK']


def gradient(gid, top, bottom):
    return (f'<linearGradient id="{gid}" x1="0" y1="0" x2=".35" y2="1">'
            f'<stop offset="0" stop-color="{top}"/><stop offset="1" stop-color="{bottom}"/></linearGradient>')


def restyle(svg, *, light, dark, outline, detail, black_detail, black_outline=None):
    """light/dark are (top, bottom) gradient stops for white and black bodies."""
    is_black = None

    def run(text, black):
        defs = '<defs>' + gradient('xl', *light) + gradient('xd', *dark) + '</defs>'
        body_fill = 'url(#xd)' if black else 'url(#xl)'
        text = re.sub(r'fill="#fff(?:fff)?"', f'fill="{body_fill if not black else black_detail}"', text)
        text = re.sub(r'fill="#000(?:000)?"', f'fill="{body_fill if black else outline}"', text)
        text = re.sub(r'stroke="#000(?:000)?"', f'stroke="{(black_outline or outline) if black else outline}"', text)
        text = re.sub(r'(fill|stroke)="#(?:ececec|f2f2f2)"', lambda m: f'{m.group(1)}="{black_detail}"', text)
        # Elements without a fill inherit black: body gradient on black pieces, outline on white ones.
        root_fill = body_fill if black else outline
        text = re.sub(r'<svg([^>]*)>', lambda m: f'<svg{m.group(1)} fill="{root_fill}">' + defs, text, count=1)
        return text

    return lambda name: run(svg, name.startswith('b'))


SETS = {
    # Cburnett geometry, warm ivory and ebony with a soft top light.
    'xc-relief': dict(src='cburnett', light=('#fffdf7', '#e8d9bd'), dark=('#5b524b', '#1c1815'),
                      outline='#2a211b', detail='#2a211b', black_detail='#e9dcc5'),
    # Chessnut geometry in the XChess charter: amber and amethyst.
    'xc-ambre': dict(src='chessnut', light=('#fff4dd', '#f2c070'), dark=('#5b47b0', '#241a52'),
                     outline='#3d2a12', detail='#3d2a12', black_detail='#ddd3ff', black_outline='#140e30'),
    # Cburnett in tournament plastic: cream and slate blue.
    'xc-club': dict(src='cburnett', light=('#ffffff', '#dfe3e6'), dark=('#4d5d6c', '#202a33'),
                    outline='#1b2229', detail='#1b2229', black_detail='#dfe8ef'),
}


def main():
    for set_id, spec in SETS.items():
        target = OUT / set_id
        target.mkdir(parents=True, exist_ok=True)
        for name in NAMES:
            svg = (SRC / spec['src'] / f'{name}.svg').read_text()
            style = {k: v for k, v in spec.items() if k != 'src'}
            (target / f'{name}.svg').write_text(restyle(svg, **style)(name))
        print(set_id, 'ok')


if __name__ == '__main__':
    main()
