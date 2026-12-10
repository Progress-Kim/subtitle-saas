/* Account · cloud-sync assertions for tests/run_auth.py.
   Every public step is a function on __T; the Python runner calls them in order
   and drains QuickJS microtasks after each one. */

var __R = [];
function ok(name, cond, detail) {
  __R.push({ name: name, pass: !!cond, detail: detail === undefined ? '' : String(detail) });
}
function eq(name, got, want) {
  ok(name, String(got) === String(want), 'got=' + got + ' want=' + want);
}
function S() { return SubAuth.state(); }
function calls(fn) {
  return __fb.calls.filter(function (c) { return c.fn === fn; });
}
function clearCalls() { __fb.calls.length = 0; }
function lastSet() { var l = calls('set'); return l.length ? l[l.length - 1] : null; }
function has(obj, k) { return Object.prototype.hasOwnProperty.call(obj || {}, k); }

var LOCAL_GLOSS = {
  terms: [{ term: 'CueLingo', tr: '큐링고' }, { term: 'cue', tr: '큐' }],
  updatedAt: ''
};
var CLOUD_GLOSS = {
  terms: [{ term: 'cue', tr: '자막 줄' }, { term: 'timestamp', tr: '타임코드' }],
  updatedAt: '2026-12-01T00:00:00.000Z'
};
var LOCAL_SESSION = {
  doc: { format: 'srt', cues: [{ id: 'c1', start: 0, end: 1000, text: 'hello', translations: { ko: '안녕' } }] },
  fileName: 'local.srt', target: 'ko', tone: 'neutral', engine: 'demo',
  updatedAt: '2026-12-05T00:00:00.000Z'
};
var CLOUD_SESSION = {
  doc: {
    format: 'srt',
    cues: [
      { id: 'c9', start: 0, end: 1200, text: 'from the phone', translations: { ko: '폰에서' } },
      { id: 'c10', start: 1300, end: 2400, text: 'second line', translations: { ko: '둘째 줄' } }
    ]
  },
  fileName: 'phone.srt', target: 'ko', tone: 'formal', engine: 'demo',
  updatedAt: '2026-12-06T00:00:00.000Z'
};
var CLOUD_STATE = {
  v: 1,
  glossary: CLOUD_GLOSS,
  session: CLOUD_SESSION,
  ui: { lang: 'ko', theme: 'light', updatedAt: '2026-12-06T00:00:00.000Z' },
  updatedAt: '2026-12-06T00:00:00.000Z'
};

