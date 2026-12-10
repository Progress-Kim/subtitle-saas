/*!
 * CueLingo — AI translation proxy (Cloudflare Worker, zero dependencies).
 *
 *   POST /translate   Firebase ID token → quota check → Gemini / OpenAI → JSON
 *   GET  /health      { ok, provider, project } — never a secret
 *   OPTIONS *         CORS preflight for the GitHub Pages site and localhost
 *
 * Everything uses Web Crypto (crypto.subtle) and fetch, so this file runs
 * unchanged in the Cloudflare Dashboard "Quick Edit" editor and with Wrangler.
 *
 * Secrets (Dashboard → Worker → Settings → Variables and Secrets, or
 * `wrangler secret put <NAME>`):
 *   FIREBASE_SERVICE_ACCOUNT_JSON   Firebase service-account key (JSON, one line)
 *   GEMINI_API_KEY                  Google AI Studio key          ┐ set one or
 *   OPENAI_API_KEY                  OpenAI key                    ┘ both
 * Plain variables:
 *   FIREBASE_PROJECT_ID   default subtitle-saas-a91e8
 *   AI_PROVIDER           "gemini" | "openai" (optional; auto-detected)
 *   GEMINI_MODEL          default gemini-2.5-flash
 *   OPENAI_MODEL          default gpt-4o-mini
 *   FREE_MONTHLY_CUES     default 20
 *   PRO_MONTHLY_CUES      default 5000
 *   RATE_LIMIT_PER_MINUTE default 30
 *   ALLOWED_ORIGINS       extra origins, comma separated (optional)
 *
 * The tests (tests/worker.test.js via tests/run_worker.py) load this file in
 * QuickJS and call handleRequest() with stand-in crypto / fetch, so the module
 * exports the pieces it exercises at the bottom of the file.
 */

var PROJECT_ID = 'subtitle-saas-a91e8';
var FIREBASE_JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
var GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
var FIRESTORE_BASE = 'https://firestore.googleapis.com/v1';
var GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models/';
var OPENAI_URL = 'https://api.openai.com/v1/chat/completions';

var DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
var DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';
var FREE_MONTHLY_CUES = 20;
var PRO_MONTHLY_CUES = 5000;
var RATE_LIMIT_PER_MINUTE = 30;

var MAX_CUES_PER_REQUEST = 200;
var MAX_CHARS_PER_REQUEST = 24000;
var MAX_BODY_BYTES = 512 * 1024;

var JWK_CACHE_MS = 60 * 60 * 1000;
var ACCESS_TOKEN_CACHE_MS = 50 * 60 * 1000;

var SITE_ORIGIN = 'https://progress-kim.github.io';

var LANG_NAMES = {
  ko: 'Korean', en: 'English', ja: 'Japanese', zh: 'Simplified Chinese', 'zh-Hant': 'Traditional Chinese',
  es: 'Spanish', fr: 'French', de: 'German', pt: 'Brazilian Portuguese', it: 'Italian', ru: 'Russian',
  ar: 'Arabic', hi: 'Hindi', vi: 'Vietnamese', th: 'Thai', id: 'Indonesian', tr: 'Turkish'
};

/* ------------------------------------------------------------------ *
 * Small helpers (no TextEncoder / atob: this file also runs in QuickJS)
 * ------------------------------------------------------------------ */

var B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
var B64_LOOKUP = null;

function b64Lookup() {
  if (B64_LOOKUP) return B64_LOOKUP;
  B64_LOOKUP = {};
  for (var i = 0; i < B64_ALPHABET.length; i++) B64_LOOKUP[B64_ALPHABET.charAt(i)] = i;
  return B64_LOOKUP;
}

function bytesToBase64(bytes) {
  var out = '';
  var n = bytes.length;
  for (var i = 0; i < n; i += 3) {
    var b0 = bytes[i];
    var b1 = i + 1 < n ? bytes[i + 1] : 0;
    var b2 = i + 2 < n ? bytes[i + 2] : 0;
    out += B64_ALPHABET.charAt(b0 >> 2);
    out += B64_ALPHABET.charAt(((b0 & 3) << 4) | (b1 >> 4));
    out += i + 1 < n ? B64_ALPHABET.charAt(((b1 & 15) << 2) | (b2 >> 6)) : '=';
    out += i + 2 < n ? B64_ALPHABET.charAt(b2 & 63) : '=';
  }
  return out;
}

function base64ToBytes(str) {
  var s = String(str == null ? '' : str).replace(/[\r\n\t ]/g, '');
  var lookup = b64Lookup();
  var out = [];
  var buffer = 0;
  var bits = 0;
  for (var i = 0; i < s.length; i++) {
    var ch = s.charAt(i);
    if (ch === '=') break;
    var v = lookup[ch];
    if (v === undefined) continue;
    buffer = (buffer << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buffer >> bits) & 0xFF);
    }
  }
  return new Uint8Array(out);
}

