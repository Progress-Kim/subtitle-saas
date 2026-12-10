/* Firebase compat SDK stand-in for tests/run_auth.py.
   Mirrors the call shapes the app uses (initializeApp / auth / firestore) so the
   sign-in and sync logic can be checked without a browser or a network.

   __fbInstall() attaches it as globalThis.firebase (deliberately not automatic,
   so the lazy-loading order can be asserted first). */

var __fb = {
  docs: {},          /* 'users/u1/app/state' → document data */
  calls: [],         /* { fn, ... } call log */
  user: null,
  authCb: null,
  popupError: null,
  redirectError: null,
  emailError: null,
  createError: null,
  resetError: null
};
globalThis.__fb = __fb;

function __fbCopy(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }

function __fbDocRef(path) {
  return {
    get: function () {
      __fb.calls.push({ fn: 'get', path: path });
      return Promise.resolve({
        exists: function () { return Object.prototype.hasOwnProperty.call(__fb.docs, path); },
        data: function () { return __fbCopy(__fb.docs[path]); }
      });
    },
    set: function (data) {
      __fb.calls.push({ fn: 'set', path: path, data: __fbCopy(data) });
      if (__fb.setError) return Promise.reject(__fb.setError);
      __fb.docs[path] = __fbCopy(data);
      return Promise.resolve();
    }
  };
}

var __firebaseMock = { apps: [] };
__firebaseMock.initializeApp = function (cfg) {
  __fb.calls.push({ fn: 'initializeApp', config: __fbCopy(cfg) });
  __firebaseMock.apps.push({ name: '[DEFAULT]' });
  return { name: '[DEFAULT]' };
};
__firebaseMock.app = function () { return __firebaseMock.apps[0]; };
__firebaseMock.auth = function () { return __fb.auth; };
__firebaseMock.firestore = function () { return __fb.firestore; };
__firebaseMock.auth.GoogleAuthProvider = function () {
  this.providerId = 'google.com';
};

function __fbDefaultUser() {
  return { uid: 'u1', email: 'seungbin@example.com', displayName: '김승빈' };
}

__fb.auth = {
  onAuthStateChanged: function (cb) {
    __fb.calls.push({ fn: 'onAuthStateChanged' });
    __fb.authCb = cb;
    if (__fb.user) cb(__fb.user);
    return function () { __fb.authCb = null; };
  },
  signInWithPopup: function (provider) {
    __fb.calls.push({ fn: 'signInWithPopup', provider: provider && provider.providerId });
    if (__fb.popupError) return Promise.reject(__fb.popupError);
    __fb.user = __fb.nextUser || __fbDefaultUser();
    if (__fb.authCb) __fb.authCb(__fb.user);
    return Promise.resolve({ user: __fb.user });
  },
  signInWithRedirect: function (provider) {
    __fb.calls.push({ fn: 'signInWithRedirect', provider: provider && provider.providerId });
    if (__fb.redirectError) return Promise.reject(__fb.redirectError);
    return Promise.resolve();
  },
  signInWithEmailAndPassword: function (email, pass) {
    __fb.calls.push({ fn: 'signInWithEmailAndPassword', email: email, password: pass });
    if (__fb.emailError) return Promise.reject(__fb.emailError);
    __fb.user = __fb.nextUser || { uid: 'u2', email: email, displayName: '' };
    if (__fb.authCb) __fb.authCb(__fb.user);
    return Promise.resolve({ user: __fb.user });
  },
  createUserWithEmailAndPassword: function (email, pass) {
    __fb.calls.push({ fn: 'createUserWithEmailAndPassword', email: email, password: pass });
    if (__fb.createError) return Promise.reject(__fb.createError);
    __fb.user = __fb.nextUser || { uid: 'u3', email: email, displayName: '' };
    if (__fb.authCb) __fb.authCb(__fb.user);
    return Promise.resolve({ user: __fb.user });
  },
  sendPasswordResetEmail: function (email) {
    __fb.calls.push({ fn: 'sendPasswordResetEmail', email: email });
    if (__fb.resetError) return Promise.reject(__fb.resetError);
    return Promise.resolve();
  },
  signOut: function () {
    __fb.calls.push({ fn: 'signOut' });
    __fb.user = null;
    if (__fb.authCb) __fb.authCb(null);
    return Promise.resolve();
  },
  getRedirectResult: function () {
    __fb.calls.push({ fn: 'getRedirectResult' });
    return Promise.resolve(null);
  }
};

/* The compat SDK exposes the signed-in user as auth.currentUser; the Cloud AI
   path asks it for an ID token. */
Object.defineProperty(__fb.auth, 'currentUser', {
  get: function () {
    if (__fb.user && !__fb.user.getIdToken) {
      __fb.user.getIdToken = function () {
        __fb.calls.push({ fn: 'getIdToken' });
        if (__fb.idTokenError) return Promise.reject(__fb.idTokenError);
        return Promise.resolve(__fb.idToken || 'mock-id-token');
      };
    }
    return __fb.user;
  }
});

__fb.firestore = {
  collection: function (name) {
    return {
      doc: function (id) {
        return {
          collection: function (sub) {
            return {
              doc: function (docId) {
                return __fbDocRef(name + '/' + id + '/' + sub + '/' + docId);
              }
            };
          }
        };
      }
    };
  }
};

globalThis.__fbInstall = function () {
  globalThis.firebase = __firebaseMock;
  return __firebaseMock;
};
globalThis.__firebaseMock = __firebaseMock;
