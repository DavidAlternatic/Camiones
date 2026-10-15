#!/usr/bin/env python3
"""Quita y/o inserta el bloque FMC650-STATUS en un index.html.

  inject.py strip  IN OUT
  inject.py insert IN OUT SNIPPET [ONLY_IDS]

Idempotente: 'insert' siempre quita antes el bloque anterior, así que
ejecutarlo dos veces deja un único bloque. Aborta (código 2) si los
marcadores están descompensados o si el HTML no parece el del popup.
"""
import re
import sys

BEGIN = '<!-- BEGIN FMC650-STATUS -->'
END = '<!-- END FMC650-STATUS -->'
BLOCK = re.compile(r'\n?[ \t]*' + re.escape(BEGIN) + r'.*?' + re.escape(END) + r'[ \t]*\n?', re.S)


def fail(msg):
    sys.stderr.write(f'ERROR: {msg}\n')
    sys.exit(2)


def strip(html):
    if html.count(BEGIN) != html.count(END):
        fail('marcadores BEGIN/END descompensados; revisa el index.html a mano')
    return BLOCK.sub('\n', html)


def main():
    if len(sys.argv) < 4 or sys.argv[1] not in ('strip', 'insert'):
        fail(__doc__)
    mode, src, dst = sys.argv[1:4]
    html = open(src, encoding='utf-8').read()
    if 'id="tacho-popup"' not in html:
        fail('el index.html no contiene #tacho-popup; no es el frontend esperado')
    html = strip(html)

    if mode == 'insert':
        snippet = open(sys.argv[4], encoding='utf-8').read().strip()
        only = sys.argv[5].strip() if len(sys.argv) > 5 else ''
        if only:
            ids = [int(x) for x in only.replace(' ', '').split(',') if x]
            snippet, n = re.subn(r'ONLY_DEVICE_IDS:\s*null,', f'ONLY_DEVICE_IDS: {ids},', snippet)
            if n != 1:
                fail('no se encontró ONLY_DEVICE_IDS en el bloque')
        pos = html.rfind('</body>')
        if pos < 0:
            fail('no hay </body> en el index.html')
        html = html[:pos] + snippet + '\n  ' + html[pos:]
        if html.count(BEGIN) != 1 or html.count(END) != 1:
            fail('tras insertar no hay exactamente un bloque')

    open(dst, 'w', encoding='utf-8').write(html)


if __name__ == '__main__':
    main()