function b64urlEncode(bytes) {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlDecode(str) {
  return base64ToBytes(String(str == null ? '' : str).replace(/-/g, '+').replace(/_/g, '/'));
}

function utf8Encode(str) {
  var s = String(str == null ? '' : str);
  var out = [];
  for (var i = 0; i < s.length; i++) {
    var c = s.charCodeAt(i);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) { out.push(0xC0 | (c >> 6), 0x80 | (c & 63)); }
    else if (c >= 0xD800 && c < 0xDC00 && i + 1 < s.length) {
      var c2 = s.charCodeAt(++i);
      var cp = 0x10000 + ((c - 0xD800) << 10) + (c2 - 0xDC00);
      out.push(0xF0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
    } else if (c >= 0xD800 && c < 0xE000) {
      out.push(0xEF, 0xBF, 0xBD); /* lone surrogate → replacement char */
    } else {
      out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
  }
  return new Uint8Array(out);
}

function utf8Decode(bytes) {
  var out = '';
  var i = 0;
  var n = bytes.length;
  while (i < n) {
    var b = bytes[i++];
    if (b < 0x80) out += String.fromCharCode(b);
    else if (b < 0xE0) {
      var b1 = bytes[i++] & 63;
      out += String.fromCharCode(((b & 31) << 6) | b1);
    } else if (b < 0xF0) {
      var b2 = bytes[i++] & 63;
      var b3 = bytes[i++] & 63;
      out += String.fromCharCode(((b & 15) << 12) | (b2 << 6) | b3);
    } else {
      var b4 = bytes[i++] & 63;
      var b5 = bytes[i++] & 63;
      var b6 = bytes[i++] & 63;
      var cp = ((b & 7) << 18) | (b4 << 12) | (b5 << 6) | b6;
      cp -= 0x10000;
      out += String.fromCharCode(0xD800 + (cp >> 10), 0xDC00 + (cp & 1023));
    }
  }
  return out;
}

function b64urlJson(part) {
  try {
    return JSON.parse(utf8Decode(b64urlDecode(part)));
  } catch (e) {
    return null;
  }
}

function jsonB64Url(obj) {
  return b64urlEncode(utf8Encode(JSON.stringify(obj)));
}

function pad2(n) { return n < 10 ? '0' + n : String(n); }

function intVar(env, name, fallback) {
  var v = env && env[name];
  var n = parseInt(v, 10);
  return isFinite(n) && n > 0 ? n : fallback;
}

function nowMs(deps) {
  if (deps && typeof deps.now === 'function') return deps.now();
  return Date.now();
}

function nowSec(deps) { return Math.floor(nowMs(deps) / 1000); }

function monthKeyOf(ms) {
  var d = new Date(ms);
  return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1);
}

function timecode(ms) {
  var t = Math.max(0, Math.floor(ms || 0));
  var h = Math.floor(t / 3600000);
  var m = Math.floor(t / 60000) % 60;
  var s = Math.floor(t / 1000) % 60;
  var r = t % 1000;
  return pad2(h) + ':' + pad2(m) + ':' + pad2(s) + ',' + String(r + 1000).slice(1);
}

function trim(v) { return String(v == null ? '' : v).trim(); }

function WError(status, code, message) {
  this.status = status;
  this.code = code;
  this.message = message || code;
}
WError.prototype = Object.create(Error.prototype);
WError.prototype.name = 'WError';

/* ------------------------------------------------------------------ *
 * CORS
 * ------------------------------------------------------------------ */

function extraOrigins(env) {
  var raw = trim(env && env.ALLOWED_ORIGINS);
  if (!raw) return [];
  return raw.split(',').map(trim).filter(Boolean);
}

function isAllowedOrigin(origin, env) {
  var o = trim(origin);
  if (!o) return false;
  if (o === SITE_ORIGIN) return true;
  var extra = extraOrigins(env);
  for (var i = 0; i < extra.length; i++) {
    if (extra[i] === '*' || extra[i] === o) return true;
  }
  if (/^http:\/\/localhost(:\d{1,5})?$/.test(o)) return true;
  if (/^http:\/\/127\.0\.0\.1(:\d{1,5})?$/.test(o)) return true;
  return false;
}

function corsHeaders(origin, env) {
  var h = {
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    'Cache-Control': 'no-store',
    'Vary': 'Origin'
  };
  if (origin && isAllowedOrigin(origin, env)) h['Access-Control-Allow-Origin'] = origin;
  return h;
}

/* ------------------------------------------------------------------ *
 * Request / response plumbing (plain objects, so tests need no Request)
 * ------------------------------------------------------------------ */

function normalizeRequest(req) {
  var source = req || {};
  var method = String(source.method || 'GET').toUpperCase();
  var url = String(source.url || '');
  var path = url.replace(/^[a-zA-Z][\w+.-]*:\/\/[^/]+/, '').split('?')[0].split('#')[0];
  if (!path) path = '/';
  var rawHeaders = source.headers || {};
  var headers = {};
  if (typeof rawHeaders.get === 'function') {
    ['origin', 'authorization', 'content-type'].forEach(function (k) {
      var v = rawHeaders.get(k);
      if (v != null) headers[k] = String(v);
    });
  } else {
    Object.keys(rawHeaders).forEach(function (k) {
      headers[String(k).toLowerCase()] = String(rawHeaders[k]);
    });
  }
  return {
    method: method,
    url: url,
    path: path,
    origin: trim(headers.origin),
    headers: headers,
    body: typeof source.body === 'string' ? source.body : ''
  };
}

function respond(status, body, origin, env, extra) {
  var headers = corsHeaders(origin, env);
  headers['Content-Type'] = 'application/json; charset=utf-8';
  if (extra) Object.keys(extra).forEach(function (k) { headers[k] = extra[k]; });
  return { status: status, headers: headers, body: body == null ? '' : JSON.stringify(body) };
}

function errorResponse(err, origin, env) {
  var status = err && err.status ? err.status : 500;
  var code = err && err.code ? err.code : 'server_error';
  var message = err && err.message ? String(err.message) : 'Unexpected error';
  return respond(status, { ok: false, error: { code: code, message: message } }, origin, env);
}

function readJson(res) {
  if (!res) throw new WError(502, 'upstream_error', 'No response from upstream');
  if (typeof res.json === 'function') {
    return Promise.resolve(res.json()).then(null, function () { return null; });
  }
  if (typeof res.text === 'function') {
    return Promise.resolve(res.text()).then(function (txt) {
      try { return JSON.parse(txt); } catch (e) { return null; }
    });
  }
  return Promise.resolve(null);
}

/* ------------------------------------------------------------------ *
 * Firebase ID token verification (Google securetoken JWKs)
 * ------------------------------------------------------------------ */

var jwkCache = { at: 0, keys: {} };

function resetCaches() {
  jwkCache = { at: 0, keys: {} };
  tokenCache = { at: 0, token: '', email: '' };
  rateBuckets = {};
}

function fetchFirebaseKeys(deps, force) {
  var now = nowMs(deps);
  if (!force && jwkCache.at && now - jwkCache.at < JWK_CACHE_MS && Object.keys(jwkCache.keys).length) {
    return Promise.resolve(jwkCache.keys);
  }
  return Promise.resolve(deps.fetch(FIREBASE_JWKS_URL, { method: 'GET' })).then(function (res) {
    if (!res || !res.ok) throw new WError(503, 'jwks_unavailable', 'Could not load Google signing keys');
    return readJson(res);
  }).then(function (json) {
    var keys = {};
    var list = (json && json.keys) || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].kid) keys[list[i].kid] = list[i];
    }
    if (!Object.keys(keys).length) throw new WError(503, 'jwks_unavailable', 'Google signing keys were empty');
    jwkCache = { at: now, keys: keys };
    return keys;
  });
}

