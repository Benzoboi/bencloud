"""A végleges ER-diagram Graphviz-forrásainak előállítása (a dolgozat 2a. és 2b. ábrája).

A mezőlista az app/backend/prisma/schema.prisma végleges sémáját követi, minden mezővel.
Futtatás: python3 er_diagram_gen.py  ->  er-diagram-vegleges-a.dot, er-diagram-vegleges-b.dot
Renderelés: dot -Tpng -Gdpi=300 er-diagram-vegleges-a.dot -o er-a.png
"""
from html import escape
from textwrap import wrap
from pathlib import Path

# (típus, mezőnév, kulcs, megjegyzés)
ENTITIES = {
    'USER': [
        ('uuid', 'id', 'PK', ''), ('string', 'email', 'UK', ''), ('string', 'username', 'UK', ''),
        ('string', 'passwordHash', '', 'bcrypt'), ('enum', 'role', '', 'ADMIN | USER'),
        ('boolean', 'isActive', '', 'admin általi letiltás (FR-7)'),
        ('datetime', 'createdAt', '', ''), ('datetime', 'updatedAt', '', ''),
    ],
    'FOLDER': [
        ('uuid', 'id', 'PK', ''), ('string', 'name', '', ''),
        ('uuid', 'parentId', 'FK', 'nullable – null = gyökér'), ('uuid', 'ownerId', 'FK', ''),
        ('enum', 'color', '', 'nullable – 8 színű paletta'), ('datetime', 'deletedAt', '', 'nullable – lomtár'),
        ('datetime', 'createdAt', '', ''), ('datetime', 'updatedAt', '', ''),
    ],
    'FILE': [
        ('uuid', 'id', 'PK', ''), ('string', 'name', '', ''), ('uuid', 'folderId', 'FK', ''),
        ('uuid', 'ownerId', 'FK', ''), ('string', 'mimeType', '', ''), ('bigint', 'sizeBytes', '', ''),
        ('string', 'storageKey', 'UK', 'kulcs a StorageService-ben'), ('string', 'thumbnailKey', '', 'nullable'),
        ('json', 'audioTracks', '', 'nullable – ffprobe hangsávok'),
        ('datetime', 'takenAt', '', 'nullable – EXIF felvételi idő'),
        ('datetime', 'deletedAt', '', 'nullable – lomtár'),
        ('datetime', 'createdAt', '', ''), ('datetime', 'updatedAt', '', ''),
    ],
    'PERMISSION': [
        ('uuid', 'id', 'PK', ''), ('enum', 'resourceType', '', 'FILE | FOLDER'),
        ('uuid', 'resourceId', '', 'polimorf hivatkozás'), ('uuid', 'userId', 'FK', 'jogosult (grantee)'),
        ('enum', 'accessLevel', '', 'VIEW | EDIT'), ('datetime', 'createdAt', '', ''),
    ],
    'SHARE_LINK': [
        ('uuid', 'id', 'PK', ''), ('string', 'token', 'UK', ''), ('enum', 'resourceType', '', 'FILE | FOLDER'),
        ('uuid', 'resourceId', '', 'polimorf hivatkozás'), ('uuid', 'createdById', 'FK', ''),
        ('string', 'passwordHash', '', 'nullable'), ('datetime', 'expiresAt', '', 'nullable'),
        ('enum', 'accessLevel', '', 'VIEW | EDIT'), ('datetime', 'createdAt', '', ''),
    ],
    'REFRESH_TOKEN': [
        ('uuid', 'id', 'PK', ''), ('uuid', 'userId', 'FK', ''), ('string', 'tokenHash', '', 'SHA-256'),
        ('boolean', 'revoked', '', ''), ('datetime', 'expiresAt', '', ''), ('datetime', 'createdAt', '', ''),
    ],
    'MEDIA_LIBRARY': [
        ('uuid', 'id', 'PK', ''), ('string', 'name', '', ''), ('enum', 'kind', '', 'MOVIE | SERIES'),
        ('uuid', 'folderId', 'FK', 'a könyvtár gyökérmappája'), ('uuid', 'ownerId', 'FK', ''),
        ('datetime', 'lastScanAt', '', 'nullable'), ('datetime', 'createdAt', '', ''), ('datetime', 'updatedAt', '', ''),
    ],
    'MEDIA_TITLE': [
        ('uuid', 'id', 'PK', ''), ('uuid', 'libraryId', 'FK', ''), ('enum', 'kind', '', 'MOVIE | SERIES'),
        ('uuid', 'fileId', 'FK, UK', 'nullable – csak filmnél'), ('string', 'imdbId', '', 'nullable'),
        ('string', 'title', '', ''), ('string', 'parsedTitle', '', 'fájlnévből kinyert cím'),
        ('string', 'year', '', 'nullable'), ('string', 'plot', '', 'nullable'), ('string[]', 'genres', '', ''),
        ('string', 'director', '', 'nullable'), ('string', 'actors', '', 'nullable'),
        ('string', 'runtime', '', 'nullable'), ('float', 'imdbRating', '', 'nullable'),
        ('string', 'posterKey', '', 'nullable – helyben tárolt borító'),
        ('enum', 'matchStatus', '', 'MATCHED | UNMATCHED | MANUAL'),
        ('datetime', 'createdAt', '', ''), ('datetime', 'updatedAt', '', ''),
    ],
    'MEDIA_EPISODE': [
        ('uuid', 'id', 'PK', ''), ('uuid', 'titleId', 'FK', ''), ('uuid', 'fileId', 'FK, UK', ''),
        ('int', 'season', '', ''), ('int', 'episode', '', ''), ('string', 'name', '', 'nullable'),
        ('string', 'plot', '', 'nullable'), ('string', 'airDate', '', 'nullable'),
        ('float', 'imdbRating', '', 'nullable'), ('datetime', 'createdAt', '', ''), ('datetime', 'updatedAt', '', ''),
    ],
}

