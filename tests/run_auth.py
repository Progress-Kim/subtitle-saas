"""CueLingo accounts & cloud sync tests (QuickJS + Firebase stand-in).

    python3 tests/run_auth.py

What it checks
  · shipped FIREBASE_CONFIG (project subtitle-saas-a91e8) is real, and with no
    config the app is a pure guest: SDK never downloaded, no Firebase call
  · lazy SDK: a first visit downloads nothing; a returning account (sign-in hint)
    loads firebase-app/auth/firestore compat in order, then initializes
  · offline SDK failure keeps guest mode without an error
  · Google popup sign-in, popup-blocked → redirect fallback, quiet cancel,
    error-code → message-key mapping
  · email sign-in / sign-up / password reset, input validation
  · merge rules: glossary union on first sign-in, newest list wins afterwards,
    session newest wins, ui newest wins, malformed data ignored, 500-term cap
  · sign-in merge + write to users/{uid}/app/state, billing read-only,
    local demo Pro never written to the cloud
  · 600 ms debounced writes, manual sync, sign-out stopping cloud writes
  · Firestore write failure reported as sync error without losing the session
"""
import json
import os
import sys

import quickjs

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)

AUTH_JS = open(os.path.join(ROOT, 'src', 'auth.js'), encoding='utf-8').read()
TESTS_JS = open(os.path.join(HERE, 'auth.test.js'), encoding='utf-8').read()
MOCK_JS = open(os.path.join(HERE, 'firebase_mock.js'), encoding='utf-8').read()

STUBS = r'''
var __urls = [];
var __timers = [];
var __timerSeq = 0;
globalThis.__urls = __urls;
globalThis.setTimeout = function (fn, ms) { __timerSeq += 1; __timers.push({ id: __timerSeq, fn: fn, ms: ms }); return __timerSeq; };
globalThis.clearTimeout = function (id) { __timers = __timers.filter(function (t) { return t.id !== id; }); };
globalThis.__fireTimers = function () { var l = __timers; __timers = []; l.forEach(function (t) { try { t.fn(); } catch (e) {} }); };
globalThis.__timerCount = function () { return __timers.length; };
var __ls = {};
globalThis.localStorage = {
  getItem: function (k) { return Object.prototype.hasOwnProperty.call(__ls, k) ? __ls[k] : null; },
  setItem: function (k, v) { __ls[k] = String(v); },
  removeItem: function (k) { delete __ls[k]; },
  clear: function () { __ls = {}; },
  key: function (i) { var ks = Object.keys(__ls); return i < ks.length ? ks[i] : null; },
  get length() { return Object.keys(__ls).length; }
};
'''

SHIPPED = {
    'apiKey': 'AIzaSyCYRid8PbniSwePjdPIxsH2J7UaMFaC2N4',
    'authDomain': 'subtitle-saas-a91e8.firebaseapp.com',
    'projectId': 'subtitle-saas-a91e8',
    'storageBucket': 'subtitle-saas-a91e8.firebasestorage.app',
    'messagingSenderId': '1063627559750',
    'appId': '1:1063627559750:web:afb2da634297ba40b98b47',
    'measurementId': 'G-HX35LKHS00',
}
EMPTY = {'apiKey': '', 'authDomain': '', 'projectId': '', 'storageBucket': '',
         'messagingSenderId': '', 'appId': '', 'measurementId': ''}

# The stand-in SDK becomes available only after the third script "loads" —
# exactly like the real compat bundle, so the lazy-loading order is observable.
LOADER_OK = ("SubAuth.setScriptLoader(function (url) { __urls.push(url); "
             "if (__urls.length === 3) __fbInstall(); "
             "return Promise.resolve(true); });")
LOADER_OFFLINE = ("SubAuth.setScriptLoader(function (url) { __urls.push(url); "
                  "return Promise.reject(new Error('offline')); });")


def drain(ctx):
    while True:
        try:
            if not ctx.execute_pending_job():
                break
        except Exception:
            break