function verifyFirebaseIdToken(token, env, deps) {
  var project = trim(env && env.FIREBASE_PROJECT_ID) || PROJECT_ID;
  var raw = trim(token);
  if (!raw) return Promise.resolve({ ok: false, status: 401, code: 'missing_token' });
  var parts = raw.split('.');
  if (parts.length !== 3) return Promise.resolve({ ok: false, status: 401, code: 'malformed_token' });
  var header = b64urlJson(parts[0]);
  var payload = b64urlJson(parts[1]);
  if (!header || !payload) return Promise.resolve({ ok: false, status: 401, code: 'malformed_token' });
  if (header.alg !== 'RS256') return Promise.resolve({ ok: false, status: 401, code: 'unsupported_alg' });
  var kid = header.kid;
  if (!kid) return Promise.resolve({ ok: false, status: 401, code: 'missing_key_id' });

  function verifyWith(keys) {
    var jwk = keys[kid];
    if (!jwk) return Promise.resolve({ ok: false, status: 401, code: 'unknown_key_id' });
    var subtle = deps.crypto && deps.crypto.subtle;
    if (!subtle) return Promise.resolve({ ok: false, status: 500, code: 'crypto_unavailable' });
    var algo = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
    return Promise.resolve(subtle.importKey('jwk', jwk, algo, false, ['verify'])).then(function (key) {
      return subtle.verify(algo, key, b64urlDecode(parts[2]), utf8Encode(parts[0] + '.' + parts[1]));
    }).then(function (valid) {
      if (!valid) return { ok: false, status: 401, code: 'bad_signature' };
      var now = nowSec(deps);
      if (trim(payload.aud) !== project) return { ok: false, status: 401, code: 'bad_audience' };
      if (trim(payload.iss) !== 'https://securetoken.google.com/' + project) return { ok: false, status: 401, code: 'bad_issuer' };
      if (!payload.sub || typeof payload.sub !== 'string') return { ok: false, status: 401, code: 'missing_subject' };
      if (!(Number(payload.exp) > now)) return { ok: false, status: 401, code: 'expired_token' };
      if (payload.iat != null && Number(payload.iat) > now + 300) return { ok: false, status: 401, code: 'bad_issued_at' };
      if (payload.auth_time != null && Number(payload.auth_time) > now + 300) return { ok: false, status: 401, code: 'bad_auth_time' };
      return { ok: true, uid: payload.sub, email: trim(payload.email), claims: payload };
    });
  }

  return fetchFirebaseKeys(deps, false).then(function (keys) {
    if (keys[kid]) return verifyWith(keys);
    /* Unknown kid: the keys may have rotated since the cache was filled. */
    return fetchFirebaseKeys(deps, true).then(verifyWith);
  });
}

/* ------------------------------------------------------------------ *
 * Service-account JWT → Google OAuth access token → Firestore REST
 * ------------------------------------------------------------------ */

var tokenCache = { at: 0, token: '', email: '' };

function parseServiceAccount(env) {
  var raw = env && env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) return null;
  var text = typeof raw === 'string' ? raw : '';
  if (!text) return null;
  var obj = null;
  try {
    obj = JSON.parse(text);
  } catch (e) {
    /* Some dashboards store the JSON base64 encoded; accept that too. */
    try { obj = JSON.parse(utf8Decode(base64ToBytes(text))); } catch (e2) { obj = null; }
  }
  if (!obj || !obj.client_email || !obj.private_key) return null;
  return obj;
}

function pemToBinary(pem) {
  var body = String(pem || '')
    .replace(/-----BEGIN [^-]+-----/g, '')
    .replace(/-----END [^-]+-----/g, '')
    .replace(/\s+/g, '');
  return base64ToBytes(body);
}