# kardinalitás -> Graphviz nyílvég (crow's foot jelölés)
END = {'1': 'teetee', '0..1': 'teeodot', '0..*': 'crowodot', '1..*': 'crowtee'}

def table(name, ref_only=False):
    rows = ENTITIES[name]
    if ref_only:   # a másik ábrán részletezett entitás: csak az azonosító
        rows = [r for r in rows if r[2] == 'PK']
        title = f'{name}<br/><font point-size="9">(mezői: 2a. ábra)</font>'
    else:
        title = name
    out = ['<<table border="1" cellborder="1" cellspacing="0" cellpadding="3" color="#555555">',
           f'<tr><td colspan="4" bgcolor="#dddddd"><b>{title}</b></td></tr>']
    for typ, field, key, note in rows:
        out.append('<tr>'
                   f'<td align="left">{escape(typ)}</td>'
                   f'<td align="left" port="{field}">{escape(field)}</td>'
                   f'<td>{escape(key)}</td>'
                   f'<td align="left">{"".join(escape(x) + '<br align="left"/>' for x in wrap(note, 17)) if note else ""}</td></tr>')
    out.append('</table>>')
    return ''.join(out)

HEADER = '''graph [fontname="Liberation Sans", rankdir=TB, nodesep=0.35, ranksep=0.55, pad=0.1, newrank=true];
    node  [shape=plaintext, fontname="Liberation Sans", fontsize=11];
    edge  [fontname="Liberation Sans", fontsize=10, color="#444444", dir=both, arrowsize=0.9];'''

def edge(a, b, a_card, b_card, label, dashed=False, ports=None):
    style = ', style=dashed' if dashed else ''
    if ports:   # pl. önhivatkozás a tábla bal oldalán: ('parentId:w', 'id:w')
        a, b = f'{a}:{ports[0]}', f'{b}:{ports[1]}'
    return f'    {a} -> {b} [arrowtail={END[a_card]}, arrowhead={END[b_card]}, label=" {label}"{style}];'

def write(path, comment, nodes, edges, ranks):
    lines = [f'// {comment}', '// Generálva: er_diagram_gen.py (a mezőlista ott szerkesztendő).', 'digraph er {', '    ' + HEADER]
    for n, ref in nodes:
        lines.append(f'    {n} [label={table(n, ref)}];')
    lines += edges
    lines += [f'    {{ rank=same; {"; ".join(r)}; }}' for r in ranks]
    lines.append('}')
    Path(path).write_text('\n'.join(lines) + '\n', encoding='utf-8')

here = Path(__file__).parent
write(here / 'er-diagram-vegleges-a.dot',
      '2a. ábra: felhasználók, mappák, fájlok, jogosultságok és tokenek (végleges séma)',
      [('USER', False), ('REFRESH_TOKEN', False), ('FOLDER', False), ('PERMISSION', False),
       ('FILE', False), ('SHARE_LINK', False)],
      [edge('USER', 'REFRESH_TOKEN', '1', '0..*', 'rendelkezik'),
       edge('USER', 'FOLDER', '1', '0..*', 'birtokol'),
       edge('USER', 'FILE', '1', '0..*', 'birtokol'),
       edge('USER', 'PERMISSION', '1', '0..*', 'kap (grantee)'),
       edge('USER', 'SHARE_LINK', '1', '0..*', 'hoz létre'),
       edge('FOLDER', 'FOLDER', '0..1', '0..*', 'almappa\n(parentId)'),
       edge('FOLDER', 'FILE', '1', '0..*', 'tartalmaz'),
       edge('FOLDER', 'PERMISSION', '1', '0..*', 'erőforrás (FOLDER)', dashed=True),
       edge('FILE', 'PERMISSION', '1', '0..*', 'erőforrás (FILE)', dashed=True),
       edge('FOLDER', 'SHARE_LINK', '1', '0..*', 'erőforrás (FOLDER)', dashed=True),
       edge('FILE', 'SHARE_LINK', '1', '0..*', 'erőforrás (FILE)', dashed=True)],
      [('FOLDER', 'REFRESH_TOKEN'), ('FILE', 'PERMISSION')])
write(here / 'er-diagram-vegleges-b.dot',
      '2b. ábra: a médiakönyvtár entitásai és kapcsolataik (végleges séma)',
      [('USER', True), ('FOLDER', True), ('MEDIA_LIBRARY', False), ('MEDIA_TITLE', False),
       ('FILE', True), ('MEDIA_EPISODE', False)],
      [edge('USER', 'MEDIA_LIBRARY', '1', '0..*', 'birtokol'),
       edge('FOLDER', 'MEDIA_LIBRARY', '1', '0..*', 'gyökérmappa'),
       edge('MEDIA_LIBRARY', 'MEDIA_TITLE', '1', '0..*', 'tartalmaz'),
       edge('MEDIA_TITLE', 'MEDIA_EPISODE', '1', '0..*', 'epizódjai (sorozat)'),
       edge('FILE', 'MEDIA_TITLE', '0..1', '0..1', 'film fájlja'),
       edge('FILE', 'MEDIA_EPISODE', '1', '0..1', 'epizód fájlja')],
      [('USER', 'FOLDER'), ('MEDIA_TITLE', 'FILE')])
print('ok')