var __T = {
  /* ---------------- 1. no config (guest) ---------------- */
  guestState: function () {
    eq('guest: configured', SubAuth.isConfigured(), false);
    eq('guest: sdk', S().sdk, 'unconfigured');
    eq('guest: status', S().status, 'guest');
    eq('guest: sync', S().sync, 'off');
    eq('guest: no firebase calls', __fb.calls.length, 0);
    eq('guest: no sdk urls', globalThis.__urls.length, 0);
  },

  guestBoot: function () {
    SubAuth.boot();
    eq('guest: boot keeps unconfigured', S().sdk, 'unconfigured');
  },

  guestActions: function () {
    var p1 = SubAuth.signInGoogle();
    var p2 = SubAuth.submitEmail('someone@example.com', 'secret1');
    var p3 = SubAuth.resetPassword('someone@example.com');
    eq('guest: google refused', S().error, 'auth.err.setup');
    eq('guest: queueSync false', SubAuth.queueSync(), false);
    eq('guest: flushSync false', String(SubAuth.planIsPro()), 'false');
    eq('guest: no firebase calls after actions', __fb.calls.length, 0);
    ok('guest: promises returned', !!p1 && !!p2 && !!p3);
  },

  /* ---------------- 2. configured: lazy SDK ---------------- */
  bootSchedules: function () {
    SubAuth.setConfig(SHIPPED);
    SubAuth.boot();
    eq('boot: configured', SubAuth.isConfigured(), true);
    eq('boot: sdk idle', S().sdk, 'idle');
    eq('boot: no sdk yet (first paint free)', globalThis.__urls.length, 0);
    ok('boot: retry timer armed', globalThis.__timerCount() > 0);
  },

  initNow: function () {
    SubAuth.init();
  },

  afterBootTimerFired: function () {
    globalThis.__fireTimers();
  },

  loadOrder: function () {
    eq('sdk: file 1', globalThis.__urls[0], 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js');
    eq('sdk: file 2', globalThis.__urls[1], 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth-compat.js');
    eq('sdk: file 3', globalThis.__urls[2], 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore-compat.js');
    eq('sdk: ready', S().sdk, 'ready');
    eq('sdk: initializeApp once', calls('initializeApp').length, 1);
    eq('sdk: project passed', calls('initializeApp')[0].config.projectId, 'subtitle-saas-a91e8');
    eq('sdk: onAuthStateChanged', calls('onAuthStateChanged').length, 1);
    eq('sdk: getRedirectResult checked', calls('getRedirectResult').length, 1);
    eq('sdk: still guest', S().status, 'guest');
  },

  /* ---------------- 3. offline SDK ---------------- */
  offline: function () {
    eq('offline: sdk failed', S().sdk, 'failed');
    eq('offline: only the first file tried', globalThis.__urls.length, 1);
    eq('offline: stays guest', S().status, 'guest');
    eq('offline: no error shown', S().error, '');
  },

  /* ---------------- 4. Google sign-in ---------------- */
  googleStart: function () {
    clearCalls();
    SubAuth.signInGoogle();
  },

  googleDone: function () {
    eq('google: popup used', calls('signInWithPopup').length, 1);
    eq('google: provider', calls('signInWithPopup')[0].provider, 'google.com');
    eq('google: signed in', S().status, 'signed-in');
    eq('google: user uid', S().user.uid, 'u1');
    eq('google: avatar initial', S().user.initial, '김');
    eq('google: sync done', S().sync, 'synced');
    eq('google: state read', calls('get').some(function (c) { return c.path === 'users/u1/app/state'; }), true);
    eq('google: state write path', lastSet().path, 'users/u1/app/state');
    eq('google: billing read', calls('get').some(function (c) { return c.path === 'users/u1/billing/status'; }), true);
    eq('google: billing never written', calls('set').some(function (c) { return c.path.indexOf('billing') >= 0; }), false);
    ok('google: payload has glossary', has(lastSet().data, 'glossary'));
    ok('google: payload has session', has(lastSet().data, 'session'));
    ok('google: payload has ui', has(lastSet().data, 'ui'));
    ok('google: payload has updatedAt', has(lastSet().data, 'updatedAt'));
    eq('google: payload never carries plan', JSON.stringify(lastSet().data).indexOf('"plan"'), -1);
    eq('google: sign-in hint stored', localStorage.getItem('cuelingo.auth.v1'), '1');
  },

  popupBlockedStart: function () {
    __fb.popupError = { code: 'auth/popup-blocked' };
    clearCalls();
    SubAuth.signInGoogle();
  },

  popupBlockedDone: function () {
    eq('popup blocked: redirect fallback', calls('signInWithRedirect').length, 1);
    eq('popup blocked: still guest', S().status, 'guest');
    eq('popup blocked: no error text', S().error, '');
  },

  popupClosedStart: function () {
    __fb.popupError = { code: 'auth/popup-closed-by-user' };
    clearCalls();
    SubAuth.signInGoogle();
  },

  popupClosedDone: function () {
    eq('popup closed: quiet', S().error, '');
    eq('popup closed: still guest', S().status, 'guest');
    eq('popup closed: retry allowed', S().busy, false);
  },

  popupOtherErrorStart: function () {
    __fb.popupError = { code: 'auth/unauthorized-domain' };
    SubAuth.signInGoogle();
  },

  popupOtherErrorDone: function () {
    eq('popup error mapped', S().error, 'auth.err.domain');
  },

  /* ---------------- 5. email / password ---------------- */
  emailValidation: function () {
    __fb.popupError = null;
    clearCalls();
    SubAuth.submitEmail('not-an-email', 'secret1');
    eq('email: bad address', S().error, 'auth.err.email');
    SubAuth.submitEmail('someone@example.com', '123');
    eq('email: short password', S().error, 'auth.err.password');
    eq('email: no auth call on invalid input', calls('signInWithEmailAndPassword').length, 0);
  },

  emailSignIn: function () {
    clearCalls();
    SubAuth.submitEmail('  someone@example.com ', 'secret1');
  },

  emailSignInDone: function () {
    eq('email: sign-in call', calls('signInWithEmailAndPassword').length, 1);
    eq('email: trimmed address', calls('signInWithEmailAndPassword')[0].email, 'someone@example.com');
    eq('email: signed in', S().status, 'signed-in');
    eq('email: uid', S().user.uid, 'u2');
    eq('email: sync ran', S().sync, 'synced');
  },

  signUp: function () {
    clearCalls();
    SubAuth.setMode('signup');
    eq('signup: mode', S().mode, 'signup');
    SubAuth.submitEmail('new@example.com', 'secret1');
  },

  signUpDone: function () {
    eq('signup: create call', calls('createUserWithEmailAndPassword').length, 1);
    eq('signup: signed in', S().status, 'signed-in');
    eq('signup: uid', S().user.uid, 'u3');
  },

  resetPassword: function () {
    clearCalls();
    SubAuth.resetPassword('someone@example.com');
  },

  resetDone: function () {
    eq('reset: mail sent', calls('sendPasswordResetEmail').length, 1);
    eq('reset: address', calls('sendPasswordResetEmail')[0].email, 'someone@example.com');
    eq('reset: no error', S().error, '');
  },

  resetBad: function () {
    SubAuth.resetPassword('nope');
    eq('reset: validation first', S().error, 'auth.err.email');
  },

  /* ---------------- 6. error-code mapping ---------------- */
  errorMap: function () {
    var map = {
      'auth/user-not-found': 'auth.err.notFound',
      'auth/wrong-password': 'auth.err.wrong',
      'auth/invalid-credential': 'auth.err.wrong',
      'auth/email-already-in-use': 'auth.err.exists',
      'auth/weak-password': 'auth.err.weak',
      'auth/too-many-requests': 'auth.err.tooMany',
      'auth/network-request-failed': 'auth.err.network',
      'auth/operation-not-allowed': 'auth.err.disabled',
      'auth/user-disabled': 'auth.err.disabledUser',
      'auth/invalid-api-key': 'auth.err.setup',
      'auth/unauthorized-domain': 'auth.err.domain',
      'auth/internal-error': 'auth.err.generic'
    };
    Object.keys(map).forEach(function (code) {
      eq('error map ' + code, SubAuth.authErrorKey({ code: code }), map[code]);
    });
  },

  emailErrorStart: function (code) {
    __fb.emailError = { code: code };
    clearCalls();
    SubAuth.setMode('signin');
    SubAuth.submitEmail('someone@example.com', 'secret1');
  },

  emailErrorDone: function (key) {
    eq('email error surfaces ' + key, S().error, key);
    eq('email error clears busy', S().busy, false);
  },

  /* ---------------- 7. merge rules ---------------- */
  mergeFirstSignIn: function () {
    var m = SubAuth.mergeState({ glossary: LOCAL_GLOSS }, { glossary: CLOUD_GLOSS, updatedAt: CLOUD_GLOSS.updatedAt });
    var terms = m.glossary.terms;
    eq('merge: both sides kept', terms.length, 3);
    eq('merge: local term kept', terms[0].term, 'CueLingo');
    var cue = terms.filter(function (t) { return t.term === 'cue'; })[0];
    eq('merge: cloud translation wins on the shared term', cue.tr, '자막 줄');
    ok('merge: list carries a stamp', !!m.glossary.updatedAt);
  },

  mergeNewestWins: function () {
    var localNewer = { terms: [{ term: 'only-local', tr: '로컬' }], updatedAt: '2026-12-09T00:00:00.000Z' };
    var m1 = SubAuth.mergeState({ glossary: localNewer }, { glossary: CLOUD_GLOSS });
    eq('merge: newer local list wins (deletions stick)', m1.glossary.terms.length, 1);
    eq('merge: kept local term', m1.glossary.terms[0].term, 'only-local');

    var cloudNewer = { terms: [{ term: 'only-cloud', tr: '클라우드' }], updatedAt: '2026-12-10T00:00:00.000Z' };
    var m2 = SubAuth.mergeState({ glossary: { terms: [{ term: 'old', tr: '옛' }], updatedAt: '2026-12-09T00:00:00.000Z' } }, { glossary: cloudNewer });
    eq('merge: newer cloud list wins', m2.glossary.terms[0].term, 'only-cloud');
  },

  mergeGlossaryLimits: function () {
    var many = [];
    for (var i = 0; i < 700; i++) many.push({ term: 't' + i, tr: 'x' });
    var m = SubAuth.mergeState({ glossary: { terms: many } }, null);
    eq('merge: glossary capped at 500', m.glossary.terms.length, 500);
    var blank = SubAuth.mergeState({ glossary: { terms: [{ term: '  ', tr: 'x' }, { term: 'ok', tr: 'y' }] } }, null);
    eq('merge: blank terms dropped', blank.glossary.terms.length, 1);
    eq('merge: blank term text kept trimmed', blank.glossary.terms[0].term, 'ok');
  },

  mergeSessionRules: function () {
    var adopt = SubAuth.mergeState({ session: null }, { session: CLOUD_SESSION });
    eq('session: cloud adopted on a fresh device', adopt.session.fileName, 'phone.srt');
    eq('session: cues carried', adopt.session.doc.cues.length, 2);

    var keep = SubAuth.mergeState({ session: LOCAL_SESSION }, { session: null });
    eq('session: local kept when cloud empty', keep.session.fileName, 'local.srt');

    var newer = SubAuth.mergeState({ session: LOCAL_SESSION }, { session: CLOUD_SESSION });
    eq('session: newest (cloud) wins', newer.session.fileName, 'phone.srt');

    var localNewer = JSON.parse(JSON.stringify(LOCAL_SESSION));
    localNewer.updatedAt = '2026-12-08T00:00:00.000Z';
    var older = SubAuth.mergeState({ session: localNewer }, { session: CLOUD_SESSION });
    eq('session: newest (local) wins', older.session.fileName, 'local.srt');

    var broken = SubAuth.mergeState({ session: LOCAL_SESSION }, { session: { doc: { cues: 'nope' } } });
    eq('session: malformed cloud ignored', broken.session.fileName, 'local.srt');
  },

  mergeUiRules: function () {
    var cloudNewer = SubAuth.mergeState(
      { ui: { lang: 'en', theme: 'dark', updatedAt: '2026-12-01T00:00:00.000Z' } },
      { ui: { lang: 'ko', theme: 'light', updatedAt: '2026-12-06T00:00:00.000Z' } });
    eq('ui: newer cloud language', cloudNewer.ui.lang, 'ko');
    eq('ui: newer cloud theme', cloudNewer.ui.theme, 'light');

    var localNewer = SubAuth.mergeState(
      { ui: { lang: 'ja', theme: 'dark', updatedAt: '2026-12-09T00:00:00.000Z' } },
      { ui: { lang: 'ko', theme: 'light', updatedAt: '2026-12-06T00:00:00.000Z' } });
    eq('ui: newer local language', localNewer.ui.lang, 'ja');
    ok('ui: fallback when one side is empty', !!SubAuth.mergeState({}, { ui: { lang: 'ko', updatedAt: 'x' } }).ui);
  },

  payloadShape: function () {
    var p = SubAuth.buildPayload({ glossary: LOCAL_GLOSS, session: LOCAL_SESSION, ui: { lang: 'ko', theme: 'dark', updatedAt: '' } });
    eq('payload: version', p.v, 1);
    eq('payload: glossary terms', p.glossary.terms.length, 2);
    eq('payload: session file', p.session.fileName, 'local.srt');
    eq('payload: ui lang', p.ui.lang, 'ko');
    ok('payload: no plan key', !has(p, 'plan') && JSON.stringify(p).indexOf('demoPro') === -1);
    ok('payload: stamps filled', !!p.glossary.updatedAt && !!p.ui.updatedAt);
  },

  /* ---------------- 8. merge on sign-in + debounce ---------------- */
  mergeOnLogin: function () {
    globalThis.__applied = null;
    globalThis.__meta = null;
    clearCalls();
    __fb.docs['users/u1/app/state'] = __fbCopy(CLOUD_STATE);
    __fb.docs['users/u1/billing/status'] = { plan: 'pro', credits: 420 };
    SubAuth.signInGoogle();
  },

  mergeAfterLogin: function () {
    var m = globalThis.__applied;
    ok('login merge: applied', !!m);
    eq('login merge: terms union', m.glossary.terms.length, 3);
    eq('login merge: cloud session adopted (newer)', m.session.fileName, 'phone.srt');
    eq('login merge: cloud language', m.ui.lang, 'ko');
    eq('login merge: meta marked cloud present', !!globalThis.__meta.cloud, true);
    eq('login merge: write payload equals merge', lastSet().data.session.fileName, 'phone.srt');
    eq('login merge: sync state', S().sync, 'synced');
    eq('billing: plan read', S().billing.plan, 'pro');
    eq('billing: credits read', S().billing.credits, 420);
    eq('billing: planIsPro', SubAuth.planIsPro(), true);
    eq('billing: never written', calls('set').some(function (c) { return c.path.indexOf('billing') >= 0; }), false);
    eq('hint: stored after sign-in', localStorage.getItem('cuelingo.auth.v1'), '1');
  },

  debounceStart: function () {
    clearCalls();
    globalThis.__local = { glossary: LOCAL_GLOSS, session: LOCAL_SESSION, ui: { lang: 'ko', theme: 'dark', updatedAt: '' } };
    eq('sync: queued while signed in', SubAuth.queueSync(), true);
    eq('sync: queued again (same window)', SubAuth.queueSync(), true);
    eq('sync: nothing written yet', calls('set').length, 0);
  },

  debounceFlush: function () { globalThis.__fireTimers(); },

  debounceCheck: function () {
    eq('sync: one write after the debounce', calls('set').length, 1);
    eq('sync: write path', lastSet().path, 'users/u1/app/state');
    eq('sync: state synced', S().sync, 'synced');
    ok('sync: local session written', !!lastSet().data.session);
  },

  manualSync: function () {
    clearCalls();
    SubAuth.syncNow(true);
  },

  manualSyncDone: function () {
    eq('manual: reads cloud first', calls('get')[0].path, 'users/u1/app/state');
    eq('manual: writes back', calls('set').length, 1);
    eq('manual: meta marked', globalThis.__meta.manual, true);
  },

  /* ---------------- 9. sign-out ---------------- */
  signOutNow: function () {
    clearCalls();
    SubAuth.signOut();
  },

  afterSignOut: function () {
    eq('signout: provider called', calls('signOut').length, 1);
    eq('signout: guest', S().status, 'guest');
    eq('signout: sync off', S().sync, 'off');
    eq('signout: billing cleared', S().billing.plan, 'free');
    eq('signout: planIsPro false', SubAuth.planIsPro(), false);
    eq('signout: hint removed', localStorage.getItem('cuelingo.auth.v1'), null);
  },

  afterSignOutDebounce: function () {
    clearCalls();
    eq('signout: queueSync refused', SubAuth.queueSync(), false);
    globalThis.__fireTimers();
    eq('signout: no cloud write', calls('set').length, 0);
  },

  /* ---------------- 10. firestore failure ---------------- */
  writeFails: function () {
    __fb.setError = { code: 'permission-denied' };
    globalThis.__applied = null;
    SubAuth.signInGoogle();
  },

  writeFailsDone: function () {
    eq('failure: sync reported', S().sync, 'error');
    eq('failure: still signed in', S().status, 'signed-in');
    __fb.setError = null;
  },

  result: function () {
    return {
      total: __R.length,
      pass: __R.filter(function (r) { return r.pass; }).length,
      fails: __R.filter(function (r) { return !r.pass; })
    };
  }
};
