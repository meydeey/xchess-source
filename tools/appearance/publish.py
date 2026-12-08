"""Publish the board and piece catalogue: public/appearance/ and src/core/appearance-catalog.json.

python3 -I tools/appearance/publish.py

Sources: tools/appearance/vendor/ (Lichess, licences in LICHESS-COPYING.md), the generators
make_boards.py and make_pieces.py. Every run rewrites the catalogue and the assets it lists.
"""
import json
import pathlib
import shutil
import sys

from PIL import Image

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import make_boards  # noqa: E402
import make_pieces  # noqa: E402

REPO = HERE.parents[1]
VENDOR = HERE / 'vendor'
PUBLIC = REPO / 'public' / 'appearance'
CATALOG = REPO / 'src' / 'core' / 'appearance-catalog.json'
NAMES = [side + role for side in 'wb' for role in 'PNBRQK']
LOCALES = ['fr', 'en', 'es', 'pt-BR', 'de']
LICHESS_BOARD = 'AGPL-3.0-or-later · lila authors, pirouetti'
XCHESS = 'XChess'


def n(fr, en, es, pt, de):
    return dict(zip(LOCALES, [fr, en, es, pt, de]))


# id, names, source, image file in vendor (or None for a flat board), colours of flat boards, licence
BOARDS = [
    ('brown', n('Marron', 'Brown', 'Marrón', 'Marrom', 'Braun'), 'lichess', None, ('#f0d9b5', '#b58863'), LICHESS_BOARD),
    ('blue', n('Bleu', 'Blue', 'Azul', 'Azul', 'Blau'), 'lichess', None, ('#dee3e6', '#8ca2ad'), LICHESS_BOARD),
    ('green', n('Vert', 'Green', 'Verde', 'Verde', 'Grün'), 'lichess', None, ('#ffffdd', '#86a666'), LICHESS_BOARD),
    ('purple', n('Violet', 'Purple', 'Morado', 'Roxo', 'Lila'), 'lichess', None, ('#9f90b0', '#7d4a8d'), LICHESS_BOARD),
    ('ic', n('IC', 'IC', 'IC', 'IC', 'IC'), 'lichess', None, ('#ececec', '#c1c18e'), LICHESS_BOARD),
    ('wood4', n('Bois 4', 'Wood 4', 'Madera 4', 'Madeira 4', 'Holz 4'), 'lichess', 'wood4.jpg', None, LICHESS_BOARD),
    ('wood', n('Bois', 'Wood', 'Madera', 'Madeira', 'Holz'), 'lichess', 'wood.jpg', None, LICHESS_BOARD),
    ('wood2', n('Bois 2', 'Wood 2', 'Madera 2', 'Madeira 2', 'Holz 2'), 'lichess', 'wood2.jpg', None, LICHESS_BOARD),
    ('wood3', n('Bois 3', 'Wood 3', 'Madera 3', 'Madeira 3', 'Holz 3'), 'lichess', 'wood3.jpg', None, LICHESS_BOARD),
    ('maple', n('Érable', 'Maple', 'Arce', 'Bordo', 'Ahorn'), 'lichess', 'maple.jpg', None, LICHESS_BOARD),
    ('maple2', n('Érable 2', 'Maple 2', 'Arce 2', 'Bordo 2', 'Ahorn 2'), 'lichess', 'maple2.jpg', None, LICHESS_BOARD),
    ('olive', n('Olive', 'Olive', 'Oliva', 'Oliva', 'Olive'), 'lichess', 'olive.jpg', None, LICHESS_BOARD),
    ('marble', n('Marbre', 'Marble', 'Mármol', 'Mármore', 'Marmor'), 'lichess', 'marble.jpg', None, LICHESS_BOARD),
    ('blue-marble', n('Marbre bleu', 'Blue marble', 'Mármol azul', 'Mármore azul', 'Blauer Marmor'), 'lichess', 'blue-marble.jpg', None, LICHESS_BOARD),
    ('blue2', n('Bleu 2', 'Blue 2', 'Azul 2', 'Azul 2', 'Blau 2'), 'lichess', 'blue2.jpg', None, LICHESS_BOARD),
    ('blue3', n('Bleu 3', 'Blue 3', 'Azul 3', 'Azul 3', 'Blau 3'), 'lichess', 'blue3.jpg', None, LICHESS_BOARD),
    ('canvas2', n('Toile', 'Canvas', 'Lienzo', 'Tela', 'Leinwand'), 'lichess', 'canvas2.jpg', None, LICHESS_BOARD),
    ('leather', n('Cuir', 'Leather', 'Cuero', 'Couro', 'Leder'), 'lichess', 'leather.jpg', None, LICHESS_BOARD),
    ('metal', n('Métal', 'Metal', 'Metal', 'Metal', 'Metall'), 'lichess', 'metal.jpg', None, LICHESS_BOARD),
    ('grey', n('Gris', 'Grey', 'Gris', 'Cinza', 'Grau'), 'lichess', 'grey.jpg', None, LICHESS_BOARD),
    ('green-plastic', n('Plastique vert', 'Green plastic', 'Plástico verde', 'Plástico verde', 'Grüner Kunststoff'), 'lichess', 'green-plastic.png', None, LICHESS_BOARD),
    ('pink-pyramid', n('Pyramide rose', 'Pink pyramid', 'Pirámide rosa', 'Pirâmide rosa', 'Rosa Pyramide'), 'lichess', 'pink-pyramid.png', None, LICHESS_BOARD),
    ('purple-diag', n('Violet rayé', 'Purple stripes', 'Morado rayado', 'Roxo listrado', 'Lila gestreift'), 'lichess', 'purple-diag.png', None, LICHESS_BOARD),
    ('newspaper', n('Journal', 'Newspaper', 'Periódico', 'Jornal', 'Zeitung'), 'lichess', 'newspaper.svg', ('#f5f1e8', '#b8b1a2'), LICHESS_BOARD),
    ('xc-marqueterie', n('Marqueterie', 'Marquetry', 'Marquetería', 'Marchetaria', 'Intarsie'), 'xchess', 'gen', None, XCHESS),
    ('xc-erable', n('Érable miel', 'Honey maple', 'Arce miel', 'Bordo mel', 'Honigahorn'), 'xchess', 'gen', None, XCHESS),
    ('xc-ebene', n('Ébène et buis', 'Ebony and boxwood', 'Ébano y boj', 'Ébano e buxo', 'Ebenholz und Buchs'), 'xchess', 'gen', None, XCHESS),
    ('xc-carrare', n('Carrare et serpentine', 'Carrara and serpentine', 'Carrara y serpentina', 'Carrara e serpentina', 'Carrara und Serpentin'), 'xchess', 'gen', None, XCHESS),
    ('xc-onyx', n('Onyx et travertin', 'Onyx and travertine', 'Ónix y travertino', 'Ônix e travertino', 'Onyx und Travertin'), 'xchess', 'gen', None, XCHESS),
    ('xc-ardoise', n('Ardoise', 'Slate', 'Pizarra', 'Ardósia', 'Schiefer'), 'xchess', 'gen', None, XCHESS),
    ('xc-lin', n('Lin et indigo', 'Linen and indigo', 'Lino e índigo', 'Linho e índigo', 'Leinen und Indigo'), 'xchess', 'gen', None, XCHESS),
    ('xc-terrecuite', n('Terre cuite', 'Terracotta', 'Terracota', 'Terracota', 'Terrakotta'), 'xchess', 'gen', None, XCHESS),
    ('xc-tournoi', n('Tournoi', 'Tournament', 'Torneo', 'Torneio', 'Turnier'), 'solid', None, ('#ebecd0', '#739552'), XCHESS),
    ('xc-brume', n('Brume', 'Mist', 'Bruma', 'Névoa', 'Nebel'), 'solid', None, ('#e6eaed', '#8797a6'), XCHESS),
    ('xc-sable', n('Sable', 'Sand', 'Arena', 'Areia', 'Sand'), 'solid', None, ('#f1e4cf', '#bb8f5d'), XCHESS),
    ('xc-amethyste', n('Améthyste', 'Amethyst', 'Amatista', 'Ametista', 'Amethyst'), 'solid', None, ('#e7e0fb', '#8a73d6'), XCHESS),
    ('xc-emeraude', n('Émeraude', 'Emerald', 'Esmeralda', 'Esmeralda', 'Smaragd'), 'solid', None, ('#e0f0e7', '#4f9d7f'), XCHESS),
    ('xc-corail', n('Corail', 'Coral', 'Coral', 'Coral', 'Koralle'), 'solid', None, ('#f8e5dc', '#cd735f'), XCHESS),
    ('xc-saphir', n('Saphir', 'Sapphire', 'Zafiro', 'Safira', 'Saphir'), 'solid', None, ('#dde7fa', '#5b7fc4'), XCHESS),
    ('xc-nuit', n('Nuit douce', 'Soft night', 'Noche suave', 'Noite suave', 'Sanfte Nacht'), 'solid', None, ('#bdbccb', '#5d5b72'), XCHESS),
]