class Case:
    """config: 'shipped' | 'guest' | dict · hint: returning-account hint in
    localStorage · loader: 'ok' | 'offline' | None (never load) · bind: local
    fixture handed to SubAuth · cloud: documents pre-seeded in the stand-in."""

    def __init__(self, config='shipped', hint=False, loader='ok', bind=None, cloud=None, install=True):
        ctx = self.ctx = quickjs.Context()
        ctx.eval(STUBS)
        ctx.eval(MOCK_JS)
        if hint:
            ctx.eval("localStorage.setItem('cuelingo.auth.v1', '1');")
        ctx.eval(AUTH_JS)
        # The SDK-loading cases start without firebase: their loader installs the
        # stand-in after the third script, or fails on the first one.
        if install:
            ctx.eval('__fbInstall();')
        if config == 'guest':
            ctx.eval('SubAuth.setConfig(%s);' % json.dumps(EMPTY))
        elif config == 'shipped':
            ctx.eval('SubAuth.setConfig(%s);' % json.dumps(SHIPPED))
        elif config:
            ctx.eval('SubAuth.setConfig(%s);' % json.dumps(config))
        if loader == 'ok':
            ctx.eval(LOADER_OK)
        elif loader == 'offline':
            ctx.eval(LOADER_OFFLINE)
        if bind:
            ctx.eval('globalThis.__local = %s;' % json.dumps(bind, ensure_ascii=False))
            ctx.eval(
                'SubAuth.bind({'
                '  readLocal: function () { return globalThis.__local; },'
                '  applyMerged: function (m, meta) { globalThis.__applied = m; globalThis.__meta = meta; }'
                '});')
        if cloud:
            for path, data in cloud.items():
                ctx.eval('__fb.docs[%s] = %s;' % (json.dumps(path), json.dumps(data, ensure_ascii=False)))
        ctx.eval('globalThis.SHIPPED = %s;' % json.dumps(SHIPPED))
        ctx.eval(TESTS_JS)
        drain(ctx)

    def step(self, js):
        self.ctx.eval(js)
        drain(self.ctx)

    def ev(self, js):
        return self.ctx.eval(js)

    def result(self):
        return json.loads(self.ev('JSON.stringify(__T.result())'))


def run(name, build, steps):
    try:
        c = build()
    except Exception as exc:
        return ['[%s] LOAD ERROR: %s' % (name, exc)], 0, 0
    try:
        for js in steps:
            c.step(js)
        res = c.result()
    except Exception as exc:
        return ['[%s] STEP ERROR: %s' % (name, exc)], 0, 0
    fails = ['[%s] %s | %s' % (name, f['name'], f['detail']) for f in res['fails']]
    print('  %-34s %3d/%3d' % (name, res['pass'], res['total']))
    return fails, res['total'], res['pass']


LOCAL_SEED = {
    'glossary': {'terms': [{'term': 'CueLingo', 'tr': '큐링고'}, {'term': 'cue', 'tr': '큐'}], 'updatedAt': ''},
    'session': {
        'doc': {'format': 'srt', 'cues': [{'id': 'c1', 'start': 0, 'end': 1000, 'text': 'hello',
                                           'translations': {'ko': '안녕'}}]},
        'fileName': 'local.srt', 'target': 'ko', 'tone': 'neutral', 'engine': 'demo',
        'updatedAt': '2026-12-05T00:00:00.000Z',
    },
    'ui': {'lang': 'en', 'theme': 'dark', 'updatedAt': '2026-12-01T00:00:00.000Z'},
}
CLOUD_SEED = {
    'users/u1/app/state': {
        'v': 1,
        'glossary': {'terms': [{'term': 'cue', 'tr': '자막 줄'}, {'term': 'timestamp', 'tr': '타임코드'}],
                     'updatedAt': '2026-12-01T00:00:00.000Z'},
        'session': {
            'doc': {'format': 'srt', 'cues': [
                {'id': 'c9', 'start': 0, 'end': 1200, 'text': 'from the phone', 'translations': {'ko': '폰에서'}},
                {'id': 'c10', 'start': 1300, 'end': 2400, 'text': 'second line', 'translations': {'ko': '둘째 줄'}}]},
            'fileName': 'phone.srt', 'target': 'ko', 'tone': 'formal', 'engine': 'demo',
            'updatedAt': '2026-12-06T00:00:00.000Z',
        },
        'ui': {'lang': 'ko', 'theme': 'light', 'updatedAt': '2026-12-06T00:00:00.000Z'},
        'updatedAt': '2026-12-06T00:00:00.000Z',
    },
    'users/u1/billing/status': {'plan': 'pro', 'credits': 420},
}