function getGoogleAccessToken(env, deps) {
  var sa = parseServiceAccount(env);
  if (!sa) return Promise.reject(new WError(503, 'server_misconfigured', 'FIREBASE_SERVICE_ACCOUNT_JSON is not set'));
  var now = nowMs(deps);
  if (tokenCache.token && tokenCache.email === sa.client_email && now - tokenCache.at < ACCESS_TOKEN_CACHE_MS) {
    return Promise.resolve(tokenCache.token);
  }
  var subtle = deps.crypto && deps.crypto.subtle;
  if (!subtle) return Promise.reject(new WError(500, 'crypto_unavailable', 'Web Crypto is unavailable'));
  var tokenUri = trim(sa.token_uri) || GOOGLE_TOKEN_URL;
  var iat = Math.floor(now / 1000);
  var header = { alg: 'RS256', typ: 'JWT' };
  if (sa.private_key_id) header.kid = sa.private_key_id;
  var claims = {
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/datastore',
    aud: tokenUri,
    iat: iat,
    exp: iat + 3600
  };
  var signingInput = jsonB64Url(header) + '.' + jsonB64Url(claims);
  var algo = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
  return Promise.resolve(subtle.importKey('pkcs8', pemToBinary(sa.private_key), algo, false, ['sign'])).then(function (key) {
    return subtle.sign(algo, key, utf8Encode(signingInput));
  }).then(function (sig) {
    var assertion = signingInput + '.' + b64urlEncode(new Uint8Array(sig));
    var form = 'grant_type=' + encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer') +
      '&assertion=' + encodeURIComponent(assertion);
    return deps.fetch(tokenUri, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form
    });
  }).then(function (res) {
    if (!res || !res.ok) {
      return readJson(res).then(function (body) {
        var detail = (body && body.error_description) || (body && body.error) || 'token exchange failed';
        throw new WError(502, 'auth_upstream', String(detail).slice(0, 160));
      });
    }
    return readJson(res).then(function (body) {
      if (!body || !body.access_token) throw new WError(502, 'auth_upstream', 'No access token from Google');
      tokenCache = { at: now, token: body.access_token, email: sa.client_email };
      return body.access_token;
    });
  });
}

/* ---------------------------- Firestore ---------------------------- */

function projectOf(env) { return trim(env && env.FIREBASE_PROJECT_ID) || PROJECT_ID; }

function billingDocName(uid, env) {
  return 'projects/' + projectOf(env) + '/databases/(default)/documents/users/' + uid + '/billing/status';
}

function fireValue(v) {
  if (typeof v === 'number' && isFinite(v)) return { integerValue: String(Math.trunc(v)) };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (v == null) return { nullValue: null };
  return { stringValue: String(v) };
}

function fireFields(obj) {
  var fields = {};
  Object.keys(obj).forEach(function (k) { fields[k] = fireValue(obj[k]); });
  return fields;
}

function fieldNumber(fields, name, fallback) {
  var f = fields && fields[name];
  if (!f) return fallback;
  if (f.integerValue != null) {
    var n = Number(f.integerValue);
    return isFinite(n) ? n : fallback;
  }
  if (f.doubleValue != null) {
    var d = Number(f.doubleValue);
    return isFinite(d) ? d : fallback;
  }
  if (f.stringValue != null && f.stringValue !== '') {
    var s = Number(f.stringValue);
    return isFinite(s) ? s : fallback;
  }
  return fallback;
}

function fieldString(fields, name, fallback) {
  var f = fields && fields[name];
  if (!f) return fallback;
  if (f.stringValue != null) return String(f.stringValue);
  if (f.timestampValue != null) return String(f.timestampValue);
  return fallback;
}

function billingFromDoc(doc) {
  var fields = (doc && doc.fields) || {};
  return {
    plan: fieldString(fields, 'plan', 'free') === 'pro' ? 'pro' : 'free',
    credits: Math.max(0, Math.floor(fieldNumber(fields, 'credits', 0))),
    freeUsed: Math.max(0, Math.floor(fieldNumber(fields, 'freeUsed', 0))),
    freeMonth: fieldString(fields, 'freeMonth', ''),
    proUsed: Math.max(0, Math.floor(fieldNumber(fields, 'proUsed', 0))),
    proMonth: fieldString(fields, 'proMonth', ''),
    planExpiresAt: fieldString(fields, 'planExpiresAt', '')
  };
}

function readBilling(uid, env, deps) {
  return getGoogleAccessToken(env, deps).then(function (token) {
    var url = FIRESTORE_BASE + '/' + billingDocName(uid, env);
    return Promise.resolve(deps.fetch(url, {
      method: 'GET',
      headers: { Authorization: 'Bearer ' + token }
    })).then(function (res) {
      if (res && res.status === 404) {
        return { exists: false, updateTime: '', data: billingFromDoc(null) };
      }
      if (!res || !res.ok) {
        return readJson(res).then(function (body) {
          throw new WError(502, 'billing_unavailable', 'Could not read billing status' + (body && body.error ? ': ' + body.error.status : ''));
        });
      }
      return readJson(res).then(function (doc) {
        var exists = !!(doc && doc.name);
        return { exists: exists, updateTime: trim(doc && doc.updateTime), data: billingFromDoc(doc) };
      });
    });
  });
}

function writeBilling(uid, patch, precondition, env, deps) {
  return getGoogleAccessToken(env, deps).then(function (token) {
    var write = {
      update: { name: billingDocName(uid, env), fields: fireFields(patch) },
      updateMask: { fieldPaths: Object.keys(patch) }
    };
    if (precondition && precondition.updateTime) write.currentDocument = { updateTime: precondition.updateTime };
    else if (precondition && precondition.mustNotExist) write.currentDocument = { exists: false };
    var url = FIRESTORE_BASE + '/projects/' + projectOf(env) + '/databases/(default)/documents:commit';
    return Promise.resolve(deps.fetch(url, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ writes: [write] })
    })).then(function (res) {
      if (res && res.ok) {
        return readJson(res).then(function (body) {
          var result = body && body.writeResults && body.writeResults[0];
          return { ok: true, updateTime: trim(result && result.updateTime) };
        });
      }
      return readJson(res).then(function (body) {
        var status = trim(body && body.error && body.error.status);
        if (res && (res.status === 409 || status === 'FAILED_PRECONDITION' || status === 'ABORTED')) {
          return { ok: false, conflict: true };
        }
        var msg = trim(body && body.error && body.error.message) || ('HTTP ' + (res ? res.status : '?'));
        throw new WError(502, 'billing_write_failed', String(msg).slice(0, 160));
      });
    });
  });
}

/* ------------------------------------------------------------------ *
 * Quota decision (pure) — the server-side truth the client cannot set
 * ------------------------------------------------------------------ */

