"""The Firebase stand-in used by the browser tests and the screenshot run.

Both scripts answer requests for https://www.gstatic.com/firebasejs/... with this
body, so the real account code runs unchanged against a fake SDK/Firestore.
"""
import os

HERE = os.path.dirname(os.path.abspath(__file__))
MOCK_JS = open(os.path.join(HERE, 'firebase_mock.js'), encoding='utf-8').read()

# The guard makes the three "SDK files" idempotent: each one re-declares var __fb.
SDK_BODY = ('(function () {\n'
            '  if (globalThis.__fbReady) return;\n'
            '  globalThis.__fbReady = 1;\n'
            + MOCK_JS +
            '\n})();\n__fbInstall();\n')

CLOUD_DOC = {
    'v': 1,
    'glossary': {'terms': [{'term': 'cue', 'tr': '자막 줄'}], 'updatedAt': '2026-12-06T00:00:00.000Z'},
    'session': {
        'doc': {'format': 'srt', 'cues': [
            {'id': 'p1', 'start': 0, 'end': 1200, 'text': 'from the phone', 'translations': {'ko': '폰에서'}},
            {'id': 'p2', 'start': 1300, 'end': 2500, 'text': 'second line', 'translations': {'ko': '둘째 줄'}},
        ]},
        'fileName': 'phone.srt', 'target': 'ko', 'tone': 'neutral', 'engine': 'demo',
        'updatedAt': '2026-12-09T00:00:00.000Z',
    },
    'ui': {'lang': 'en', 'theme': 'dark', 'updatedAt': '2026-12-09T00:00:00.000Z'},
    'updatedAt': '2026-12-09T00:00:00.000Z',
}

BILLING_DOC = {'plan': 'pro', 'credits': 1200}

SEED_JS = ("([doc, billing]) => {"
           "  __fb.docs['users/u1/app/state'] = doc;"
           "  __fb.docs['users/u1/billing/status'] = billing;"
           "}")