# id, names (None: proper noun), group, source (vendor dir or 'gen'), licence and author
PIECES = [
    ('cburnett', 'Cburnett', 'classic', 'cburnett', 'GPL-2.0-or-later · Colin M.L. Burnett'),
    ('merida', 'Merida', 'classic', 'merida', 'GPL-2.0-or-later · Armando Hernandez Marroquin'),
    ('chessnut', 'Chessnut', 'classic', 'chessnut', 'Apache-2.0 · Alexis Luengas'),
    ('kosal', 'Kosal', 'classic', 'kosal', 'AGPL-3.0-or-later · lila authors'),
    ('mpchess', 'MPChess', 'classic', 'mpchess', 'GPL-3.0-or-later · Maxime Chupin'),
    ('governor', 'Governor', 'classic', 'governor', 'AGPL-3.0-or-later · lila authors'),
    ('pirouetti', 'Pirouetti', 'classic', 'pirouetti', 'AGPL-3.0-or-later · pirouetti'),
    ('papercut', 'Papercut', 'classic', 'papercut', 'CC-BY-4.0 · Nikolay Anzarov'),
    ('fantasy', 'Fantasy', 'illustrated', 'fantasy', 'MIT · Maurizio Monge'),
    ('celtic', 'Celtic', 'illustrated', 'celtic', 'MIT · Maurizio Monge'),
    ('spatial', 'Spatial', 'illustrated', 'spatial', 'MIT · Maurizio Monge'),
    ('rhosgfx', 'RhosGFX', 'illustrated', 'rhosgfx', 'CC0-1.0 · RhosGFX'),
    ('firi', 'Firi', 'illustrated', 'firi', 'CC-BY-4.0 · James Faure'),
    ('pixel', 'Pixel', 'fun', 'pixel', 'AGPL-3.0-or-later · therealqtpi'),
    ('kiwen-suwi', 'Kiwen-suwi', 'fun', 'kiwen-suwi', 'CC-BY-4.0 · neverRare'),
    ('letter', n('Lettres', 'Letters', 'Letras', 'Letras', 'Buchstaben'), 'fun', 'letter', 'AGPL-3.0-or-later · usolando'),
    ('shapes', n('Formes', 'Shapes', 'Formas', 'Formas', 'Formen'), 'fun', 'shapes', 'CC-BY-SA-4.0 · flugsio'),
    ('xc-relief', n('Relief ivoire', 'Ivory relief', 'Relieve marfil', 'Relevo marfim', 'Elfenbeinrelief'), 'xchess', 'gen', 'GPL-2.0-or-later · XChess, from Cburnett'),
    ('xc-club', n('Club', 'Club', 'Club', 'Clube', 'Klub'), 'xchess', 'gen', 'GPL-2.0-or-later · XChess, from Cburnett'),
    ('xc-ambre', n('Ambre et améthyste', 'Amber and amethyst', 'Ámbar y amatista', 'Âmbar e ametista', 'Bernstein und Amethyst'), 'xchess', 'gen', 'Apache-2.0 · XChess, from Chessnut'),
]