def main():
    total = passed = 0
    fails = []

    print('게스트 모드 (설정을 비웠을 때)')
    f, t, p = run('설정 없음 · SDK 0회 · 계정 안내', lambda: Case(config='guest', loader=None),
                  ['__T.guestState();', '__T.guestBoot();', '__T.guestActions();'])
    fails += f; total += t; passed += p

    print('지연 로딩 (첫 방문은 0회, 재방문 계정만)')
    f, t, p = run('부팅 타이머 → SDK 3종 순서', lambda: Case(hint=True, install=False),
                  ['__T.bootSchedules();', '__T.afterBootTimerFired();', '__T.loadOrder();'])
    fails += f; total += t; passed += p

    print('오프라인 (SDK 실패)')
    f, t, p = run('첫 파일에서 멈춤 · 게스트 유지', lambda: Case(hint=True, loader='offline', install=False),
                  ['__T.bootSchedules();', '__T.afterBootTimerFired();', '__T.offline();'])
    fails += f; total += t; passed += p

    print('Google 로그인 · 팝업 대체 · 오류')
    f, t, p = run('팝업 로그인 → 첫 동기화', lambda: Case(),
                  ['__T.initNow();', '__T.googleStart();', '__T.googleDone();'])
    fails += f; total += t; passed += p
    f, t, p = run('팝업 차단 → redirect · 취소 · 도메인', lambda: Case(),
                  ['__T.initNow();', '__T.popupBlockedStart();', '__T.popupBlockedDone();',
                   '__T.popupClosedStart();', '__T.popupClosedDone();',
                   '__T.popupOtherErrorStart();', '__T.popupOtherErrorDone();'])
    fails += f; total += t; passed += p

    print('이메일 로그인 / 회원가입 / 재설정')
    f, t, p = run('이메일 로그인', lambda: Case(),
                  ['__T.initNow();', '__T.emailValidation();', '__T.emailSignIn();', '__T.emailSignInDone();'])
    fails += f; total += t; passed += p
    f, t, p = run('회원가입', lambda: Case(),
                  ['__T.initNow();', '__T.signUp();', '__T.signUpDone();'])
    fails += f; total += t; passed += p
    f, t, p = run('비밀번호 재설정', lambda: Case(),
                  ['__T.initNow();', '__T.resetPassword();', '__T.resetDone();', '__T.resetBad();'])
    fails += f; total += t; passed += p

    err_steps = ['__T.errorMap();']
    for code, key in [
        ('auth/user-not-found', 'auth.err.notFound'),
        ('auth/wrong-password', 'auth.err.wrong'),
        ('auth/too-many-requests', 'auth.err.tooMany'),
        ('auth/network-request-failed', 'auth.err.network'),
        ('auth/email-already-in-use', 'auth.err.exists'),
        ('auth/weak-password', 'auth.err.weak'),
    ]:
        err_steps.append('__T.emailErrorStart(%s);' % json.dumps(code))
        err_steps.append('__T.emailErrorDone(%s);' % json.dumps(key))
    f, t, p = run('오류 코드 문구 매핑', lambda: Case(), ['__T.initNow();'] + err_steps)
    fails += f; total += t; passed += p

    print('merge 규칙 (순수 함수)')
    f, t, p = run('용어집 · 세션 · UI · 상한', lambda: Case(config='guest', loader=None),
                  ['__T.mergeFirstSignIn();', '__T.mergeNewestWins();', '__T.mergeGlossaryLimits();',
                   '__T.mergeSessionRules();', '__T.mergeUiRules();', '__T.payloadShape();'])
    fails += f; total += t; passed += p

    print('로그인 시 merge → 디바운스 → 수동 동기화 → 로그아웃')
    f, t, p = run('합치기 · 쓰기 · 결제 읽기 · 타이머 · 실패', lambda: Case(bind=LOCAL_SEED, cloud=CLOUD_SEED),
                  ['__T.initNow();', '__T.mergeOnLogin();', '__T.mergeAfterLogin();',
                   '__T.debounceStart();', '__T.debounceFlush();', '__T.debounceCheck();',
                   '__T.manualSync();', '__T.manualSyncDone();',
                   '__T.signOutNow();', '__T.afterSignOut();', '__T.afterSignOutDebounce();',
                   '__T.writeFails();', '__T.writeFailsDone();'])
    fails += f; total += t; passed += p

    print()
    print('TOTAL %d  PASS %d  FAIL %d' % (total, passed, total - passed))
    for x in fails:
        print('  FAIL:', x)
    return 0 if passed == total else 2


if __name__ == '__main__':
    sys.exit(main())
