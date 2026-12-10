/* CueLingo AI proxy (worker/src/index.js) tests — QuickJS, no network.
 *
 *   python3 tests/run_worker.py
 *
 * Returns a JSON summary; the runner drives the async test promise.
 */
var WT = (async function () {
  var W = globalThis.CueLingoWorker;
  var fails = [];
  var total = 0;

  function ok(name, cond, detail) {
    total++;
    if (!cond) fails.push({ name: name, detail: detail == null ? 'assertion failed' : String(detail).slice(0, 400) });
  }

  function eq(name, got, want, extra) {
    total++;
    var a = JSON.stringify(got);
    var b = JSON.stringify(want);
    if (a !== b) fails.push({ name: name, detail: 'got=' + String(a).slice(0, 200) + ' want=' + String(b).slice(0, 200) + (extra ? ' | ' + extra : '') });
  }

  var NOW = Date.UTC(2026, 11, 10, 5, 0, 0);      /* 2026-12-10T05:00:00Z */
  var PROJECT = 'subtitle-saas-a91e8';
  var SITE = 'https://progress-kim.github.io';

  function nowFn() { return NOW; }

  function jsonRes(status, body) {
    var text = typeof body === 'string' ? body : JSON.stringify(body);
    return {
      ok: status >= 200 && status < 300,
      status: status,
      text: function () { return Promise.resolve(text); },
      json: function () { return Promise.resolve(typeof body === 'string' ? JSON.parse(body) : body); }
    };
  }

  function b64(s) { return W.b64urlEncode(W.utf8Encode(s)); }

  function jwt(header, payload) {
    return b64(JSON.stringify(header)) + '.' + b64(JSON.stringify(payload)) + '.' + b64('signature-bytes');
  }

  function validPayload(overrides) {
    var p = {
      iss: 'https://securetoken.google.com/' + PROJECT,
      aud: PROJECT,
      sub: 'user-123',
      iat: Math.floor(NOW / 1000) - 30,
      exp: Math.floor(NOW / 1000) + 3600,
      auth_time: Math.floor(NOW / 1000) - 30,
      email: 'test@example.com'
    };
    Object.keys(overrides || {}).forEach(function (k) { p[k] = overrides[k]; });
    return p;
  }

  function goodToken(overrides) {
    return jwt({ alg: 'RS256', kid: 'k1', typ: 'JWT' }, validPayload(overrides));
  }

  /* ---------------- fake Web Crypto ---------------- */

  function makeCrypto(opts) {
    opts = opts || {};
    var calls = { importKey: [], verify: [], sign: [] };
    return {
      calls: calls,
      subtle: {
        importKey: function (format, key, alg, ext, usages) {
          calls.importKey.push({ format: format, key: key, alg: alg, ext: ext, usages: usages });
          return Promise.resolve({ imported: format });
        },
        verify: function (alg, key, sig, data) {
          calls.verify.push({ alg: alg, key: key, sig: sig, data: data });
          return Promise.resolve(opts.verifyOk !== false);
        },
        sign: function (alg, key, data) {
          calls.sign.push({ alg: alg, key: key, data: data });
          return Promise.resolve(new Uint8Array([9, 8, 7, 6]).buffer);
        }
      }
    };
  }

  /* ---------------- Firestore stand-in ---------------- */

  function fireValue(v) {
    if (typeof v === 'number') return { integerValue: String(v) };
    if (typeof v === 'boolean') return { booleanValue: v };
    return { stringValue: String(v) };
  }

  function fields(obj) {
    var out = {};
    Object.keys(obj).forEach(function (k) { out[k] = fireValue(obj[k]); });
    return out;
  }

  function plainFields(doc) {
    var out = {};
    if (!doc || !doc.fields) return out;
    Object.keys(doc.fields).forEach(function (k) {
      var f = doc.fields[k];
      if (f.integerValue != null) out[k] = Number(f.integerValue);
      else if (f.booleanValue != null) out[k] = f.booleanValue;
      else out[k] = f.stringValue;
    });
    return out;
  }

  function makeStore(initial) {
    var state = {
      doc: initial ? { name: 'projects/p/databases/(default)/documents/users/user-123/billing/status', fields: fields(initial) } : null,
      updateTime: initial ? 'T0' : '',
      n: 0,
      commits: [],
      conflictsLeft: 0,
      gets: 0
    };
    state.handle = function (url, init) {
      if (url.indexOf(':commit') !== -1) {
        if (state.conflictsLeft > 0) {
          state.conflictsLeft--;
          return jsonRes(409, { error: { status: 'ABORTED', message: 'conflict' } });
        }
        var body = JSON.parse(init.body);
        var w = body.writes[0];
        var pre = w.currentDocument;
        if (pre) {
          if (pre.exists === false && state.doc) return jsonRes(409, { error: { status: 'ALREADY_EXISTS' } });
          if (pre.updateTime && state.doc && pre.updateTime !== state.updateTime) {
            return jsonRes(400, { error: { status: 'FAILED_PRECONDITION', message: 'stale' } });
          }
        }
        if (!state.doc) state.doc = { name: w.update.name, fields: {} };
        var patch = w.update.fields || {};
        Object.keys(patch).forEach(function (k) { state.doc.fields[k] = patch[k]; });
        state.n++;
        state.updateTime = 'T' + state.n;
        state.commits.push({ patch: plainFields({ fields: patch }), precondition: pre || null, mask: (w.updateMask || {}).fieldPaths });
        return jsonRes(200, { writeResults: [{ updateTime: state.updateTime }] });
      }
      state.gets++;
      if (!state.doc) return jsonRes(404, { error: { status: 'NOT_FOUND' } });
      return jsonRes(200, { name: state.doc.name, fields: state.doc.fields, updateTime: state.updateTime });
    };
    state.data = function () { return plainFields(state.doc); };
    return state;
  }

  /* ---------------- environment ---------------- */

  function countPromptLines(text) {
    var lines = String(text || '').split('\n');
    var n = 0;
    for (var i = 0; i < lines.length; i++) if (/^\d+ \| \d\d:\d\d:\d\d,\d\d\d --> /.test(lines[i])) n++;
    return n;
  }

  function geminiBody(n, prefix) {
    var arr = [];
    for (var i = 0; i < n; i++) arr.push({ i: i + 1, t: (prefix || '번역') + ' ' + (i + 1) });
    return { candidates: [{ content: { parts: [{ text: JSON.stringify({ translations: arr }) }] } }] };
  }

  function openaiBody(n) {
    var arr = [];
    for (var i = 0; i < n; i++) arr.push({ i: i + 1, t: '오픈AI ' + (i + 1) });
    return { choices: [{ message: { role: 'assistant', content: JSON.stringify({ translations: arr }) } }] };
  }

  function setup(opts) {
    opts = opts || {};
    W.resetCaches();
    var store = makeStore(opts.billing === undefined ? { plan: 'free', credits: 0, freeUsed: 0, freeMonth: '2026-12' } : opts.billing);
    var calls = { jwks: 0, token: 0, ai: [], firestore: 0 };
    var tokenRequests = [];
    var crypto = opts.crypto || makeCrypto({});

    function route(url, init) {
      if (url.indexOf('securetoken@system.gserviceaccount.com') !== -1) {
        calls.jwks++;
        if (opts.jwks) return opts.jwks(url, init);
        return jsonRes(200, { keys: [{ kid: 'k1', kty: 'RSA', n: 'sXch', e: 'AQAB', alg: 'RS256', use: 'sig' }] });
      }
      if (url.indexOf('oauth2.googleapis.com/token') !== -1) {
        calls.token++;
        tokenRequests.push(init);
        if (opts.token) return opts.token(url, init);
        return jsonRes(200, { access_token: 'ya29.test', expires_in: 3600 });
      }
      if (url.indexOf('firestore.googleapis.com') !== -1) {
        calls.firestore++;
        return store.handle(url, init);
      }
      if (url.indexOf('generativelanguage.googleapis.com') !== -1) {
        calls.ai.push({ provider: 'gemini', url: url, init: init });
        if (opts.gemini) return opts.gemini(url, init);
        var n = countPromptLines(JSON.parse(init.body).contents[0].parts[0].text);
        return jsonRes(200, geminiBody(n));
      }
      if (url.indexOf('api.openai.com') !== -1) {
        calls.ai.push({ provider: 'openai', url: url, init: init });
        if (opts.openai) return opts.openai(url, init);
        var m = countPromptLines(JSON.parse(init.body).messages[1].content);
        return jsonRes(200, openaiBody(m));
      }
      return jsonRes(404, { error: 'no route for ' + url });
    }

    var env = {
      FIREBASE_PROJECT_ID: PROJECT,
      FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({
        type: 'service_account',
        project_id: PROJECT,
        private_key_id: 'sa-kid-1',
        private_key: '-----BEGIN PRIVATE KEY-----\nMIIBVAIBADANBgkqhkiG9w0BAQEFAASCAT4wggE6\n-----END PRIVATE KEY-----\n',
        client_email: 'proxy@' + PROJECT + '.iam.gserviceaccount.com',
        token_uri: 'https://oauth2.googleapis.com/token'
      }),
      GEMINI_API_KEY: 'gemini-secret-key',
      GEMINI_MODEL: 'gemini-2.5-flash'
    };
    Object.keys(opts.env || {}).forEach(function (k) {
      if (opts.env[k] === null) delete env[k]; else env[k] = opts.env[k];
    });

    var deps = {
      fetch: function (url, init) { return Promise.resolve(route(String(url), init || {})); },
      crypto: crypto,
      now: opts.now || nowFn
    };

    function post(body, extra) {
      var e = extra || {};
      return W.handleRequest({
        method: 'POST',
        url: 'https://cuelingo-ai-proxy.example.workers.dev/translate',
        headers: {
          Origin: e.origin === undefined ? SITE : e.origin,
          'Content-Type': 'application/json',
          Authorization: e.token === undefined ? 'Bearer ' + goodToken(e.claims) : e.token
        },
        body: typeof body === 'string' ? body : JSON.stringify(body || { cues: [{ id: 'c1', start: 1000, end: 3000, text: 'Hello' }], targetLang: 'ko', tone: 'neutral' })
      }, env, deps);
    }

    function get(path, extra) {
      var e = extra || {};
      return W.handleRequest({
        method: e.method || 'GET',
        url: 'https://cuelingo-ai-proxy.example.workers.dev' + path,
        headers: { Origin: e.origin === undefined ? SITE : e.origin },
        body: ''
      }, env, deps);
    }

    function body(res) {
      try { return JSON.parse(res.body); } catch (err) { return null; }
    }

    return {
      env: env, deps: deps, store: store, calls: calls, crypto: crypto,
      tokenRequests: tokenRequests, post: post, get: get, parse: body
    };
  }

  /* ================================================================== *
   * 1. encoding helpers
   * ================================================================== */

  eq('b64.bytes-roundtrip', W.bytesToBase64(new Uint8Array([0, 1, 2, 250, 255])), 'AAEC+v8=');
  eq('b64url.no-padding', W.b64urlEncode(new Uint8Array([0, 1, 2, 250, 255])), 'AAEC-v8');
  eq('b64url.decode', Array.from(W.b64urlDecode('AAEC-v8')), [0, 1, 2, 250, 255]);
  eq('utf8.korean-roundtrip', W.utf8Decode(W.utf8Encode('안녕하세요 — 日本語')), '안녕하세요 — 日本語');
  eq('utf8.emoji', W.utf8Decode(W.utf8Encode('a🎬b')), 'a🎬b');
  eq('timecode.ms', W.timecode(3723004), '01:02:03,004');
  eq('timecode.zero', W.timecode(0), '00:00:00,000');
  eq('month.key', W.monthKeyOf(NOW), '2026-12');
  ok('utf8.byte-length', W.utf8Encode('가').length === 3, W.utf8Encode('가').length);

  /* ================================================================== *
   * 2. CORS
   * ================================================================== */

  ok('cors.site', W.isAllowedOrigin(SITE, {}));
  ok('cors.localhost-port', W.isAllowedOrigin('http://localhost:5173', {}));
  ok('cors.localhost-bare', W.isAllowedOrigin('http://localhost', {}));
  ok('cors.loopback-port', W.isAllowedOrigin('http://127.0.0.1:8080', {}));
  ok('cors.reject-evil', !W.isAllowedOrigin('https://evil.example', {}));
  ok('cors.reject-lookalike', !W.isAllowedOrigin('http://localhost.evil.com', {}));
  ok('cors.reject-http-site', !W.isAllowedOrigin('http://progress-kim.github.io', {}));
  ok('cors.extra-from-env', W.isAllowedOrigin('https://staging.example', { ALLOWED_ORIGINS: 'https://staging.example, https://x.example' }));
  eq('cors.header-echo', W.corsHeaders(SITE, {})['Access-Control-Allow-Origin'], SITE);
  ok('cors.header-none-when-bad', W.corsHeaders('https://evil.example', {})['Access-Control-Allow-Origin'] === undefined);
  ok('cors.headers-auth', /Authorization/.test(W.corsHeaders(SITE, {})['Access-Control-Allow-Headers']));
  ok('cors.vary', W.corsHeaders(SITE, {})['Vary'] === 'Origin');
  eq('cors.preflight-not-normalized', W.normalizeRequest({ method: 'options', url: 'https://x/translate', headers: { Origin: SITE } }).method, 'OPTIONS');
  eq('req.path-query', W.normalizeRequest({ method: 'GET', url: 'https://x/health?x=1', headers: {} }).path, '/health');
  eq('req.headers-lowercase', W.normalizeRequest({ method: 'GET', url: 'https://x/health', headers: { AUTHORIZATION: 'Bearer z' } }).headers.authorization, 'Bearer z');

  var s = setup();
  var pre = await s.get('/translate', { method: 'OPTIONS' });
  eq('cors.preflight-status', pre.status, 204);
  eq('cors.preflight-acao', pre.headers['Access-Control-Allow-Origin'], SITE);
  eq('cors.preflight-body', pre.body, '');
  var preBad = await s.get('/translate', { method: 'OPTIONS', origin: 'https://evil.example' });
  eq('cors.preflight-bad', preBad.status, 403);

  /* ================================================================== *
   * 3. health / routing
   * ================================================================== */

  var h = s.parse(await s.get('/health'));
  ok('health.ok', h && h.ok === true, h);
  eq('health.provider', h.provider, 'gemini');
  eq('health.project', h.project, PROJECT);
  eq('health.configured', h.configured, true);
  ok('health.no-secret', JSON.stringify(h).indexOf('gemini-secret-key') === -1, JSON.stringify(h));
  ok('health.no-service-account', JSON.stringify(h).indexOf('private_key') === -1);
  eq('health.limits', h.limits.freeMonthlyCues, 20);

  var sNone = setup({ env: { GEMINI_API_KEY: null, OPENAI_API_KEY: null } });
  var hNone = sNone.parse(await sNone.get('/health'));
  eq('health.none-provider', hNone.provider, 'none');
  eq('health.none-configured', hNone.configured, false);

  eq('route.health-post', (await s.get('/health', { method: 'POST' })).status, 405);
  eq('route.unknown', (await s.get('/v2/translate')).status, 404);
  eq('route.translate-get', (await s.get('/translate')).status, 405);

  /* ================================================================== *
   * 4. Firebase ID token verification
   * ================================================================== */

  W.resetCaches();
  var crypto = makeCrypto({});
  s.deps.crypto = crypto;
  var v = await W.verifyFirebaseIdToken(goodToken(), {}, s.deps);
  ok('token.valid', v.ok === true, v);
  eq('token.uid', v.uid, 'user-123');
  eq('token.email', v.email, 'test@example.com');
  eq('token.verify-import-format', crypto.calls.importKey[0] ? crypto.calls.importKey[0].format : '', 'jwk');
  eq('token.verify-alg', crypto.calls.verify.length ? crypto.calls.verify[0].alg.name : '', 'RSASSA-PKCS1-v1_5');
  eq('token.verify-hash', crypto.calls.verify.length ? crypto.calls.verify[0].alg.hash : '', 'SHA-256');

  var savedCrypto = s.deps.crypto;
  W.resetCaches();
  var good = await W.verifyFirebaseIdToken(goodToken(), {}, s.deps);
  ok('token.signing-input', W.utf8Decode(crypto.calls.verify[0].data) === goodToken().split('.').slice(0, 2).join('.'), 'signing input must be header.payload');

  async function badToken(token, code, label) {
    W.resetCaches();
    var r = await W.verifyFirebaseIdToken(token, {}, s.deps);
    ok('token.' + label + '.rejected', r.ok === false && r.status === 401 && r.code === code, r);
  }
  await badToken('', 'missing_token', 'missing');
  await badToken('a.b', 'malformed_token', 'malformed');
  await badToken(b64('not json') + '.' + b64('{}') + '.x', 'malformed_token', 'undecodable');
  await badToken(jwt({ alg: 'HS256', kid: 'k1' }, validPayload()), 'unsupported_alg', 'alg');
  await badToken(jwt({ alg: 'RS256' }, validPayload()), 'missing_key_id', 'kid');
  await badToken(goodToken({ aud: 'other-app' }), 'bad_audience', 'aud');
  await badToken(goodToken({ iss: 'https://securetoken.google.com/other-app' }), 'bad_issuer', 'iss');
  await badToken(goodToken({ exp: Math.floor(NOW / 1000) - 1 }), 'expired_token', 'expired');
  await badToken(goodToken({ sub: '' }), 'missing_subject', 'sub');
  await badToken(goodToken({ iat: Math.floor(NOW / 1000) + 600 }), 'bad_issued_at', 'iat');

  W.resetCaches();
  var cryptoBad = makeCrypto({ verifyOk: false });
  s.deps.crypto = cryptoBad;
  var badSig = await W.verifyFirebaseIdToken(goodToken(), {}, s.deps);
  eq('token.bad-signature', badSig.code, 'bad_signature');

  /* rotated key: unknown kid refetches once */
  W.resetCaches();
  s.deps.crypto = makeCrypto({});
  var jwksCalls = 0;
  var oldFetch = s.deps.fetch;
  s.deps.fetch = function (url, init) {
    if (String(url).indexOf('securetoken') !== -1) {
      jwksCalls++;
      var kid = jwksCalls === 1 ? 'old-kid' : 'new-kid';
      return Promise.resolve(jsonRes(200, { keys: [{ kid: kid, kty: 'RSA', n: 'abc', e: 'AQAB' }] }));
    }
    return oldFetch(url, init);
  };
  var rotated = jwt({ alg: 'RS256', kid: 'new-kid' }, validPayload());
  var rot = await W.verifyFirebaseIdToken(rotated, {}, s.deps);
  ok('token.rotated-kid', rot.ok === true, rot);
  eq('token.rotated-refetch', jwksCalls, 2);
  var again = await W.verifyFirebaseIdToken(rotated, {}, s.deps);
  ok('token.cache-reused', again.ok === true && jwksCalls === 2, 'jwks=' + jwksCalls);
  s.deps.fetch = oldFetch;
  s.deps.crypto = savedCrypto;

  /* ================================================================== *
   * 5. service account → access token
   * ================================================================== */

  W.resetCaches();
  var s2 = setup();
  var tok = await W.getGoogleAccessToken(s2.env, s2.deps);
  eq('sa.access-token', tok, 'ya29.test');
  ok('sa.token-request-made', s2.tokenRequests.length === 1 && s2.calls.token === 1, s2.calls);
  var form = s2.tokenRequests[0].body;
  ok('sa.jwt-bearer-grant', form.indexOf('grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer') === 0, form.slice(0, 80));
  var assertion = decodeURIComponent(form.split('&assertion=')[1]);
  var parts = assertion.split('.');
  eq('sa.assertion-parts', parts.length, 3);
  var saPayload = JSON.parse(W.utf8Decode(W.b64urlDecode(parts[1])));
  eq('sa.iss', saPayload.iss, 'proxy@' + PROJECT + '.iam.gserviceaccount.com');
  eq('sa.scope', saPayload.scope, 'https://www.googleapis.com/auth/datastore');
  eq('sa.aud', saPayload.aud, 'https://oauth2.googleapis.com/token');
  eq('sa.exp-iat', saPayload.exp - saPayload.iat, 3600);
  var saHeader = JSON.parse(W.utf8Decode(W.b64urlDecode(parts[0])));
  eq('sa.header-kid', saHeader.kid, 'sa-kid-1');
  eq('sa.header-alg', saHeader.alg, 'RS256');
  eq('sa.sign-format', s2.crypto.calls.importKey[0].format, 'pkcs8');
  ok('sa.signature-appended', /^[A-Za-z0-9_-]+$/.test(parts[2]) && parts[2].length > 5, parts[2].length);

  var tok2 = await W.getGoogleAccessToken(s2.env, s2.deps);
  eq('sa.token-cached', s2.calls.token, 1);
  ok('sa.token-value', tok2 === 'ya29.test');

  W.resetCaches();
  var s3 = setup({ env: { FIREBASE_SERVICE_ACCOUNT_JSON: null } });
  var saErr = null;
  try { await W.getGoogleAccessToken(s3.env, s3.deps); } catch (e) { saErr = e; }
  ok('sa.missing-config', saErr && saErr.status === 503 && saErr.code === 'server_misconfigured', saErr && saErr.code);

  /* ================================================================== *
   * 6. quota decisions (pure)
   * ================================================================== */

  var freeFresh = W.decideQuota({ plan: 'free', credits: 0, freeUsed: 0, freeMonth: '' }, 2, {}, NOW);
  eq('quota.free.mode', freeFresh.mode, 'free');
  eq('quota.free.used', freeFresh.patch.freeUsed, 2);
  eq('quota.free.remaining', freeFresh.remaining, 18);
  eq('quota.free.month', freeFresh.patch.freeMonth, '2026-12');

  var freeAtLimit = W.decideQuota({ plan: 'free', credits: 0, freeUsed: 19, freeMonth: '2026-12' }, 2, {}, NOW);
  eq('quota.free.exhausted', freeAtLimit.code, 'free_quota_exhausted');
  eq('quota.free.exhausted-status', freeAtLimit.status, 402);
  eq('quota.free.exhausted-remaining', freeAtLimit.remaining, 1);

  var freeRollover = W.decideQuota({ plan: 'free', credits: 0, freeUsed: 20, freeMonth: '2026-11' }, 2, {}, NOW);
  ok('quota.free.rollover', freeRollover.ok === true && freeRollover.patch.freeUsed === 2, freeRollover);

  var credits = W.decideQuota({ plan: 'free', credits: 5, freeUsed: 20, freeMonth: '2026-12' }, 2, {}, NOW);
  eq('quota.credits.mode', credits.mode, 'credits');
  eq('quota.credits.left', credits.patch.credits, 3);
  eq('quota.credits.remaining', credits.remaining, 3);

  var noCredits = W.decideQuota({ plan: 'free', credits: 1 }, 2, {}, NOW);
  eq('quota.credits.short', noCredits.code, 'insufficient_credits');
  eq('quota.credits.short-status', noCredits.status, 402);

  var pro = W.decideQuota({ plan: 'pro', credits: 0, proUsed: 10, proMonth: '2026-12' }, 3, {}, NOW);
  eq('quota.pro.mode', pro.mode, 'pro');
  eq('quota.pro.used', pro.patch.proUsed, 13);
  eq('quota.pro.remaining', pro.remaining, 4987);
  ok('quota.pro.no-credits-touch', pro.patch.credits === undefined);

  var proExpired = W.decideQuota({ plan: 'pro', proUsed: 10, proMonth: '2026-12', planExpiresAt: '2026-12-01T00:00:00Z' }, 2, {}, NOW);
  eq('quota.pro.expired-mode', proExpired.mode, 'free');

  var proActiveUntil = W.decideQuota({ plan: 'pro', proUsed: 10, proMonth: '2026-12', planExpiresAt: '2027-01-01T00:00:00Z' }, 2, {}, NOW);
  eq('quota.pro.valid-mode', proActiveUntil.mode, 'pro');

  var proCap = W.decideQuota({ plan: 'pro', proUsed: 4999, proMonth: '2026-12' }, 2, {}, NOW);
  eq('quota.pro.cap', proCap.code, 'fair_use_limit');
  eq('quota.pro.cap-status', proCap.status, 429);

  var proRollover = W.decideQuota({ plan: 'pro', proUsed: 5000, proMonth: '2026-10' }, 2, {}, NOW);
  ok('quota.pro.rollover', proRollover.ok === true && proRollover.patch.proUsed === 2, proRollover);

  var envLimit = W.decideQuota({ plan: 'free', credits: 0, freeUsed: 3, freeMonth: '2026-12' }, 2, { FREE_MONTHLY_CUES: '4' }, NOW);
  eq('quota.env-limit', envLimit.code, 'free_quota_exhausted');

  var oneCue = W.decideQuota({ plan: 'free', freeUsed: 0 }, 0, {}, NOW);
  eq('quota.zero-cost-floor', oneCue.cost, 1);

  /* ================================================================== *
   * 7. prompt + AI response parsing
   * ================================================================== */

  var cues = [
    { id: 'c1', start: 1000, end: 4200, text: 'Reykjavík at six is silent.', voice: 'Anna' },
    { id: 'c2', start: 4400, end: 7800, text: 'We drove south.' }
  ];
  var prompt = W.buildPrompt(cues, 'ko', 'formal', [{ term: 'Reykjavík', tr: '레이캬비크' }]);
  ok('prompt.index-timestamps', prompt.user.indexOf('1 | 00:00:01,000 --> 00:00:04,200 | Anna: Reykjavík at six is silent.') !== -1, prompt.user);
  ok('prompt.second-line', prompt.user.indexOf('2 | 00:00:04,400 --> 00:00:07,800 | We drove south.') !== -1);
  ok('prompt.target-lang', prompt.system.indexOf('Korean') !== -1);
  ok('prompt.tone', prompt.system.indexOf('formal') !== -1);
  ok('prompt.glossary', prompt.user.indexOf('Reykjavík → 레이캬비크') !== -1);
  ok('prompt.count', prompt.system.indexOf('exactly 2') !== -1);
  ok('prompt.json-only', prompt.system.indexOf('{"translations"') !== -1);
  ok('prompt.no-html', prompt.user.indexOf('<b>') === -1);

  eq('parse.fenced', W.parseAiTranslations('```json\n{"translations":[{"i":1,"t":"가"}]}\n```', 2), [{ i: 1, t: '가' }]);
  eq('parse.plain-array', W.parseAiTranslations('["하나","둘"]', 2), [{ i: 1, t: '하나' }, { i: 2, t: '둘' }]);
  eq('parse.items-text', W.parseAiTranslations('{"items":[{"index":2,"text":"둘"}]}', 2), [{ i: 2, t: '둘' }]);
  eq('parse.noise-around', W.parseAiTranslations('Here you go: {"translations":[{"i":1,"t":"x"}]} done', 1), [{ i: 1, t: 'x' }]);
  eq('parse.garbage', W.parseAiTranslations('not json', 2), []);
  eq('parse.null', W.parseAiTranslations(null, 2), []);
  eq('parse.capped', W.parseAiTranslations('{"translations":[{"i":1,"t":"a"},{"i":2,"t":"b"},{"i":3,"t":"c"}]}', 2).length, 2);
  eq('parse.text-key', W.parseAiTranslations('{"translations":[{"i":1,"translation":"z"}]}', 1)[0].t, 'z');

  /* ================================================================== *
   * 8. full /translate flow — Gemini + credits
   * ================================================================== */

  var g = setup({ billing: { plan: 'free', credits: 5, freeUsed: 0, freeMonth: '2026-12' } });
  var gBody = {
    cues: [
      { id: 'c1', start: 1000, end: 3000, text: 'Hello' },
      { id: 'c2', start: 3200, end: 5000, text: 'World' }
    ],
    targetLang: 'ko', tone: 'casual', glossary: [{ term: 'Hello', tr: '안녕' }]
  };
  var gRes = await g.post(gBody);
  eq('flow.status', gRes.status, 200);
  var gJson = g.parse(gRes);
  ok('flow.ok', gJson.ok === true, gJson);
  eq('flow.translations-len', gJson.translations.length, 2);
  eq('flow.translation-0', gJson.translations[0].text, '번역 1');
  eq('flow.translation-id', gJson.translations[0].id, 'c1');
  eq('flow.translation-timing', gJson.translations[1].start, 3200);
  eq('flow.billing-credits', gJson.billing.credits, 3);
  eq('flow.billing-plan', gJson.billing.plan, 'free');
  eq('flow.usage-mode', gJson.usage.mode, 'credits');
  eq('flow.usage-provider', gJson.usage.provider, 'gemini');
  eq('flow.usage-cost', gJson.usage.cost, 2);
  eq('flow.remaining', gJson.billing.remaining, 3);
  eq('flow.commit-credits', g.store.data().credits, 3);
  ok('flow.mask', g.store.commits[0].mask.indexOf('credits') !== -1, g.store.commits[0].mask);
  ok('flow.no-secret-in-response', gRes.body.indexOf('gemini-secret-key') === -1 && gRes.body.indexOf('private_key') === -1);
  ok('flow.cors-on-response', gRes.headers['Access-Control-Allow-Origin'] === SITE);
  eq('flow.ai-calls', g.calls.ai.length, 1);
  var gReqBody = JSON.parse(g.calls.ai[0].init.body);
  eq('flow.gemini-mime', gReqBody.generationConfig.responseMimeType, 'application/json');
  ok('flow.gemini-key', g.calls.ai[0].url.indexOf('key=gemini-secret-key') !== -1, g.calls.ai[0].url);
  ok('flow.gemini-system', gReqBody.systemInstruction.parts[0].text.indexOf('Korean') !== -1);
  ok('flow.glossary-sent', gReqBody.contents[0].parts[0].text.indexOf('Hello → 안녕') !== -1);

  /* free tier accounting */
  var f = setup({ billing: { plan: 'free', credits: 0, freeUsed: 18, freeMonth: '2026-12' } });
  var fRes = await f.post(gBody);
  eq('free.status', fRes.status, 200);
  eq('free.used', f.parse(fRes).billing.freeUsed, 20);
  eq('free.remaining', f.parse(fRes).billing.remaining, 0);
  eq('free.store', f.store.data().freeUsed, 20);

  /* ================================================================== *
   * 9. quota blocked — no AI call, 402
   * ================================================================== */

  var blocked = setup({ billing: { plan: 'free', credits: 0, freeUsed: 20, freeMonth: '2026-12' } });
  var bRes = await blocked.post(gBody);
  eq('blocked.status', bRes.status, 402);
  eq('blocked.code', blocked.parse(bRes).error.code, 'free_quota_exhausted');
  eq('blocked.no-ai', blocked.calls.ai.length, 0);
  eq('blocked.no-commit', blocked.store.commits.length, 0);
  ok('blocked.cors', bRes.headers['Access-Control-Allow-Origin'] === SITE);

  var noCred = setup({ billing: { plan: 'free', credits: 1, freeUsed: 0, freeMonth: '' } });
  var ncRes = await noCred.post(gBody);
  eq('nocredit.status', ncRes.status, 402);
  eq('nocredit.code', noCred.parse(ncRes).error.code, 'insufficient_credits');
  eq('nocredit.no-ai', noCred.calls.ai.length, 0);

  var fair = setup({ billing: { plan: 'pro', proUsed: 4999, proMonth: '2026-12' } });
  var fairRes = await fair.post(gBody);
  eq('fair.status', fairRes.status, 429);
  eq('fair.code', fair.parse(fairRes).error.code, 'fair_use_limit');

  /* ================================================================== *
   * 10. auth failures reach no upstream
   * ================================================================== */

  var unauth = setup();
  var uRes = await unauth.post(gBody, { token: '' });
  eq('auth.none-status', uRes.status, 401);
  eq('auth.none-code', unauth.parse(uRes).error.code, 'missing_token');
  eq('auth.none-no-ai', unauth.calls.ai.length, 0);
  eq('auth.none-no-firestore', unauth.calls.firestore, 0);

  var wrongAud = setup();
  var waRes = await wrongAud.post(gBody, { claims: { aud: 'someone-else' } });
  eq('auth.aud-status', waRes.status, 401);
  eq('auth.aud-code', wrongAud.parse(waRes).error.code, 'bad_audience');
  eq('auth.aud-no-ai', wrongAud.calls.ai.length, 0);

  /* ================================================================== *
   * 11. OpenAI provider
   * ================================================================== */

  var o = setup({ env: { GEMINI_API_KEY: null, OPENAI_API_KEY: 'sk-openai-secret', AI_PROVIDER: 'openai' } });
  var oRes = await o.post(gBody);
  eq('openai.status', oRes.status, 200);
  eq('openai.provider', o.parse(oRes).usage.provider, 'openai');
  eq('openai.url', o.calls.ai[0].url, 'https://api.openai.com/v1/chat/completions');
  eq('openai.auth', o.calls.ai[0].init.headers.Authorization, 'Bearer sk-openai-secret');
  var oReq = JSON.parse(o.calls.ai[0].init.body);
  eq('openai.model', oReq.model, 'gpt-4o-mini');
  eq('openai.json-mode', oReq.response_format.type, 'json_object');
  ok('openai.system', oReq.messages[0].content.indexOf('Korean') !== -1);
  ok('openai.no-key-leak', oRes.body.indexOf('sk-openai-secret') === -1);
  eq('openai.health-provider', o.parse(await o.get('/health')).provider, 'openai');

  var autoDetect = setup({ env: { GEMINI_API_KEY: null, OPENAI_API_KEY: 'sk-x' } });
  eq('provider.autodetect-openai', W.resolveProvider(autoDetect.env).name, 'openai');
  eq('provider.prefer-explicit', W.resolveProvider({ AI_PROVIDER: 'gemini', GEMINI_API_KEY: 'a', OPENAI_API_KEY: 'b' }).name, 'gemini');
  eq('provider.none', W.resolveProvider({}).name, 'none');
  eq('provider.missing-key', W.resolveProvider({ AI_PROVIDER: 'openai' }).missingKey, true);

  var none = setup({ env: { GEMINI_API_KEY: null, OPENAI_API_KEY: null } });
  var nRes = await none.post(gBody);
  eq('provider.none-status', nRes.status, 503);
  eq('provider.none-code', none.parse(nRes).error.code, 'ai_not_configured');
  eq('provider.none-refunded', none.store.data().freeUsed, 0);
  eq('provider.none-two-commits', none.store.commits.length, 2);

  /* ================================================================== *
   * 12. upstream failures refund the reservation
   * ================================================================== */

  var up = setup({
    billing: { plan: 'free', credits: 10, freeUsed: 0, freeMonth: '2026-12' },
    gemini: function () { return jsonRes(500, { error: { message: 'model overloaded' } }); }
  });
  var upRes = await up.post(gBody);
  eq('upstream.status', upRes.status, 502);
  eq('upstream.code', up.parse(upRes).error.code, 'ai_upstream');
  ok('upstream.message', up.parse(upRes).error.message.indexOf('model overloaded') !== -1, up.parse(upRes).error.message);
  eq('upstream.refunded', up.store.data().credits, 10);
  eq('upstream.two-commits', up.store.commits.length, 2);

  var blockedAi = setup({ gemini: function () { return jsonRes(200, { promptFeedback: { blockReason: 'SAFETY' } }); } });
  var bAiRes = await blockedAi.post(gBody);
  eq('ai.blocked-status', bAiRes.status, 502);
  eq('ai.blocked-code', blockedAi.parse(bAiRes).error.code, 'ai_blocked');

  var unparsable = setup({ gemini: function () { return jsonRes(200, { candidates: [{ content: { parts: [{ text: 'sorry, I cannot' }] } }] }); } });
  var uP = await unparsable.post(gBody);
  eq('ai.unparsable', unparsable.parse(uP).error.code, 'ai_unparsable');

  /* partial translation → refund only the missing cue */
  var partial = setup({
    billing: { plan: 'free', credits: 10, freeUsed: 0, freeMonth: '2026-12' },
    gemini: function () {
      return jsonRes(200, { candidates: [{ content: { parts: [{ text: JSON.stringify({ translations: [{ i: 1, t: '첫 줄만' }] }) }] } }] });
    }
  });
  var pRes = await partial.post(gBody);
  eq('partial.status', pRes.status, 200);
  eq('partial.translations', partial.parse(pRes).translations.length, 1);
  eq('partial.refunded', partial.store.data().credits, 9);
  eq('partial.billing', partial.parse(pRes).billing.credits, 9);
  eq('partial.cost', partial.parse(pRes).usage.cost, 1);

  /* optimistic lock: conflict then retry */
  var conflict = setup({ billing: { plan: 'free', credits: 5, freeUsed: 0, freeMonth: '2026-12' } });
  conflict.store.conflictsLeft = 1;
  var cRes = await conflict.post(gBody);
  eq('conflict.status', cRes.status, 200);
  eq('conflict.credits', conflict.store.data().credits, 3);
  eq('conflict.gets', conflict.store.gets, 3);   /* read, retry-read, response read */

  var conflictHard = setup({ billing: { plan: 'free', credits: 5, freeUsed: 0, freeMonth: '2026-12' } });
  conflictHard.store.conflictsLeft = 5;
  var chRes = await conflictHard.post(gBody);
  eq('conflict.exhausted', chRes.status, 409);
  eq('conflict.exhausted-code', conflictHard.parse(chRes).error.code, 'billing_conflict');
  eq('conflict.exhausted-no-ai', conflictHard.calls.ai.length, 0);

  /* pro flow */
  var proFlow = setup({ billing: { plan: 'pro', proUsed: 100, proMonth: '2026-12' } });
  var proRes = await proFlow.post(gBody);
  eq('proflow.status', proRes.status, 200);
  eq('proflow.plan', proFlow.parse(proRes).billing.plan, 'pro');
  eq('proflow.used', proFlow.store.data().proUsed, 102);
  eq('proflow.credits-untouched', proFlow.store.data().credits, undefined);

  /* billing doc missing → created as free */
  var fresh = setup({ billing: null });
  var frRes = await fresh.post(gBody);
  eq('fresh.status', frRes.status, 200);
  eq('fresh.created-used', fresh.store.data().freeUsed, 2);
  eq('fresh.created-month', fresh.store.data().freeMonth, '2026-12');
  ok('fresh.precondition', fresh.store.commits[0].precondition.exists === false, JSON.stringify(fresh.store.commits[0].precondition));

  /* ================================================================== *
   * 13. request validation
   * ================================================================== */

  var val = setup();
  eq('val.invalid-json', (await val.post('{oops')).status, 400);
  eq('val.invalid-json-code', val.parse(await val.post('{oops')).error.code, 'invalid_json');
  eq('val.no-cues', (await val.post({ cues: [] })).status, 400);
  eq('val.empty-text', (await val.post({ cues: [{ text: '   ' }] })).status, 400);
  eq('val.not-array', (await val.post({ cues: 'nope' })).status, 400);
  var many = [];
  for (var mi = 0; mi < 201; mi++) many.push({ text: 'line ' + mi });
  var manyRes = await val.post({ cues: many });
  eq('val.too-many', manyRes.status, 400);
  eq('val.too-many-code', val.parse(manyRes).error.code, 'too_many_cues');
  var longText = [];
  for (var li = 0; li < 200; li++) longText.push({ text: 'x'.repeat(200) });
  eq('val.too-much-text', (await val.post({ cues: longText })).status, 413);
  eq('val.no-ai', val.calls.ai.length, 0);
  eq('val.bad-origin', (await val.post({ cues: [{ text: 'hi' }] }, { origin: 'https://evil.example' })).status, 403);

  /* rate limit (per minute, per user) */
  var rl = setup({ env: { RATE_LIMIT_PER_MINUTE: '2' } });
  await rl.post(gBody);
  await rl.post(gBody);
  var rlRes = await rl.post(gBody);
  eq('rate.status', rlRes.status, 429);
  eq('rate.code', rl.parse(rlRes).error.code, 'rate_limited');

  return JSON.stringify({ total: total, pass: total - fails.length, fails: fails });
})();

globalThis.__workerResult = null;
globalThis.__workerDone = false;
WT.then(function (value) {
  globalThis.__workerResult = { ok: true, value: value };
  globalThis.__workerDone = true;
}, function (err) {
  globalThis.__workerResult = { ok: false, error: String((err && err.stack) || err) };
  globalThis.__workerDone = true;
});
