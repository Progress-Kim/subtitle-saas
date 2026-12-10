/*!
 * CueLingo — optional accounts & cloud sync (guest-first).
 *
 * Firebase Auth (Google + email/password) and one Firestore document per user.
 * The module never touches the DOM except through the default <script> loader,
 * so it can run (and be tested) without a browser.
 *
 *   FIREBASE_CONFIG.apiKey empty  → guest mode: no SDK download, no network,
 *                                   every tool keeps working from localStorage.
 *   configured                   → the compat SDK is fetched lazily (only when
 *                                   the account panel is first needed).
 *
 * Firestore layout (see firestore.rules):
 *   users/{uid}/app/state       read+write by the owner only — workspace state
 *   users/{uid}/billing/status  read by the owner only; writes are server-only,
 *                               so a client can never grant itself Pro or credits.
 */
(function (root) {
  'use strict';

  var VERSION = '1.0.0';

  /* ------------------------------------------------------------------ *
   * Firebase web app config
   * ------------------------------------------------------------------
   * Project: subtitle-saas-a91e8 (Firebase console → project settings → web app).
   * Blanks here mean the app never downloads the SDK and Sign in only explains
   * that cloud sync is not set up; every tool keeps working from localStorage.
   *
   * Firebase console checklist for this project:
   *   Authentication → Google + Email/Password enabled,
   *                    authorized domain progress-kim.github.io
   *   Firestore → database created, firestore.rules published
   * ------------------------------------------------------------------ */
  var FIREBASE_CONFIG = {
    apiKey: 'AIzaSyCYRid8PbniSwePjdPIxsH2J7UaMFaC2N4',
    authDomain: 'subtitle-saas-a91e8.firebaseapp.com',
    projectId: 'subtitle-saas-a91e8',
    storageBucket: 'subtitle-saas-a91e8.firebasestorage.app',
    messagingSenderId: '1063627559750',
    appId: '1:1063627559750:web:afb2da634297ba40b98b47',
    measurementId: 'G-HX35LKHS00'
  };

  /* Firebase compat SDK — fetched one file at a time, only when configured. */
  var SDK_VERSION = '10.14.1';
  var SDK_BASE = 'https://www.gstatic.com/firebasejs/' + SDK_VERSION + '/';
  var SDK_FILES = ['firebase-app-compat.js', 'firebase-auth-compat.js', 'firebase-firestore-compat.js'];

  var CLOUD_COLLECTION = 'users';
  var CLOUD_APP_SUB = 'app';
  var CLOUD_STATE_DOC = 'state';
  var CLOUD_BILLING_SUB = 'billing';
  var CLOUD_BILLING_DOC = 'status';
  var SYNC_DEBOUNCE_MS = 600;
  var GLOSSARY_MAX = 500;
  /* Set once this browser has signed in, so a returning account restores itself
     in the background — a plain visitor never downloads the SDK. */
  var HINT_KEY = 'cuelingo.auth.v1';
  var RETRY_BOOT_MS = 900;

  /* ------------------------------------------------------------------ *
   * State
   * ------------------------------------------------------------------ */

  var A = {
    configured: false,
    sdk: 'unconfigured',   /* unconfigured | loading | ready | failed */
    status: 'guest',       /* guest | signed-in */
    user: null,            /* { uid, email, displayName, initial } */
    sync: 'off',           /* off | syncing | synced | error */
    mode: 'signin',        /* signin | signup */
    error: '',             /* i18n key, translated by the UI */
    busy: false,
    billing: { plan: 'free', credits: 0, loaded: false },
    lastSyncedAt: '',
    app: null,
    auth: null,
    db: null,
    initPromise: null,
    bootTimer: null,
    timer: null,
    listeners: [],
    getLocal: null,
    applyMerged: null,
    override: null
  };

  function nowISO() { return new Date().toISOString(); }
  function msOf(v) {
    if (v == null || v === '') return 0;
    var ms = typeof v === 'number' ? v : Date.parse(String(v));
    return isFinite(ms) ? ms : 0;
  }
  function isArray(v) { return Object.prototype.toString.call(v) === '[object Array]'; }
  function isMap(v) { return !!v && typeof v === 'object' && !isArray(v); }
  function trim(v) { return String(v == null ? '' : v).trim(); }
  function copy(v) { return v == null ? v : JSON.parse(JSON.stringify(v)); }
  function lsGet(k) { try { return root.localStorage ? root.localStorage.getItem(k) : null; } catch (e) { return null; } }
  function lsSet(k, v) { try { if (root.localStorage) root.localStorage.setItem(k, v); } catch (e) {} }
  function lsDel(k) { try { if (root.localStorage) root.localStorage.removeItem(k); } catch (e) {} }

  /* ------------------------------------------------------------------ *
   * Config
   * ------------------------------------------------------------------ */

  /* A host page (or a test harness) may define __CUELINGO_FIREBASE_CONFIG__
   * before this script runs; it only fills keys that are still empty. */
  function hostConfig() {
    try {
      return (root && root.__CUELINGO_FIREBASE_CONFIG__) || null;
    } catch (e) { return null; }
  }

  function cfg() {
    var out = {}, k;
    for (k in FIREBASE_CONFIG) if (FIREBASE_CONFIG.hasOwnProperty(k)) out[k] = String(FIREBASE_CONFIG[k] || '');
    var sources = [hostConfig(), A.override];
    for (var i = 0; i < sources.length; i++) {
      var s = sources[i];
      if (!isMap(s)) continue;
      for (k in s) {
        if (!s.hasOwnProperty(k)) continue;
        if (out[k] !== undefined || k === 'measurementId') out[k] = String(s[k] == null ? '' : s[k]);
      }
    }
    return out;
  }

  function isConfigured() { return !!trim(cfg().apiKey); }

  function setConfig(patch) {
    if (!isMap(patch)) return cfg();
    A.override = A.override || {};
    Object.keys(patch).forEach(function (k) { A.override[k] = String(patch[k] == null ? '' : patch[k]); });
    A.configured = isConfigured();
    A.initPromise = null;
    A.sdk = A.configured ? 'idle' : 'unconfigured';
    emit();
    return cfg();
  }

  /* ------------------------------------------------------------------ *
   * Firebase plumbing (injectable for tests)
   * ------------------------------------------------------------------ */

  function domScriptLoader(url) {
    return new Promise(function (resolve, reject) {
      try {
        if (typeof document === 'undefined' || !document || !document.createElement) {
          reject(new Error('no-dom'));
          return;
        }
        var s = document.createElement('script');
        s.src = url;
        s.async = true;
        s.onload = function () { resolve(true); };
        s.onerror = function () { reject(new Error('load-failed')); };
        var parent = document.head || document.body || document.documentElement;
        if (!parent || !parent.appendChild) { reject(new Error('no-parent')); return; }
        parent.appendChild(s);
      } catch (e) { reject(e); }
    });
  }
  var scriptLoader = domScriptLoader;

  function setScriptLoader(fn) { scriptLoader = typeof fn === 'function' ? fn : domScriptLoader; }

  function firebaseObj() {
    try {
      return (typeof root.firebase !== 'undefined' && root.firebase) ? root.firebase : null;
    } catch (e) { return null; }
  }

  function initApp() {
    var fb = firebaseObj();
    if (!fb || !fb.initializeApp) { A.sdk = 'failed'; return false; }
    try {
      if (!A.app) A.app = (fb.apps && fb.apps.length && fb.app) ? fb.app() : fb.initializeApp(cfg());
      if (!A.auth && fb.auth) A.auth = fb.auth();
      if (!A.db && fb.firestore) A.db = fb.firestore();
    } catch (e) {
      A.sdk = 'failed';
      return false;
    }
    A.sdk = 'ready';
    return !!A.auth;
  }

  function loadSDK() {
    var fb = firebaseObj();
    if (fb && fb.initializeApp) return Promise.resolve(initApp());
    return new Promise(function (resolve) {
      var i = 0;
      function step() {
        if (i >= SDK_FILES.length) { resolve(initApp()); return; }
        var url = SDK_BASE + SDK_FILES[i];
        i += 1;
        var p;
        try { p = scriptLoader(url); } catch (e) { resolve(false); return; }
        Promise.resolve(p).then(step, function () { resolve(false); });
      }
      step();
    });
  }

  function init() {
    if (A.bootTimer) { clearTimeout(A.bootTimer); A.bootTimer = null; }
    A.configured = isConfigured();
    if (!A.configured) {
      A.sdk = 'unconfigured';
      A.initPromise = Promise.resolve(false);
      emit();
      return A.initPromise;
    }
    if (A.initPromise) return A.initPromise;
    A.sdk = 'loading';
    emit();
    A.initPromise = loadSDK().then(function (ok) {
      if (!ok) {
        A.sdk = 'failed';
        emit();
        return false;
      }
      A.sdk = 'ready';
      var a = A.auth;
      if (a && a.onAuthStateChanged) {
        try { a.onAuthStateChanged(function (u) { onUser(u); }); } catch (e) {}
      }
      if (a && a.getRedirectResult) {
        try {
          Promise.resolve(a.getRedirectResult()).then(null, function (err) {
            if (!cancelledByUser(err) && !popupBlocked(err)) setError(authErrorKey(err));
          });
        } catch (e) {}
      }
      emit();
      return true;
    }, function () {
      A.sdk = 'failed';
      emit();
      return false;
    });
    return A.initPromise;
  }

  /* First paint never waits for the SDK. Only a browser that signed in before
   * loads it on its own (slightly delayed); everyone else loads it when they
   * open the account panel, so a guest page makes zero external requests. */
  function boot() {
    A.configured = isConfigured();
    if (!A.configured) {
      A.sdk = 'unconfigured';
      emit();
      return;
    }
    A.sdk = 'idle';
    emit();
    if (lsGet(HINT_KEY)) {
      A.bootTimer = setTimeout(function () {
        A.bootTimer = null;
        init();
      }, RETRY_BOOT_MS);
    }
  }

  /* ------------------------------------------------------------------ *
   * Error codes → i18n keys
   * ------------------------------------------------------------------ */

  var AUTH_POPUP_BLOCKED = ['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment', 'auth/web-storage-unsupported'];
  var AUTH_ERR_KEY = {
    'auth/invalid-email': 'auth.err.email',
    'auth/missing-email': 'auth.err.email',
    'auth/user-not-found': 'auth.err.notFound',
    'auth/wrong-password': 'auth.err.wrong',
    'auth/invalid-credential': 'auth.err.wrong',
    'auth/invalid-login-credentials': 'auth.err.wrong',
    'auth/email-already-in-use': 'auth.err.exists',
    'auth/weak-password': 'auth.err.weak',
    'auth/network-request-failed': 'auth.err.network',
    'auth/too-many-requests': 'auth.err.tooMany',
    'auth/operation-not-allowed': 'auth.err.disabled',
    'auth/admin-restricted-operation': 'auth.err.disabled',
    'auth/configuration-not-found': 'auth.err.disabled',
    'auth/unauthorized-domain': 'auth.err.domain',
    'auth/user-disabled': 'auth.err.disabledUser',
    'auth/invalid-api-key': 'auth.err.setup',
    'auth/api-key-not-valid.-please-pass-a-valid-api-key.': 'auth.err.setup',
    'auth/quota-exceeded': 'auth.err.tooMany',
    'auth/requires-recent-login': 'auth.err.recent'
  };

  function errCode(err) {
    var c = err && (err.code || err.errorCode);
    return trim(c);
  }
  function popupBlocked(err) { return AUTH_POPUP_BLOCKED.indexOf(errCode(err)) >= 0; }
  function cancelledByUser(err) {
    var c = errCode(err);
    return c === 'auth/popup-closed-by-user' || c === 'auth/cancelled-popup-request' || c === 'auth/user-cancelled';
  }
  function authErrorKey(err) { return AUTH_ERR_KEY[errCode(err)] || 'auth.err.generic'; }

  function emailValid(v) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trim(v)); }
  function passwordValid(v) { return String(v == null ? '' : v).length >= 6; }

  /* ------------------------------------------------------------------ *
   * Current user
   * ------------------------------------------------------------------ */

  function isSignedIn() { return !!(A.status === 'signed-in' && A.user && A.user.uid); }

  function userInitial(u) {
    var n = trim(u && (u.displayName || u.name));
    if (n) return n.charAt(0).toUpperCase();
    var e = trim(u && u.email);
    if (e) return e.charAt(0).toUpperCase();
    return '☁';
  }

  function setError(key) {
    A.error = key || '';
    emit();
  }

  function setBusy(b) { A.busy = !!b; emit(); }

  function setMode(mode) {
    A.mode = mode === 'signup' ? 'signup' : 'signin';
    A.error = '';
    emit();
  }

  function setSync(s) {
    A.sync = s;
    if (s === 'synced') A.lastSyncedAt = nowISO();
    emit();
  }

  function onUser(user) {
    var was = isSignedIn();
    var prevUid = A.user ? A.user.uid : '';
    if (user && (user.uid || user.email)) {
      A.user = {
        uid: trim(user.uid),
        email: trim(user.email),
        displayName: trim(user.displayName || user.name),
        initial: userInitial(user)
      };
      A.status = 'signed-in';
      A.error = '';
      lsSet(HINT_KEY, '1');
      emit();
      if (was && prevUid === trim(user.uid)) return Promise.resolve(true);
      return afterSignIn();
    }
    A.user = null;
    A.status = 'guest';
    A.sync = 'off';
    lsDel(HINT_KEY);
    A.billing = { plan: 'free', credits: 0, loaded: false };
    A.busy = false;
    A.error = '';
    if (A.timer) { clearTimeout(A.timer); A.timer = null; }
    emit();
    return Promise.resolve(false);
  }

  function afterSignIn() {
    return readBilling().then(function () {
      return syncNow();
    }, function () {
      return syncNow();
    });
  }

  /* ------------------------------------------------------------------ *
   * Firestore documents
   * ------------------------------------------------------------------ */

  function docRef(sub, doc) {
    if (!A.db || !isSignedIn()) return null;
    try {
      return A.db.collection(CLOUD_COLLECTION).doc(A.user.uid).collection(sub).doc(doc);
    } catch (e) { return null; }
  }
  function stateRef() { return docRef(CLOUD_APP_SUB, CLOUD_STATE_DOC); }
  function billingRef() { return docRef(CLOUD_BILLING_SUB, CLOUD_BILLING_DOC); }

  function readRef(ref) {
    if (!ref) return Promise.resolve(null);
    return new Promise(function (resolve) {
      var p;
      try { p = ref.get(); } catch (e) { resolve(null); return; }
      Promise.resolve(p).then(function (snap) {
        var exists = false, data = null;
        try { exists = !!(snap && (typeof snap.exists === 'function' ? snap.exists() : snap.exists)); } catch (e) { exists = false; }
        try { data = exists && snap && snap.data ? snap.data() : null; } catch (e) { data = null; }
        resolve(isMap(data) ? data : null);
      }, function () { resolve(null); });
    });
  }

  function writeRef(ref, payload) {
    if (!ref) return Promise.resolve(false);
    return new Promise(function (resolve) {
      var p;
      try { p = ref.set(payload); } catch (e) { resolve(false); return; }
      Promise.resolve(p).then(function () { resolve(true); }, function () { resolve(false); });
    });
  }

  /* Billing is read-only for the client; a failure just leaves the plan at free.
     `setBilling` lets the Cloud AI proxy response refresh the badge without a
     second Firestore read — the values still come from the server. */
  function billingFrom(data, loaded) {
    var b = isMap(data) ? data : null;
    var plan = b && b.plan === 'pro' ? 'pro' : 'free';
    var expires = b ? msOf(b.planExpiresAt) : 0;
    if (plan === 'pro' && expires && expires <= Date.now()) plan = 'free';
    return {
      plan: plan,
      credits: b ? Math.max(0, Number(b.credits) || 0) : 0,
      freeUsed: b ? Math.max(0, Number(b.freeUsed) || 0) : 0,
      freeMonth: trim(b && b.freeMonth),
      freeLimit: b ? Math.max(0, Number(b.freeLimit) || 0) : 0,
      proUsed: b ? Math.max(0, Number(b.proUsed) || 0) : 0,
      proMonth: trim(b && b.proMonth),
      proLimit: b ? Math.max(0, Number(b.proLimit) || 0) : 0,
      remaining: b && b.remaining != null ? Math.max(0, Number(b.remaining) || 0) : null,
      planExpiresAt: trim(b && b.planExpiresAt),
      loaded: loaded !== false
    };
  }

  function readBilling() {
    if (!isSignedIn()) {
      A.billing = { plan: 'free', credits: 0, loaded: false };
      emit();
      return Promise.resolve(A.billing);
    }
    return readRef(billingRef()).then(function (data) {
      A.billing = billingFrom(data, true);
      emit();
      return A.billing;
    });
  }

  function setBilling(patch) {
    if (!isMap(patch)) return copy(A.billing);
    A.billing = billingFrom(patch, true);
    emit();
    return copy(A.billing);
  }

  /* Firebase ID token for the Cloud AI proxy. Empty string when unavailable. */
  function getIdToken(forceRefresh) {
    var a = A.auth;
    var u = a && a.currentUser;
    if (!u || !u.getIdToken) return Promise.resolve('');
    return new Promise(function (resolve) {
      var p;
      try { p = u.getIdToken(!!forceRefresh); } catch (e) { resolve(''); return; }
      Promise.resolve(p).then(function (t) {
        resolve(typeof t === 'string' ? t : trim(t && t.idToken));
      }, function () { resolve(''); });
    });
  }

  /* ------------------------------------------------------------------ *
   * Merge rules (pure — exercised by tests/auth.test.js)
   * ------------------------------------------------------------------ */

  function normalizeGlossary(g) {
    var list = [];
    if (isArray(g)) list = g;
    else if (isMap(g) && isArray(g.terms)) list = g.terms;
    var out = [], seen = {};
    list.forEach(function (it) {
      if (!isMap(it)) return;
      var term = trim(it.term);
      if (!term) return;
      var key = term.toLowerCase();
      if (seen[key]) return;
      seen[key] = 1;
      out.push({ term: term, tr: trim(it.tr) });
    });
    return out;
  }

  function glossaryStamp(g) {
    if (!isMap(g) || isArray(g)) return 0;
    return msOf(g.updatedAt);
  }

  function unionTerms(local, cloud) {
    var out = [], at = {};
    local.forEach(function (it) {
      var key = it.term.toLowerCase();
      at[key] = out.length;
      out.push({ term: it.term, tr: it.tr });
    });
    cloud.forEach(function (it) {
      var key = it.term.toLowerCase();
      if (at[key] === undefined) {
        at[key] = out.length;
        out.push({ term: it.term, tr: it.tr });
      } else if (it.tr) {
        out[at[key]] = { term: it.term, tr: it.tr };   /* same term: cloud translation wins */
      }
    });
    return out;
  }

  function mergeGlossary(localG, cloudG) {
    var l = normalizeGlossary(localG);
    var c = normalizeGlossary(cloudG);
    var ls = glossaryStamp(localG);
    var cs = glossaryStamp(cloudG);
    var terms;
    if (!c.length) terms = l;
    else if (!l.length) terms = c;
    else if (!ls || !cs) terms = unionTerms(l, c);     /* first sign-in: keep both sides */
    else terms = cs > ls ? c : l;                      /* newest list wins, so deletions stick */
    return { terms: terms.slice(0, GLOSSARY_MAX), updatedAt: nowISO() };
  }

  function normalizeSession(s) {
    if (!isMap(s) || !isMap(s.doc) || !isArray(s.doc.cues)) return null;
    return {
      doc: copy(s.doc),
      fileName: trim(s.fileName),
      target: trim(s.target),
      tone: trim(s.tone) || 'neutral',
      engine: s.engine === 'api' ? 'api' : (s.engine === 'proxy' ? 'proxy' : 'demo'),
      updatedAt: trim(s.updatedAt)
    };
  }

  function mergeSession(localS, cloudS) {
    var l = normalizeSession(localS);
    var c = normalizeSession(cloudS);
    if (!l) return c;
    if (!c) return l;
    return msOf(c.updatedAt) > msOf(l.updatedAt) ? c : l;
  }

  function normalizeUi(u) {
    if (!isMap(u)) return null;
    var out = { updatedAt: trim(u.updatedAt) };
    if (trim(u.lang)) out.lang = trim(u.lang);
    if (trim(u.theme)) out.theme = trim(u.theme);
    if (!out.lang && !out.theme) return null;
    return out;
  }

  function mergeUi(localU, cloudU) {
    var l = normalizeUi(localU);
    var c = normalizeUi(cloudU);
    if (!l) return c;
    if (!c) return l;
    if (msOf(c.updatedAt) > msOf(l.updatedAt)) {
      return { lang: c.lang || l.lang, theme: c.theme || l.theme, updatedAt: c.updatedAt };
    }
    return { lang: l.lang || c.lang, theme: l.theme || c.theme, updatedAt: l.updatedAt };
  }

  function mergeState(local, cloud) {
    var L = isMap(local) ? local : {};
    var C = isMap(cloud) ? cloud : {};
    return {
      v: 1,
      glossary: mergeGlossary(L.glossary, C.glossary),
      session: mergeSession(L.session, C.session),
      ui: mergeUi(L.ui, C.ui),
      updatedAt: nowISO()
    };
  }

  /* What actually goes to Firestore (never the local demo Pro flag). */
  function buildPayload(state) {
    var S = isMap(state) ? state : {};
    var g = mergeGlossary(S.glossary, null);
    var s = normalizeSession(S.session);
    var u = normalizeUi(S.ui);
    return {
      v: 1,
      glossary: { terms: g.terms, updatedAt: isMap(S.glossary) ? trim(S.glossary.updatedAt) || nowISO() : nowISO() },
      session: s || null,
      ui: u ? { lang: u.lang || '', theme: u.theme || '', updatedAt: u.updatedAt || nowISO() } : null,
      updatedAt: nowISO()
    };
  }

  /* ------------------------------------------------------------------ *
   * Sync
   * ------------------------------------------------------------------ */

  function syncNow(manual) {
    if (!isSignedIn() || !A.db) return Promise.resolve(false);
    setSync('syncing');
    return readRef(stateRef()).then(function (cloud) {
      var local = A.getLocal ? A.getLocal() : null;
      var merged = mergeState(local, cloud);
      try {
        if (A.applyMerged) A.applyMerged(merged, { cloud: cloud, fresh: !cloud, manual: !!manual });
      } catch (e) { /* the UI failing must not stop the write */ }
      return writeRef(stateRef(), merged).then(function (ok) {
        setSync(ok ? 'synced' : 'error');
        return ok;
      });
    }, function () {
      setSync('error');
      return false;
    });
  }

  function flushSync() {
    if (A.timer) { clearTimeout(A.timer); A.timer = null; }
    if (!isSignedIn() || !A.db) return Promise.resolve(false);
    setSync('syncing');
    var local = A.getLocal ? A.getLocal() : null;
    return writeRef(stateRef(), buildPayload(local)).then(function (ok) {
      setSync(ok ? 'synced' : 'error');
      return ok;
    });
  }

  /* Every local change while signed in is coalesced into one write. */
  function queueSync() {
    if (!isSignedIn() || !A.db) return false;
    if (A.timer) clearTimeout(A.timer);
    A.timer = setTimeout(function () {
      A.timer = null;
      flushSync();
    }, SYNC_DEBOUNCE_MS);
    return true;
  }

  /* ------------------------------------------------------------------ *
   * Sign in / sign up / sign out
   * ------------------------------------------------------------------ */

  function provider() {
    var fb = firebaseObj();
    if (!fb || !fb.auth || !fb.auth.GoogleAuthProvider) return null;
    try { return new fb.auth.GoogleAuthProvider(); } catch (e) { return null; }
  }

  function signInGoogle() {
    if (!isConfigured()) { setError('auth.err.setup'); return Promise.resolve(false); }
    var a = A.auth;
    var prov = provider();
    if (!a || !a.signInWithPopup || !prov) {
      setError('auth.err.unavailable');
      return Promise.resolve(false);
    }
    A.error = '';
    setBusy(true);
    return new Promise(function (resolve) {
      var p;
      try { p = a.signInWithPopup(prov); }
      catch (e) { setBusy(false); setError(authErrorKey(e)); resolve(false); return; }
      Promise.resolve(p).then(function () {
        setBusy(false);
        resolve(true);
      }, function (err) {
        setBusy(false);
        if (popupBlocked(err) && a.signInWithRedirect) {
          /* Popup blocked → same-window redirect; the callback returns to us. */
          try { a.signInWithRedirect(prov); resolve(true); return; } catch (e2) {}
        }
        if (cancelledByUser(err)) { setError(''); resolve(false); return; }
        setError(authErrorKey(err));
        resolve(false);
      });
    });
  }

  function submitEmail(email, password, mode) {
    if (!isConfigured()) { setError('auth.err.setup'); return Promise.resolve(false); }
    var addr = trim(email);
    var m = mode === 'signup' || (!mode && A.mode === 'signup') ? 'signup' : 'signin';
    if (!emailValid(addr)) { setError('auth.err.email'); return Promise.resolve(false); }
    if (!passwordValid(password)) { setError('auth.err.password'); return Promise.resolve(false); }
    var a = A.auth;
    if (!a) { setError('auth.err.unavailable'); return Promise.resolve(false); }
    var p = null;
    A.error = '';
    setBusy(true);
    try {
      if (m === 'signup' && a.createUserWithEmailAndPassword) p = a.createUserWithEmailAndPassword(addr, password);
      else if (m === 'signin' && a.signInWithEmailAndPassword) p = a.signInWithEmailAndPassword(addr, password);
    } catch (e) {
      setBusy(false);
      setError(authErrorKey(e));
      return Promise.resolve(false);
    }
    if (!p) {
      setBusy(false);
      setError('auth.err.unavailable');
      return Promise.resolve(false);
    }
    return Promise.resolve(p).then(function () {
      setBusy(false);
      return true;
    }, function (err) {
      setBusy(false);
      setError(authErrorKey(err));
      return false;
    });
  }

  function resetPassword(email) {
    if (!isConfigured()) { setError('auth.err.setup'); return Promise.resolve(false); }
    var addr = trim(email);
    if (!emailValid(addr)) { setError('auth.err.email'); return Promise.resolve(false); }
    var a = A.auth;
    if (!a || !a.sendPasswordResetEmail) { setError('auth.err.unavailable'); return Promise.resolve(false); }
    A.error = '';
    setBusy(true);
    return new Promise(function (resolve) {
      var p;
      try { p = a.sendPasswordResetEmail(addr); }
      catch (e) { setBusy(false); setError(authErrorKey(e)); resolve(false); return; }
      Promise.resolve(p).then(function () { setBusy(false); resolve(true); }, function (err) {
        setBusy(false);
        setError(authErrorKey(err));
        resolve(false);
      });
    });
  }

  function signOut() {
    var a = A.auth;
    if (a && a.signOut) {
      return new Promise(function (resolve) {
        var p;
        try { p = a.signOut(); }
        catch (e) { onUser(null); resolve(true); return; }
        Promise.resolve(p).then(function () { onUser(null); resolve(true); }, function () { onUser(null); resolve(false); });
      });
    }
    return onUser(null);
  }

  /* ------------------------------------------------------------------ *
   * UI bridge
   * ------------------------------------------------------------------ */

  function bind(opts) {
    var o = opts || {};
    if (typeof o.readLocal === 'function') A.getLocal = o.readLocal;
    if (typeof o.applyMerged === 'function') A.applyMerged = o.applyMerged;
  }

  function onChange(cb) {
    if (typeof cb !== 'function') return function () {};
    A.listeners.push(cb);
    return function () {
      A.listeners = A.listeners.filter(function (f) { return f !== cb; });
    };
  }

  function emit() {
    var snap = state();
    A.listeners.slice().forEach(function (cb) {
      try { cb(snap); } catch (e) {}
    });
  }

  function state() {
    return {
      version: VERSION,
      configured: isConfigured(),
      sdk: A.sdk,
      status: A.status,
      user: A.user ? copy(A.user) : null,
      sync: A.sync,
      mode: A.mode,
      error: A.error,
      busy: A.busy,
      billing: copy(A.billing),
      lastSyncedAt: A.lastSyncedAt,
      ready: isConfigured() && A.sdk === 'ready'
    };
  }

  function billing() { return copy(A.billing); }
  function planIsPro() { return isSignedIn() && A.billing.loaded && A.billing.plan === 'pro'; }

  root.SubAuth = {
    VERSION: VERSION,
    FIREBASE_CONFIG: FIREBASE_CONFIG,
    SDK_BASE: SDK_BASE,
    SDK_FILES: SDK_FILES,
    STATE_PATH: CLOUD_COLLECTION + '/{uid}/' + CLOUD_APP_SUB + '/' + CLOUD_STATE_DOC,
    BILLING_PATH: CLOUD_COLLECTION + '/{uid}/' + CLOUD_BILLING_SUB + '/' + CLOUD_BILLING_DOC,
    config: cfg,
    setConfig: setConfig,
    isConfigured: isConfigured,
    setScriptLoader: setScriptLoader,
    boot: boot,
    init: init,
    state: state,
    billing: billing,
    planIsPro: planIsPro,
    isSignedIn: isSignedIn,
    setMode: setMode,
    setError: setError,
    signInGoogle: signInGoogle,
    submitEmail: submitEmail,
    resetPassword: resetPassword,
    signOut: signOut,
    syncNow: syncNow,
    queueSync: queueSync,
    flushSync: flushSync,
    readBilling: readBilling,
    setBilling: setBilling,
    getIdToken: getIdToken,
    bind: bind,
    onChange: onChange,
    mergeState: mergeState,
    mergeGlossary: mergeGlossary,
    mergeSession: mergeSession,
    mergeUi: mergeUi,
    buildPayload: buildPayload,
    emailValid: emailValid,
    passwordValid: passwordValid,
    authErrorKey: authErrorKey
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
