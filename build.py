#!/usr/bin/env python3
"""Bundle src/* into the single deployable index.html.

    python3 build.py            # write index.html
    python3 build.py --check    # verify index.html is up to date
"""
import base64
import os
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(ROOT, 'src')
OUT = os.path.join(ROOT, 'index.html')

PARTS = {
    '@@STYLES@@': 'styles.css',
    '@@CORE@@': 'core.js',
    '@@I18N@@': 'i18n.js',
    '@@AUTH@@': 'auth.js',
    '@@UI@@': 'ui.js',
}


def build() -> str:
    html = open(os.path.join(SRC, 'index.template.html'), encoding='utf-8').read()
    for token, name in PARTS.items():
        body = open(os.path.join(SRC, name), encoding='utf-8').read()
        if '</script' in body.lower() and name.endswith('.js'):
            raise SystemExit('refusing to inline %s: contains </script>' % name)
        html = html.replace(token, body)
    font = base64.b64encode(open(os.path.join(SRC, 'assets', 'inter-latin.woff2'), 'rb').read()).decode()
    html = html.replace('@@FONT@@', font)
    return html


def main() -> int:
    html = build()
    if '--check' in sys.argv:
        current = open(OUT, encoding='utf-8').read() if os.path.exists(OUT) else ''
        if current != html:
            print('index.html is stale — run python3 build.py')
            return 1
        print('index.html is up to date (%d KB)' % (len(html.encode()) // 1024))
        return 0
    with open(OUT, 'w', encoding='utf-8') as fh:
        fh.write(html)
    print('built index.html — %d KB' % (len(html.encode()) // 1024))
    return 0


if __name__ == '__main__':
    sys.exit(main())
