"""CueLingo AI proxy tests (QuickJS + stand-in crypto / fetch).

    python3 tests/run_worker.py

The Worker is a pure ES module, so it is loaded here exactly as shipped:
the final `export { ... }` list becomes a global namespace object and the
async test promise is driven with QuickJS's job queue. No network, no keys.
"""
import json
import os
import re
import sys

import quickjs

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)

WORKER = os.path.join(ROOT, 'worker', 'src', 'index.js')
TESTS = os.path.join(HERE, 'worker.test.js')


def load_worker_source():
    src = open(WORKER, encoding='utf-8').read()
    if 'export {' not in src or 'export default' not in src:
        raise SystemExit('worker/src/index.js must end with `export { ... }` and `export default`')
    src, count = re.subn(r'^export \{([^}]*)\};', r'globalThis.CueLingoWorker = {\1};', src, flags=re.M)
    if count != 1:
        raise SystemExit('could not find exactly one `export { ... };` block')
    src = re.sub(r'^export default .*$', '', src, flags=re.M)
    return src


def main():
    ctx = quickjs.Context()
    ctx.eval(load_worker_source())
    ctx.eval(open(TESTS, encoding='utf-8').read())

    steps = 0
    while not ctx.eval('globalThis.__workerDone'):
        ctx.execute_pending_job()
        steps += 1
        if steps > 200000:
            print('[worker] FAIL: async test never settled')
            return 2

    result = json.loads(ctx.eval('JSON.stringify(globalThis.__workerResult)'))
    if not result.get('ok'):
        print('[worker] FAIL: %s' % result.get('error'))
        print('  (promise jobs run: %d)' % steps)
        return 2

    summary = json.loads(result['value'])
    print('[worker] %d/%d assertions passed' % (summary['pass'], summary['total']))
    for f in summary['fails']:
        print('  FAIL %s | %s' % (f['name'], f['detail'][:400]))
    if summary['fails']:
        return 2
    return 0


if __name__ == '__main__':
    sys.exit(main())