function decideQuota(billing, cueCount, env, at) {
  var b = billing || billingFromDoc(null);
  var cost = Math.max(1, Math.floor(cueCount || 0));
  var month = monthKeyOf(at);
  var stamp = new Date(at).toISOString();
  var expires = b.planExpiresAt ? Date.parse(b.planExpiresAt) : 0;
  var proActive = b.plan === 'pro' && (!expires || expires > at);

  if (proActive) {
    var proLimit = intVar(env, 'PRO_MONTHLY_CUES', PRO_MONTHLY_CUES);
    var proUsed = b.proMonth === month ? b.proUsed : 0;
    if (proUsed + cost > proLimit) {
      return {
        ok: false, status: 429, code: 'fair_use_limit', mode: 'pro', cost: cost,
        remaining: Math.max(0, proLimit - proUsed), limit: proLimit,
        message: 'Monthly fair-use limit reached (' + proLimit + ' cues).'
      };
    }
    return {
      ok: true, mode: 'pro', cost: cost, remaining: proLimit - proUsed - cost, limit: proLimit,
      patch: { proMonth: month, proUsed: proUsed + cost, updatedAt: stamp }
    };
  }

  var credits = Math.max(0, Math.floor(b.credits || 0));
  if (credits > 0) {
    if (credits < cost) {
      return {
        ok: false, status: 402, code: 'insufficient_credits', mode: 'credits', cost: cost,
        remaining: credits, message: 'Not enough credits for ' + cost + ' cues (have ' + credits + ').'
      };
    }
    return {
      ok: true, mode: 'credits', cost: cost, remaining: credits - cost,
      patch: { credits: credits - cost, updatedAt: stamp }
    };
  }

  var freeLimit = intVar(env, 'FREE_MONTHLY_CUES', FREE_MONTHLY_CUES);
  var freeUsed = b.freeMonth === month ? b.freeUsed : 0;
  if (freeUsed + cost > freeLimit) {
    return {
      ok: false, status: 402, code: 'free_quota_exhausted', mode: 'free', cost: cost,
      remaining: Math.max(0, freeLimit - freeUsed), limit: freeLimit,
      message: 'Free monthly preview reached (' + freeLimit + ' cues). Add credits or upgrade.'
    };
  }
  return {
    ok: true, mode: 'free', cost: cost, remaining: freeLimit - freeUsed - cost, limit: freeLimit,
    patch: { freeMonth: month, freeUsed: freeUsed + cost, updatedAt: stamp }
  };
}

function reserveQuota(uid, cueCount, env, deps) {
  var attempts = 0;
  var at = nowMs(deps);
  function attempt() {
    attempts += 1;
    return readBilling(uid, env, deps).then(function (current) {
      var decision = decideQuota(current.data, cueCount, env, at);
      if (!decision.ok) return decision;
      return writeBilling(uid, decision.patch, {
        updateTime: current.updateTime,
        mustNotExist: !current.exists
      }, env, deps).then(function (written) {
        if (written.ok) {
          decision.updateTime = written.updateTime;
          decision.before = current.data;
          return decision;
        }
        if (attempts < 3) return attempt();
        throw new WError(409, 'billing_conflict', 'Billing was updated concurrently; try again.');
      });
    });
  }
  return attempt();
}

/* Give back reserved cues that the model did not translate (best effort). */
function refundQuota(uid, reservation, cues, env, deps) {
  var back = Math.max(0, Math.floor(cues));
  if (!back) return Promise.resolve(null);
  function attempt(n) {
    return readBilling(uid, env, deps).then(function (current) {
      var patch = { updatedAt: new Date(nowMs(deps)).toISOString() };
      if (reservation.mode === 'credits') patch.credits = current.data.credits + back;
      else if (reservation.mode === 'free') patch.freeUsed = Math.max(0, current.data.freeUsed - back);
      else if (reservation.mode === 'pro') patch.proUsed = Math.max(0, current.data.proUsed - back);
      else return null;
      return writeBilling(uid, patch, { updateTime: current.updateTime, mustNotExist: !current.exists }, env, deps)
        .then(function (written) {
          if (written.ok) return written;
          if (n < 2) return attempt(n + 1);
          return null;
        });
    });
  }
  return attempt(0).then(null, function () { return null; });
}

/* ------------------------------------------------------------------ *
 * Upstream AI
 * ------------------------------------------------------------------ */

function resolveProvider(env) {
  var e = env || {};
  var pref = trim(e.AI_PROVIDER).toLowerCase();
  var geminiKey = trim(e.GEMINI_API_KEY);
  var openaiKey = trim(e.OPENAI_API_KEY);
  if (pref === 'gemini' && geminiKey) return { name: 'gemini', model: trim(e.GEMINI_MODEL) || DEFAULT_GEMINI_MODEL };
  if (pref === 'openai' && openaiKey) return { name: 'openai', model: trim(e.OPENAI_MODEL) || DEFAULT_OPENAI_MODEL };
  if (pref === 'gemini' || pref === 'openai') return { name: pref, model: '', missingKey: true };
  if (geminiKey) return { name: 'gemini', model: trim(e.GEMINI_MODEL) || DEFAULT_GEMINI_MODEL };
  if (openaiKey) return { name: 'openai', model: trim(e.OPENAI_MODEL) || DEFAULT_OPENAI_MODEL };
  return { name: 'none', model: '' };
}

function langName(code) { return LANG_NAMES[code] || code; }

