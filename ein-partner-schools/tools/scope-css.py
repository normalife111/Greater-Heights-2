"""Scopes tools/app.source.css under .ein-app and writes public/css/app.css.
The admin panel and school portal live inside the website page, so their styles must not touch the rest of the site.
Run after editing app.source.css:  python3 tools/scope-css.py"""
import re, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
src = (root / 'tools/app.source.css').read_text()
src = re.sub(r'/\*.*?\*/', '', src, flags=re.S)
P = '.ein-app'
SPECIAL = {':root': P, 'html': P, 'body': P, '*': f'{P}, {P} *'}

def scope_sel(sel):
    sel = sel.strip()
    if sel in SPECIAL: return SPECIAL[sel]
    return f'{P} {sel}'

def scope(css):
    out, i = [], 0
    while i < len(css):
        j = css.find('{', i)
        if j < 0: break
        head = css[i:j].strip()
        depth, k = 1, j + 1
        while depth:
            depth += {'{': 1, '}': -1}.get(css[k], 0); k += 1
        body = css[j + 1:k - 1]
        if head.startswith('@media') or head.startswith('@supports'):
            out.append(f'{head} {{\n{scope(body)}}}\n')
        elif head.startswith('@'):
            out.append(f'{head} {{{body}}}\n')
        else:
            out.append(', '.join(scope_sel(s) for s in head.split(',')) + f' {{{body}}}\n')
        i = k
    return ''.join(out)

header = '/* GENERATED from tools/app.source.css by tools/scope-css.py: edit the source, not this file. */\n'
(root / 'public/css/app.css').write_text(header + scope(src))
print('ok')