def square_colours(image):
    """Average colour of a light (a8) and a dark (b8) square."""
    small = image.convert('RGB').resize((64, 64))

    def avg(x0):
        px = [small.getpixel((x, y)) for x in range(x0 + 2, x0 + 6) for y in range(2, 6)]
        return '#' + ''.join(f'{round(sum(c[i] for c in px) / len(px)):02x}' for i in range(3))
    return avg(0), avg(8)


def main():
    if PUBLIC.exists():
        shutil.rmtree(PUBLIC)
    (PUBLIC / 'boards').mkdir(parents=True)
    make_boards.main()
    make_pieces.main()

    boards = []
    for bid, names, source, file, colours, licence in BOARDS:
        entry = {'id': bid, 'name': names, 'source': source, 'licence': licence}
        if file == 'gen':
            image = Image.open(PUBLIC / 'boards' / f'{bid}.webp')
            entry['image'] = 'webp'
            entry['light'], entry['dark'] = square_colours(image)
        elif file and file.endswith('.svg'):
            shutil.copy(VENDOR / 'boards' / file, PUBLIC / 'boards' / f'{bid}.svg')
            entry['image'] = 'svg'
            entry['light'], entry['dark'] = colours
        elif file:
            image = Image.open(VENDOR / 'boards' / file).convert('RGB')
            image.resize((1024, 1024), Image.LANCZOS).save(PUBLIC / 'boards' / f'{bid}.webp', 'WEBP', quality=86, method=6)
            entry['image'] = 'webp'
            entry['light'], entry['dark'] = square_colours(image)
        else:
            entry['light'], entry['dark'] = colours
        boards.append(entry)

    sets = []
    for pid, names, group, source, licence in PIECES:
        if source != 'gen':
            shutil.copytree(VENDOR / 'pieces' / source, PUBLIC / 'pieces' / pid)
        for name in NAMES:
            assert (PUBLIC / 'pieces' / pid / f'{name}.svg').is_file(), (pid, name)
        sets.append({'id': pid, 'name': names, 'group': group, 'licence': licence})

    catalog = {'defaults': {'board': 'wood4', 'pieces': 'cburnett'}, 'boards': boards, 'sets': sets}
    CATALOG.write_text(json.dumps(catalog, ensure_ascii=False, indent=1) + '\n')
    shutil.copy(VENDOR / 'LICHESS-COPYING.md', PUBLIC / 'LICHESS-COPYING.md')
    lines = ['# Plateaux et pièces XChess', '',
             'Généré par `tools/appearance/publish.py`. Ressources Lichess issues de lichess-org/lila',
             '(détail des licences dans LICHESS-COPYING.md), créations XChess sous la licence du projet.', '',
             '| Ressource | Licence et auteur |', '| --- | --- |']
    lines += [f'| boards/{b["id"]} | {b["licence"]} |' for b in boards if b.get('image')]
    lines += [f'| pieces/{s["id"]} | {s["licence"]} |' for s in sets]
    (PUBLIC / 'NOTICE.md').write_text('\n'.join(lines) + '\n')
    size = sum(f.stat().st_size for f in PUBLIC.rglob('*') if f.is_file())
    print(f'{len(boards)} plateaux, {len(sets)} jeux, {size // 1024} KB dans public/appearance')


if __name__ == '__main__':
    main()
