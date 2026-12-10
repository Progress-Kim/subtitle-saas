"""CueLingo engine tests (QuickJS, no DOM).

    python3 tests/run_core.py
"""
import base64
import json
import os
import sys
import tempfile
import zipfile

import quickjs

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)


def main():
    core = open(os.path.join(ROOT, 'src', 'core.js'), encoding='utf-8').read()
    tests = open(os.path.join(HERE, 'core.test.js'), encoding='utf-8').read()
    ctx = quickjs.Context()
    ctx.eval(core)
    res = json.loads(ctx.eval(tests))

    total, passed = res['total'], res['pass']
    print('[engine] %d/%d assertions passed' % (passed, total))
    for f in res['fails']:
        print('  FAIL %s | %s' % (f['name'], f['detail'][:300]))

    # Cross-check the generated ZIP with Python's own zipfile reader.
    zip_ok = True
    try:
        raw = bytes(bytearray(res['zip']))
        with tempfile.NamedTemporaryFile(suffix='.zip', delete=False) as fh:
            fh.write(raw)
            path = fh.name
        with zipfile.ZipFile(path) as z:
            names = z.namelist()
            a = z.read('a.txt').decode()
            b = z.read('b.txt').decode()
        os.unlink(path)
        zip_ok = names == ['a.txt', 'b.txt'] and a == 'hello' and b == '안녕'
        print('[zip] %s  names=%s  a=%r  b=%r' % ('OK' if zip_ok else 'FAIL', names, a, b))
    except Exception as exc:  # pragma: no cover
        zip_ok = False
        print('[zip] FAIL', exc)

    fails = len(res['fails']) + (0 if zip_ok else 1)
    print('\nTOTAL %d  PASS %d  FAIL %d' % (total + 1, total + 1 - fails, fails))
    return 0 if fails == 0 else 2


if __name__ == '__main__':
    sys.exit(main())
