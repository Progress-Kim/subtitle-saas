#!/usr/bin/env python3
"""Security checks for firestore.rules (offline, no emulator).

    python3 tests/check_rules.py

The Firestore emulator needs Java + the Firebase CLI, so this file evaluates the
rule set itself: it parses the `match` / `allow` statements this project uses
(own-uid checks, `if false`, the default-deny glob) and asks it about the exact
requests the app makes. Anything the parser does not understand fails loudly
instead of being treated as allowed.
"""
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RULES = os.path.join(ROOT, 'firestore.rules')

TOKEN = re.compile(
    r'(?P<match>\bmatch\s+(?P<path>/[^\s]*)\s*\{)'
    r'|(?P<allow>\ballow\s+(?P<methods>[^:;]+):\s*(?P<cond>[^;]+);)'
    r'|(?P<open>\{)'
    r'|(?P<close>\})'
)

results = []


def check(name, cond, detail=''):
    results.append((name, bool(cond), detail))
    if not cond:
        print('  FAIL %s | %s' % (name, detail))


def strip_comments(text):
    out = []
    for line in text.splitlines():
        line = re.sub(r'//.*$', '', line)
        out.append(line)
    return '\n'.join(out)


def parse(text):
    """→ list of (path, [(methods, condition), ...])"""
    src = strip_comments(text)
    stack = []          # list of [path or None, allows]
    done = []
    for m in TOKEN.finditer(src):
        if m.group('match'):
            stack.append([m.group('path').rstrip('{'), []])
        elif m.group('allow'):
            if not stack:
                raise ValueError('allow outside any match block')
            methods = [x.strip() for x in m.group('methods').split(',')]
            stack[-1][1].append((methods, m.group('cond').strip()))
        elif m.group('open'):
            stack.append([None, []])
        elif m.group('close'):
            if not stack:
                raise ValueError('unbalanced }')
            path, allows = stack.pop()
            if path:
                done.append((path, allows))
    if stack:
        raise ValueError('unbalanced { (%d block(s) left open)' % len(stack))
    return done


def seg_match(pattern, path, bindings):
    if not pattern:
        return not path
    head = pattern[0]
    if head.startswith('{') and head.endswith('=**}'):
        bindings[head[2:-4]] = '/'.join(path)
        return True
    if not path:
        return False
    if head.startswith('{') and head.endswith('}'):
        bindings[head[1:-1]] = path[0]
        return seg_match(pattern[1:], path[1:], bindings)
    if head != path[0]:
        return False
    return seg_match(pattern[1:], path[1:], bindings)


def eval_cond(cond, bindings, auth):
    c = cond.strip()
    if c.startswith('if '):
        c = c[3:].strip()
    for name, value in bindings.items():
        c = re.sub(r'\b%s\b' % re.escape(name), json.dumps(value), c)
    c = re.sub(r'request\.auth\.uid\b', '(__auth or {}).get("uid")', c)
    c = re.sub(r'request\.auth\.token\.email\b', '(__auth or {}).get("email")', c)
    c = re.sub(r'request\.auth\s*!=\s*null', '__auth is not None', c)
    c = re.sub(r'request\.auth\s*==\s*null', '__auth is None', c)
    c = re.sub(r'\bnull\b', 'None', c)
    c = c.replace('&&', ' and ').replace('||', ' or ')
    c = re.sub(r'\btrue\b', 'True', c)
    c = re.sub(r'\bfalse\b', 'False', c)
    c = re.sub(r'!(?!=)', ' not ', c)
    if 'request' in c:
        raise ValueError('unsupported rule expression %r' % cond)
    try:
        return bool(eval(c, {'__builtins__': {}}, {'__auth': auth}))
    except Exception as exc:
        raise ValueError('cannot evaluate rule condition %r (%s)' % (cond, exc))