function buildPrompt(cues, targetLang, tone, glossary) {
  var target = langName(targetLang);
  var list = [];
  for (var i = 0; i < cues.length; i++) {
    var c = cues[i];
    var text = String(c.text == null ? '' : c.text).replace(/\r/g, '');
    if (c.voice) text = c.voice + ': ' + text;
    list.push((i + 1) + ' | ' + timecode(c.start) + ' --> ' + timecode(c.end) + ' | ' + text);
  }
  var glossaryLine = '';
  if (glossary && glossary.length) {
    var terms = [];
    for (var g = 0; g < glossary.length && terms.length < 80; g++) {
      var term = trim(glossary[g] && glossary[g].term);
      var tr = trim(glossary[g] && glossary[g].tr);
      if (term && tr) terms.push(term + ' → ' + tr);
    }
    if (terms.length) glossaryLine = 'Glossary (always use these translations, including case): ' + terms.join('; ') + '\n';
  }
  var system = [
    'You are a professional subtitle translator. Translate every numbered subtitle line into ' + target + '.',
    'Rules:',
    '- Return exactly ' + cues.length + ' items, in the same order and with the same indices.',
    '- Never merge, split, add, reorder or drop lines.',
    '- The timestamps are context only: never change or repeat them in the output.',
    '- Preserve inline markup exactly: <i>, <b>, <u>, <v Speaker>, {\\an8}-style ASS overrides, and line breaks.',
    '- Translate meaning and idiom naturally for spoken subtitles; do not transliterate.',
    '- Keep proper nouns, brand names and numbers accurate; leave text already in ' + target + ' unchanged.',
    '- Keep each line short enough to read (about 42 characters per line, two lines at most) where ' + target + ' allows.',
    '- Tone: ' + (tone || 'neutral') + '.',
    '- Output JSON only, no prose and no code fences: {"translations":[{"i":1,"t":"..."}]}'
  ].join('\n');
  var user = glossaryLine + 'Subtitle lines (index | start --> end | text):\n' + list.join('\n') +
    '\n\nReturn exactly ' + cues.length + ' translations as JSON.';
  return { system: system, user: user };
}

function extractAiText(payload, provider) {
  if (provider === 'gemini') {
    var cand = payload && payload.candidates && payload.candidates[0];
    var parts = cand && cand.content && cand.content.parts;
    if (!parts || !parts.length) {
      var blocked = payload && payload.promptFeedback && payload.promptFeedback.blockReason;
      throw new WError(502, 'ai_blocked', blocked ? 'AI blocked the request: ' + blocked : 'Empty AI response');
    }
    return parts.map(function (p) { return (p && p.text) || ''; }).join('');
  }
  var choice = payload && payload.choices && payload.choices[0];
  var msg = choice && choice.message && choice.message.content;
  if (!msg) throw new WError(502, 'ai_empty', 'Empty AI response');
  return String(msg);
}

function parseAiTranslations(content, expected) {
  if (content == null) return [];
  var raw = String(content).trim();
  raw = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  var obj = null;
  try { obj = JSON.parse(raw); } catch (e) { obj = null; }
  if (!obj) {
    var m = raw.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
    if (m) { try { obj = JSON.parse(m[0]); } catch (e2) { obj = null; } }
  }
  if (!obj) return [];
  var arr = obj.translations || obj.items || obj.data || (Object.prototype.toString.call(obj) === '[object Array]' ? obj : null);
  if (!arr || !arr.length) return [];
  var out = [];
  for (var i = 0; i < arr.length; i++) {
    var it = arr[i];
    if (it == null) continue;
    if (typeof it === 'string') { out.push({ i: i + 1, t: it }); continue; }
    var idx = it.i != null ? Number(it.i) : (it.index != null ? Number(it.index) : (it.id != null ? Number(it.id) : i + 1));
    var t = it.t != null ? it.t : (it.text != null ? it.text : (it.translation != null ? it.translation : ''));
    if (!isFinite(idx)) idx = i + 1;
    out.push({ i: idx, t: String(t) });
  }
  if (expected && out.length > expected) out = out.slice(0, expected);
  return out;
}

function callGemini(provider, prompt, env, deps) {
  var url = GEMINI_BASE + encodeURIComponent(provider.model) + ':generateContent?key=' + encodeURIComponent(trim(env.GEMINI_API_KEY));
  var body = {
    systemInstruction: { parts: [{ text: prompt.system }] },
    contents: [{ role: 'user', parts: [{ text: prompt.user }] }],
    generationConfig: { temperature: 0.2, responseMimeType: 'application/json' }
  };
  return Promise.resolve(deps.fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  })).then(function (res) {
    return readJson(res).then(function (json) {
      if (!res || !res.ok) {
        var msg = (json && json.error && json.error.message) || ('Gemini HTTP ' + (res ? res.status : '?'));
        throw new WError(502, 'ai_upstream', String(msg).slice(0, 160));
      }
      return extractAiText(json, 'gemini');
    });
  });
}

function callOpenAI(provider, prompt, env, deps) {
  var body = {
    model: provider.model,
    temperature: 0.2,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: prompt.system },
      { role: 'user', content: prompt.user }
    ]
  };
  return Promise.resolve(deps.fetch(OPENAI_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + trim(env.OPENAI_API_KEY) },
    body: JSON.stringify(body)
  })).then(function (res) {
    return readJson(res).then(function (json) {
      if (!res || !res.ok) {
        var msg = (json && json.error && json.error.message) || ('OpenAI HTTP ' + (res ? res.status : '?'));
        throw new WError(502, 'ai_upstream', String(msg).slice(0, 160));
      }
      return extractAiText(json, 'openai');
    });
  });
}