def allowed(blocks, path, method, auth):
    """Firestore: any matching allow statement that covers the method wins."""
    segments = [s for s in path.strip('/').split('/') if s]
    verdict = False
    for pattern, allows in blocks:
        bindings = {}
        if not seg_match([s for s in pattern.split('/') if s], segments, bindings):
            continue
        for methods, cond in allows:
            if method in methods or ('read' in methods and method in ('get', 'list')) \
                    or ('write' in methods and method in ('create', 'update', 'delete')):
                if eval_cond(cond, bindings, auth):
                    verdict = True
    return verdict


def main():
    if not os.path.exists(RULES):
        print('  FAIL rules.exists | %s missing' % RULES)
        return 2
    text = open(RULES, encoding='utf-8').read()
    check('rules.version', "rules_version = '2';" in text)
    check('rules.service', 'service cloud.firestore {' in text)
    try:
        blocks = parse(text)
    except ValueError as exc:
        check('rules.parse', False, exc)
        return summary()

    paths = [p for p, _ in blocks]
    check('rules.blocks', len(blocks) >= 4, paths)
    check('rules.has-default-deny', '/{document=**}' in paths, paths)

    owner = {'uid': 'u1', 'email': 'me@example.com'}
    other = {'uid': 'u2', 'email': 'other@example.com'}

    # --- the workspace document -------------------------------------------
    check('app: owner read', allowed(blocks, 'users/u1/app/state', 'get', owner))
    check('app: owner write', allowed(blocks, 'users/u1/app/state', 'update', owner))
    check('app: owner create', allowed(blocks, 'users/u1/app/state', 'create', owner))
    check('app: other read denied', not allowed(blocks, 'users/u1/app/state', 'get', other))
    check('app: other write denied', not allowed(blocks, 'users/u1/app/state', 'update', other))
    check('app: anonymous read denied', not allowed(blocks, 'users/u1/app/state', 'get', None))
    check('app: anonymous write denied', not allowed(blocks, 'users/u1/app/state', 'update', None))
    check('app: owner may use any app doc', allowed(blocks, 'users/u1/app/notes', 'update', owner))
    check('app: deeper path denied', not allowed(blocks, 'users/u1/app/state/extra/x', 'update', owner))

    # --- billing (client reads, server writes) ----------------------------
    check('billing: owner read', allowed(blocks, 'users/u1/billing/status', 'get', owner))
    check('billing: owner write denied', not allowed(blocks, 'users/u1/billing/status', 'update', owner))
    check('billing: owner create denied', not allowed(blocks, 'users/u1/billing/status', 'create', owner))
    check('billing: other read denied', not allowed(blocks, 'users/u1/billing/status', 'get', other))
    check('billing: anonymous read denied', not allowed(blocks, 'users/u1/billing/status', 'get', None))

    # --- profile document is read-only for the owner ----------------------
    check('profile: owner read', allowed(blocks, 'users/u1', 'get', owner))
    check('profile: owner write denied', not allowed(blocks, 'users/u1', 'update', owner))

    # --- everything else ---------------------------------------------------
    check('other: random path denied', not allowed(blocks, 'projects/p1', 'get', owner))
    check('other: other user app denied', not allowed(blocks, 'users/u2/app/state', 'update', owner))
    check('other: unknown subcollection denied', not allowed(blocks, 'users/u1/private/secret', 'get', owner))
    check('other: empty path denied', not allowed(blocks, '', 'get', owner))

    # --- the simulator must be able to fail --------------------------------
    mutated = text.replace(
        "      allow read: if request.auth != null && request.auth.uid == userId;\n"
        "      allow write: if false;",
        "      allow read, write: if request.auth != null && request.auth.uid == userId;")
    check('sim: sees a permissive billing rule', mutated != text and
          allowed(parse(mutated), 'users/u1/billing/status', 'update', owner))
    check('sim: sees a public app rule',
          allowed(parse(text.replace("allow read, write: if request.auth != null && request.auth.uid == userId;",
                                     "allow read, write: if true;")),
                  'users/u1/app/state', 'get', None))

    return summary()


def summary():
    total = len(results)
    passed = sum(1 for _, c, _ in results if c)
    print('[rules] %d/%d checks passed' % (passed, total))
    return 0 if passed == total else 2


if __name__ == '__main__':
    sys.exit(main())