function translateWithAI(provider, cues, targetLang, tone, glossary, env, deps) {
  if (!provider || provider.name === 'none' || provider.missingKey) {
    return Promise.reject(new WError(503, 'ai_not_configured', 'No AI provider key is configured on the server'));
  }
  var prompt = buildPrompt(cues, targetLang, tone, glossary);
  var call = provider.name === 'gemini' ? callGemini : callOpenAI;
  return call(provider, prompt, env, deps).then(function (content) {
    var parsed = parseAiTranslations(content, cues.length);
    if (!parsed.length) throw new WError(502, 'ai_unparsable', 'The AI response was not valid translation JSON');
    var byIndex = {};
    for (var i = 0; i < parsed.length; i++) {
      if (parsed[i].t) byIndex[parsed[i].i] = parsed[i].t;
    }
    var out = [];
    for (var k = 0; k < cues.length; k++) {
      var t = byIndex[k + 1];
      if (!t) continue;
      out.push({ i: k + 1, id: cues[k].id || '', start: cues[k].start, end: cues[k].end, text: t });
    }
    return out;
  });
}

/* ------------------------------------------------------------------ *
 * Input validation
 * ------------------------------------------------------------------ */

function parseBody(req) {
  if (!req.body) throw new WError(400, 'empty_body', 'Send a JSON body');
  if (utf8Encode(req.body).length > MAX_BODY_BYTES) throw new WError(413, 'payload_too_large', 'Request body is too large');
  var body = null;
  try { body = JSON.parse(req.body); } catch (e) { body = null; }
  if (!body || typeof body !== 'object') throw new WError(400, 'invalid_json', 'Body must be JSON');
  return body;
}

function normalizeCues(input) {
  if (!input || Object.prototype.toString.call(input) !== '[object Array]' || !input.length) {
    throw new WError(400, 'no_cues', 'Send a non-empty cues array');
  }
  if (input.length > MAX_CUES_PER_REQUEST) {
    throw new WError(400, 'too_many_cues', 'Send at most ' + MAX_CUES_PER_REQUEST + ' cues per request');
  }
  var cues = [];
  var chars = 0;
  for (var i = 0; i < input.length; i++) {
    var c = input[i];
    if (!c || typeof c !== 'object') throw new WError(400, 'bad_cue', 'Cue ' + (i + 1) + ' is not an object');
    var text = String(c.text == null ? '' : c.text);
    if (!text.trim()) throw new WError(400, 'empty_cue', 'Cue ' + (i + 1) + ' has no text');
    chars += text.length;
    cues.push({
      id: trim(c.id),
      start: Math.max(0, Math.floor(Number(c.start) || 0)),
      end: Math.max(0, Math.floor(Number(c.end) || 0)),
      text: text.slice(0, 2000),
      voice: trim(c.voice)
    });
  }
  if (chars > MAX_CHARS_PER_REQUEST) {
    throw new WError(413, 'too_much_text', 'Send at most ' + MAX_CHARS_PER_REQUEST + ' characters per request');
  }
  return cues;
}

function normalizeGlossary(input) {
  if (!input || Object.prototype.toString.call(input) !== '[object Array]') return [];
  var out = [];
  for (var i = 0; i < input.length && out.length < 80; i++) {
    var g = input[i];
    if (!g || typeof g !== 'object') continue;
    var term = trim(g.term);
    var tr = trim(g.tr);
    if (!term || !tr) continue;
    out.push({ term: term.slice(0, 120), tr: tr.slice(0, 120) });
  }
  return out;
}

/* ---------------------------- rate limit ---------------------------- */

var rateBuckets = {};

function rateLimited(uid, env, deps) {
  var limit = intVar(env, 'RATE_LIMIT_PER_MINUTE', RATE_LIMIT_PER_MINUTE);
  var now = nowMs(deps);
  var bucket = rateBuckets[uid];
  if (!bucket || now - bucket.at >= 60000) {
    rateBuckets[uid] = { at: now, count: 1 };
    return false;
  }
  bucket.count += 1;
  return bucket.count > limit;
}

/* ------------------------------------------------------------------ *
 * Handlers
 * ------------------------------------------------------------------ */

function billingSummary(current, decision, at, env) {
  var b = current || billingFromDoc(null);
  var expires = b.planExpiresAt ? Date.parse(b.planExpiresAt) : 0;
  var proActive = b.plan === 'pro' && (!expires || expires > at);
  var month = monthKeyOf(at);
  var freeLimit = intVar(env, 'FREE_MONTHLY_CUES', FREE_MONTHLY_CUES);
  var proLimit = intVar(env, 'PRO_MONTHLY_CUES', PRO_MONTHLY_CUES);
  var remaining;
  if (proActive) remaining = Math.max(0, proLimit - (b.proMonth === month ? b.proUsed : 0));
  else if (b.credits > 0) remaining = b.credits;
  else remaining = Math.max(0, freeLimit - (b.freeMonth === month ? b.freeUsed : 0));
  return {
    plan: proActive ? 'pro' : 'free',
    credits: b.credits,
    freeUsed: b.freeMonth === month ? b.freeUsed : 0,
    freeMonth: b.freeMonth,
    freeLimit: freeLimit,
    proUsed: b.proMonth === month ? b.proUsed : 0,
    proMonth: b.proMonth,
    proLimit: proLimit,
    remaining: remaining,
    updatedAt: new Date(at).toISOString()
  };
}

function handleTranslate(req, env, deps) {
  var token = '';
  var auth = trim(req.headers.authorization);
  var m = /^Bearer\s+(.+)$/i.exec(auth);
  if (m) token = m[1];
  var provider = resolveProvider(env);
  var uid = '';
  var cues = null;
  var targetLang = 'ko';
  var tone = 'neutral';
  var glossary = [];

  /* Authenticate before touching the payload: an anonymous request never gets
     as far as parsing cues or reading Firestore. */
  return verifyFirebaseIdToken(token, env, deps).then(function (authResult) {
    if (!authResult.ok) throw new WError(authResult.status || 401, authResult.code || 'unauthorized', 'Sign in to use Cloud AI');
    uid = authResult.uid;
    if (rateLimited(uid, env, deps)) {
      throw new WError(429, 'rate_limited', 'Too many requests — wait a minute and try again');
    }
    var body = parseBody(req);
    cues = normalizeCues(body.cues);
    targetLang = trim(body.targetLang || body.target || 'ko') || 'ko';
    tone = trim(body.tone || 'neutral') || 'neutral';
    glossary = normalizeGlossary(body.glossary);
    return { uid: uid };
  }).then(function () {
    return reserveQuota(uid, cues.length, env, deps);
  }).then(function (reservation) {
    if (!reservation.ok) {
      throw new WError(reservation.status || 402, reservation.code || 'quota_exceeded', reservation.message || 'Not enough quota');
    }
    var at = nowMs(deps);
    return translateWithAI(provider, cues, targetLang, tone, glossary, env, deps).then(function (translations) {
      var missing = Math.max(0, cues.length - translations.length);
      var adjust = missing ? refundQuota(uid, reservation, missing, env, deps) : Promise.resolve(null);
      return adjust.then(function () {
        return readBilling(uid, env, deps).then(function (fresh) {
          return fresh.data;
        }, function () {
          return reservation.before;
        });
      }).then(function (current) {
        return respond(200, {
          ok: true,
          translations: translations,
          billing: billingSummary(current, reservation, at, env),
          usage: { cues: cues.length, translated: translations.length, cost: translations.length, mode: reservation.mode, provider: provider.name }
        }, req.origin, env);
      });
    }, function (err) {
      return refundQuota(uid, reservation, cues.length, env, deps).then(function () {
        throw err;
      });
    });
  }).then(null, function (err) {
    if (err instanceof WError) return errorResponse(err, req.origin, env);
    var msg = err && err.message ? String(err.message).slice(0, 160) : 'Unexpected error';
    return errorResponse(new WError(500, 'server_error', msg), req.origin, env);
  });
}

function handleRequest(req, env, depsArg) {
  var e = env || {};
  var deps = depsArg || {};
  var d = {
    fetch: deps.fetch || (typeof fetch !== 'undefined' ? fetch : null),
    crypto: deps.crypto || (typeof crypto !== 'undefined' ? crypto : null),
    now: deps.now
  };
  var r = normalizeRequest(req);
  var origin = r.origin;

  if (origin && !isAllowedOrigin(origin, e)) {
    return Promise.resolve(respond(403, { ok: false, error: { code: 'origin_not_allowed', message: 'This origin is not allowed' } }, '', e));
  }

  if (r.method === 'OPTIONS') {
    var pre = corsHeaders(origin, e);
    return Promise.resolve({ status: 204, headers: pre, body: '' });
  }

  if (r.path === '/health' || r.path === '/') {
    if (r.method !== 'GET' && r.method !== 'HEAD') {
      return Promise.resolve(errorResponse(new WError(405, 'method_not_allowed', 'Use GET /health'), origin, e));
    }
    var provider = resolveProvider(e);
    return Promise.resolve(respond(200, {
      ok: true,
      service: 'cuelingo-ai-proxy',
      provider: provider.name,
      model: provider.model || '',
      configured: provider.name !== 'none' && !provider.missingKey,
      project: projectOf(e),
      limits: {
        freeMonthlyCues: intVar(e, 'FREE_MONTHLY_CUES', FREE_MONTHLY_CUES),
        proMonthlyCues: intVar(e, 'PRO_MONTHLY_CUES', PRO_MONTHLY_CUES),
        maxCuesPerRequest: MAX_CUES_PER_REQUEST
      }
    }, origin, e));
  }

  if (r.path !== '/translate') {
    return Promise.resolve(respond(404, { ok: false, error: { code: 'not_found', message: 'Unknown path' } }, origin, e));
  }
  if (r.method !== 'POST') {
    return Promise.resolve(errorResponse(new WError(405, 'method_not_allowed', 'Use POST /translate'), origin, e));
  }
  if (!d.crypto || !d.fetch) {
    return Promise.resolve(errorResponse(new WError(500, 'runtime_missing', 'fetch/Web Crypto unavailable'), origin, e));
  }
  try {
    return handleTranslate(r, e, d);
  } catch (err) {
    return Promise.resolve(err instanceof WError ? errorResponse(err, origin, e) : errorResponse(new WError(500, 'server_error', 'Unexpected error'), origin, e));
  }
}

/* Wrangler / Dashboard entry point: adapt a real Request and Response. */
function cloudflareFetch(request, env) {
  var headers = {};
  try {
    request.headers.forEach(function (value, key) { headers[String(key).toLowerCase()] = value; });
  } catch (e) { headers = {}; }
  var method = String(request.method || 'GET').toUpperCase();
  var bodyPromise = (method === 'GET' || method === 'HEAD') ? Promise.resolve('') : request.text();
  return bodyPromise.then(function (body) {
    return handleRequest({ method: method, url: request.url, headers: headers, body: body }, env || {});
  }).then(function (out) {
    var init = { status: out.status, headers: out.headers };
    if (out.status === 204 || out.status === 304) return new Response(null, init);
    return new Response(out.body, init);
  });
}

export {
  PROJECT_ID,
  SITE_ORIGIN,
  MAX_CUES_PER_REQUEST,
  MAX_CHARS_PER_REQUEST,
  b64urlEncode,
  b64urlDecode,
  bytesToBase64,
  base64ToBytes,
  utf8Encode,
  utf8Decode,
  timecode,
  monthKeyOf,
  isAllowedOrigin,
  corsHeaders,
  normalizeRequest,
  resolveProvider,
  buildPrompt,
  parseAiTranslations,
  billingFromDoc,
  decideQuota,
  verifyFirebaseIdToken,
  getGoogleAccessToken,
  readBilling,
  writeBilling,
  reserveQuota,
  refundQuota,
  handleRequest,
  resetCaches
};

export default { fetch: cloudflareFetch };
