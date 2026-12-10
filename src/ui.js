/*!
 * CueLingo — application layer (state, rendering, translation, export).
 */
(function () {
  'use strict';

  var C = window.SubCore;
  var I = window.SubI18n;
  var AUTH = window.SubAuth;
  var esc = C.escapeHtml;

  var LS_DOC = 'cuelingo.v1';
  var LS_KEY = 'cuelingo.keys.v1';
  var FREE_LIMIT = 20;
  var MAX_BYTES = 5 * 1024 * 1024;

  /* Cloud AI proxy (worker/ in this repo), deployed at the URL below. A host
     page or a test can set window.__CUELINGO_PROXY_URL__ before this script
     runs to point somewhere else, or to '' to hide the Cloud AI engine. */
  var DEFAULT_PROXY_URL = 'https://subtitle-saas.min080704.workers.dev';
  var PROXY_URL = readProxyUrl();
  var PROXY_CHUNK = 60;

  function readProxyUrl() {
    var v = DEFAULT_PROXY_URL;
    try {
      if (window.__CUELINGO_PROXY_URL__ !== undefined) v = window.__CUELINGO_PROXY_URL__;
    } catch (e) { v = DEFAULT_PROXY_URL; }
    return String(v == null ? '' : v).trim().replace(/\/+$/, '');
  }

  function engineOf(v) {
    if (v === 'api') return 'api';
    if (v === 'proxy' && PROXY_URL) return 'proxy';
    return 'demo';
  }

  function engineNoteText() {
    if (state.engine === 'proxy') return t('opt.cloudNote');
    if (state.engine === 'api') return t('key.hint');
    return t('opt.demoNote');
  }

  var state = {
    lang: 'en',
    theme: 'dark',
    target: 'ko',
    tone: 'neutral',
    engine: 'demo',
    plan: 'free',
    doc: null,
    fileName: '',
    selected: {},
    query: '',
    activeId: null,
    tab: 'source',
    glossary: [],
    api: { provider: 'openai', model: 'gpt-4o-mini' },
    apiKey: '',
    shiftScope: 'all',
    cleanOpts: { spaces: true, brackets: false, speaker: false, empty: true, fixDur: false },
    history: [],
    translating: false,
    abort: null,
    docSig: '',
    docUpdatedAt: '',
    glossaryUpdatedAt: '',
    uiUpdatedAt: '',
    applyingCloud: false
  };

  /* ------------------------------------------------------------------ *
   * helpers
   * ------------------------------------------------------------------ */

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function t(key, vars) { return I.t(state.lang, key, vars); }
  function trOf(c, lang) { return (c.translations && c.translations[lang]) || ''; }
  function setTr(c, lang, v) {
    c.translations = c.translations || {};
    if (v) c.translations[lang] = v; else delete c.translations[lang];
  }
  function cueById(id) {
    if (!state.doc) return null;
    for (var i = 0; i < state.doc.cues.length; i++) if (state.doc.cues[i].id === id) return state.doc.cues[i];
    return null;
  }
  function fmtDur(ms) {
    if (!ms) return '00:00';
    var s = Math.round(ms / 1000);
    var h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, sec = s % 60;
    return (h ? h + ':' + C.pad(m, 2) : C.pad(m, 2)) + ':' + C.pad(sec, 2);
  }
  function fmtSec(ms) { return (ms / 1000).toFixed(1) + 's'; }
  function debounce(fn, wait) {
    var timer = null;
    return function () {
      var args = arguments, self = this;
      clearTimeout(timer);
      timer = setTimeout(function () { fn.apply(self, args); }, wait);
    };
  }
  function trCount() {
    if (!state.doc) return 0;
    var n = 0, lang = state.target;
    state.doc.cues.forEach(function (c) { if (trOf(c, lang)) n++; });
    return n;
  }
  function anyTranslation() {
    if (!state.doc) return false;
    return state.doc.cues.some(function (c) { return c.translations && Object.keys(c.translations).length; });
  }
  function selectedIds() {
    return Object.keys(state.selected).filter(function (k) { return state.selected[k]; });
  }
  function pushHistory() {
    if (!state.doc) return;
    state.history.push(JSON.stringify(state.doc.cues));
    if (state.history.length > 25) state.history.shift();
  }
  function uiLangName() {
    for (var i = 0; i < I.LANGS.length; i++) if (I.LANGS[i].code === state.lang) return I.LANGS[i].short;
    return 'EN';
  }

  /* ------------------------------------------------------------------ *
   * persistence
   * ------------------------------------------------------------------ */

  var saveDoc = debounce(function () {
    touchDoc();
    persistLocal();
    AUTH.queueSync();
  }, 600);

  function persistLocal() {
    try {
      localStorage.setItem(LS_DOC, JSON.stringify({
        v: 2,
        doc: state.doc,
        fileName: state.fileName,
        target: state.target,
        tone: state.tone,
        engine: state.engine,
        plan: state.plan,
        glossary: state.glossary,
        lang: state.lang,
        theme: state.theme,
        docUpdatedAt: state.docUpdatedAt,
        glossaryUpdatedAt: state.glossaryUpdatedAt,
        uiUpdatedAt: state.uiUpdatedAt
      }));
    } catch (e) { /* storage full or blocked */ }
  }

  /* Cheap signature of the editing work — a changed signature is what counts as
     "this device edited the session", so a theme toggle never looks newer. */
  function signatureOf(doc, fileName) {
    if (!doc || !doc.cues) return '';
    var parts = [doc.format || '', fileName || ''];
    for (var i = 0; i < doc.cues.length; i++) {
      var c = doc.cues[i];
      parts.push(c.id, c.start, c.end, c.text, JSON.stringify(c.translations || {}));
    }
    return parts.join('\u0001');
  }

  function touchDoc() {
    var sig = signatureOf(state.doc, state.fileName);
    if (sig !== state.docSig) {
      state.docSig = sig;
      if (!state.applyingCloud) state.docUpdatedAt = new Date().toISOString();
    }
  }

  function loadSaved() {
    var raw;
    try { raw = localStorage.getItem(LS_DOC); } catch (e) { return false; }
    if (!raw) return false;
    try {
      var s = JSON.parse(raw);
      if (!s || !s.doc || !s.doc.cues) return false;
      state.doc = s.doc;
      state.fileName = s.fileName || '';
      state.target = s.target || state.target;
      state.tone = s.tone || 'neutral';
      state.engine = engineOf(s.engine);
      state.plan = s.plan === 'pro' ? 'pro' : 'free';
      state.glossary = Array.isArray(s.glossary) ? s.glossary : [];
      state.lang = s.lang || state.lang;
      state.theme = s.theme || state.theme;
      state.docUpdatedAt = s.docUpdatedAt || '';
      state.glossaryUpdatedAt = s.glossaryUpdatedAt || '';
      state.uiUpdatedAt = s.uiUpdatedAt || '';
      state.docSig = signatureOf(state.doc, state.fileName);
      return true;
    } catch (e) { return false; }
  }

  function loadKeys() {
    try {
      var raw = localStorage.getItem(LS_KEY);
      if (!raw) return;
      var s = JSON.parse(raw);
      state.api = { provider: s.provider || 'openai', model: s.model || 'gpt-4o-mini' };
      state.apiKey = s.key || '';
    } catch (e) { /* ignore */ }
  }

  function saveKeys() {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify({ provider: state.api.provider, model: state.api.model, key: state.apiKey }));
    } catch (e) { /* ignore */ }
  }

  /* ------------------------------------------------------------------ *
   * i18n / theme
   * ------------------------------------------------------------------ */

  function applyI18n() {
    document.documentElement.lang = state.lang;
    $$('[data-i18n]').forEach(function (n) {
      var key = n.getAttribute('data-i18n');
      var txt = t(key);
      if (n.tagName === 'INPUT' || n.tagName === 'TEXTAREA') n.placeholder = txt;
      else n.textContent = txt;
    });
    $$('[data-i18n-ph]').forEach(function (n) { n.placeholder = t(n.getAttribute('data-i18n-ph')); });
    $$('[data-i18n-aria]').forEach(function (n) { n.setAttribute('aria-label', t(n.getAttribute('data-i18n-aria'))); });
    document.title = 'CueLingo — ' + t('app.tagline');
    $('#uiLangLabel').textContent = uiLangName();
    $('#btnTranslateLabel').textContent = selectedIds().length ? t('act.translate') : t('act.translateAll');
    $('#engineNote').textContent = engineNoteText();
    $('#keyState').textContent = state.apiKey ? t('opt.keySaved') : t('opt.keyNone');
    $('#keyDot').classList.toggle('on', !!state.apiKey);
    renderPlan();
    renderQuota();
    renderAuth();
    if (authModalOpen) syncAuthModal();
  }

  function setTheme(theme, opts) {
    state.theme = theme;
    document.documentElement.setAttribute('data-theme', theme);
    try { localStorage.setItem('cuelingo.theme', theme); } catch (e) {}
    if (!opts || !opts.silent) state.uiUpdatedAt = new Date().toISOString();
    if (!opts || !opts.noSave) saveDoc();
  }

  function setLang(code, opts) {
    state.lang = code;
    try { localStorage.setItem('cuelingo.lang', code); } catch (e) {}
    if (!opts || !opts.silent) state.uiUpdatedAt = new Date().toISOString();
    applyI18n();
    renderAll();
    if (!opts || !opts.noSave) saveDoc();
  }

  /* ------------------------------------------------------------------ *
   * toast
   * ------------------------------------------------------------------ */

  function toast(msg, kind) {
    var box = $('#toasts');
    var el = document.createElement('div');
    el.className = 'toast ' + (kind || '');
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(function () {
      el.classList.add('out');
      setTimeout(function () { el.remove(); }, 220);
    }, kind === 'bad' ? 6200 : 3600);
    var sr = $('#srStatus');
    if (sr) sr.textContent = msg;
  }

  /* ------------------------------------------------------------------ *
   * modal framework
   * ------------------------------------------------------------------ */

  var modalEl = null;
  var modalOnClose = null;

  function closeModal() {
    var root = $('#modalRoot');
    if (root) root.innerHTML = '';
    modalEl = null;
    document.body.classList.remove('modal-open');
    var fn = modalOnClose;
    modalOnClose = null;
    if (fn) { try { fn(); } catch (e) {} }
  }

  function openModal(opts) {
    closeModal();
    modalOnClose = typeof opts.onClose === 'function' ? opts.onClose : null;
    var root = $('#modalRoot');
    var wrap = document.createElement('div');
    wrap.className = 'modal-overlay';
    wrap.innerHTML =
      '<div class="modal' + (opts.wide ? ' wide' : '') + '" role="dialog" aria-modal="true" aria-labelledby="modalTitle">' +
        '<div class="modal-head">' +
          '<div><h2 id="modalTitle">' + esc(opts.title || '') + '</h2>' +
          (opts.sub ? '<p>' + esc(opts.sub) + '</p>' : '') + '</div>' +
          '<button type="button" class="modal-close" aria-label="' + esc(t('common.close')) + '">✕</button>' +
        '</div>' +
        '<div class="modal-body">' + (opts.body || '') + '</div>' +
        (opts.foot ? '<div class="modal-foot">' + opts.foot + '</div>' : '') +
      '</div>';
    root.appendChild(wrap);
    modalEl = $('.modal', wrap);
    wrap.addEventListener('mousedown', function (e) { if (e.target === wrap) closeModal(); });
    $('.modal-close', wrap).addEventListener('click', closeModal);
    document.body.classList.add('modal-open');
    if (opts.onMount) opts.onMount(modalEl, wrap);
    var focusable = $('input:not([type=hidden]), textarea, select, button', modalEl);
    if (focusable) setTimeout(function () { try { focusable.focus(); } catch (e) {} }, 60);
    return modalEl;
  }

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      if (modalEl) { closeModal(); e.preventDefault(); }
      else if (document.body.classList.contains('inspector-open')) toggleInspector(false);
    }
  });

  /* ------------------------------------------------------------------ *
   * document loading
   * ------------------------------------------------------------------ */

  function setDoc(doc, name) {
    state.doc = doc;
    state.fileName = name || '';
    state.selected = {};
    state.activeId = doc.cues.length ? doc.cues[0].id : null;
    state.history = [];
    exportState.format = doc.format === 'ass' ? 'ass' : (doc.format === 'vtt' ? 'vtt' : 'srt');
    if (!doc.cues.length) toast(t('toast.parseErr'), 'bad');
    renderAll();
    saveDoc();
  }

  function guardReplace(fn) {
    if (state.doc && state.doc.cues.length && anyTranslation()) {
      confirmDialog({ title: t('src.title'), message: t('src.replace'), okLabel: t('src.load'), onOk: fn });
      return;
    }
    fn();
  }

  function loadText(text, name, hintFormat) {
    var doc;
    try { doc = C.parse(text, hintFormat); } catch (e) { doc = null; }
    if (!doc || !doc.cues.length) { toast(t('toast.parseErr'), 'bad'); return false; }
    setDoc(doc, name || 'subtitles.' + doc.format);
    toast(t('toast.loaded', { n: doc.cues.length, fmt: (doc.sourceFormat || doc.format).toUpperCase() }), 'good');
    return true;
  }

  function loadSample(key) {
    var s = C.sample(key);
    if (!s) return;
    guardReplace(function () { loadSampleNow(key, s); });
  }

  function loadSampleNow(key, s) {
    var doc = C.parse(s.text);
    state.target = s.lang === 'ko' ? 'en' : 'ko';
    $('#targetLang').value = state.target;
    setDoc(doc, s.name);
    toast(t('toast.loaded', { n: doc.cues.length, fmt: s.format.toUpperCase() }), 'good');
    switchTab('editor');
    window.setTimeout(function () { $('#editor').scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 120);
  }

  function handleFile(file) {
    if (!file) return;
    if (file.size > MAX_BYTES) { toast('5 MB max — ' + file.name, 'bad'); return; }
    var reader = new FileReader();
    reader.onload = function () {
      var text = String(reader.result || '');
      var fmt = C.detectFormat(text) || (file.name.split('.').pop() || '').toLowerCase();
      guardReplace(function () { loadText(text, file.name, fmt); });
    };
    reader.onerror = function () { toast(t('toast.parseErr'), 'bad'); };
    reader.readAsText(file, 'utf-8');
  }

  /* ------------------------------------------------------------------ *
   * rendering
   * ------------------------------------------------------------------ */

  var renderTimer = null;
  function renderAll() {
    renderRail();
    renderCues();
    renderMeta();
    renderQuota();
    renderPlan();
    renderPlayerCue();
    renderEngine();
  }

  function renderEngine() {
    $$('#engineSeg button').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.getAttribute('data-engine') === state.engine));
    });
    var cloudBtn = $('#engineSeg [data-engine="proxy"]');
    if (cloudBtn) cloudBtn.hidden = !PROXY_URL;
    $$('#toneSeg button').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.getAttribute('data-tone') === state.tone));
    });
    $('#engineNote').textContent = engineNoteText();
    $('#keyState').textContent = state.apiKey ? t('opt.keySaved') : t('opt.keyNone');
    $('#keyDot').classList.toggle('on', !!state.apiKey);
  }

  function renderRail() {
    var doc = state.doc;
    var has = !!(doc && doc.cues.length);
    $('#railFormat').textContent = has ? (doc.sourceFormat || doc.format).toUpperCase() : '—';
    $('#fileMeta').classList.toggle('show', has);
    $('#fileName').textContent = has ? (state.fileName || 'untitled') : '—';
    $('#statFormat').textContent = has ? (doc.sourceFormat || doc.format).toUpperCase() : '—';
    $('#statCues').textContent = has ? doc.cues.length : 0;
    var dur = has ? doc.cues.reduce(function (m, c) { return Math.max(m, c.end); }, 0) : 0;
    $('#statDuration').textContent = has ? fmtDur(dur) : '00:00';
    $('#statWords').textContent = has ? doc.cues.reduce(function (n, c) { return n + C.countWords(c.text); }, 0) : 0;
    $('#fmtChip').textContent = has ? (doc.sourceFormat || doc.format).toUpperCase() : '—';
  }

  function renderMeta() {
    var doc = state.doc;
    if (!doc || !doc.cues.length) {
      $('#statsLine').textContent = t('ed.stats', { cues: 0, chars: 0, cps: 0 });
      $('#qcPill').className = 'qc-pill good';
      $('#qcPillText').textContent = '0';
      $('#emptyState').classList.remove('hidden');
      $('#cueList').classList.add('hidden');
      $('#cueHead').classList.add('hidden');
      renderQC({ issues: [] });
      return;
    }
    $('#emptyState').classList.add('hidden');
    $('#cueList').classList.remove('hidden');
    $('#cueHead').classList.remove('hidden');
    var a = analyzeCurrent();
    $('#statsLine').textContent = t('ed.stats', { cues: a.stats.cues, chars: a.stats.chars, cps: a.stats.avgCps });
    var warn = a.issues.length;
    $('#qcPill').className = 'qc-pill ' + (warn ? 'warn' : 'good');
    $('#qcPillText').textContent = warn;
    $('#footStat').textContent = t('ed.selected', { n: selectedIds().length }) + (warn ? ' · ' + t('ed.issues', { n: warn }) : '');
    renderQC(a);
  }

  function analyzeCurrent() {
    var lang = state.target;
    var cues = state.doc.cues.map(function (c) {
      return { id: c.id, start: c.start, end: c.end, text: c.text, translation: trOf(c, lang) };
    });
    return C.analyze({ cues: cues });
  }

  function rowIssues(issues) {
    var map = {};
    for (var i = 0; i < issues.length; i++) {
      var it = issues[i];
      (map[it.id] = map[it.id] || []).push(it);
    }
    return map;
  }

  function issueText(it) {
    if (it.code === 'cpl') return t('qc.cpl', { line: it.line, value: it.value, max: it.max });
    if (it.code === 'lines') return t('qc.lines', { value: it.value, max: it.max });
    if (it.code === 'cps') return t('qc.cps', { value: it.value });
    if (it.code === 'short') return t('qc.short', { ms: it.value });
    if (it.code === 'empty') return t('qc.empty');
    if (it.code === 'overlap') return t('qc.overlap');
    return it.code;
  }

  var renderToken = 0;
  function renderCues() {
    var list = $('#cueList');
    var token = ++renderToken;
    var keepY = window.scrollY;
    var keepTop = list.scrollTop;
    list.innerHTML = '';
    if (!state.doc || !state.doc.cues.length) { renderMeta(); return; }
    var cues = state.doc.cues;
    var q = state.query.trim().toLowerCase();
    var issues = rowIssues(analyzeCurrent().issues);

    function makeRow(c, i) {
      var row = document.createElement('div');
      row.className = 'cue' + (state.selected[c.id] ? ' selected' : '') + (state.activeId === c.id ? ' active' : '');
      row.dataset.id = c.id;
      row.dataset.i = i;
      var is = issues[c.id] || [];
      var lvl = is.some(function (x) { return x.level === 'error'; }) ? 'bad' : (is.length ? 'warn' : '');
      var title = is.map(issueText).join(' · ');
      row.innerHTML =
        '<span class="c-check"><input type="checkbox" aria-label="cue ' + (i + 1) + '"' + (state.selected[c.id] ? ' checked' : '') + '></span>' +
        '<span class="c-idx">' + (i + 1) + '</span>' +
        '<div class="c-time">' +
          '<input class="time-input" data-field="start" value="' + esc(C.formatTime(c.start, state.doc.format)) + '" aria-label="start ' + (i + 1) + '">' +
          '<input class="time-input" data-field="end" value="' + esc(C.formatTime(c.end, state.doc.format)) + '" aria-label="end ' + (i + 1) + '">' +
          '<span class="time-dur">' + fmtSec(Math.max(0, c.end - c.start)) + '</span>' +
        '</div>' +
        '<div class="cell src">' + (c.voice ? '<span class="voice" title="' + esc(t('ed.source')) + '">' + esc(c.voice) + '</span>' : '') +
          '<textarea data-field="text" rows="1" dir="auto" spellcheck="false" placeholder="' + esc(t('ed.source')) + '">' + esc(c.text) + '</textarea></div>' +
        '<div class="cell tr"><textarea data-field="translation" rows="1" dir="auto" spellcheck="false" placeholder="' + esc(t('ed.translation')) + '">' + esc(trOf(c, state.target)) + '</textarea></div>' +
        '<span class="c-qc"><i class="qc-dot ' + lvl + '"' + (title ? ' title="' + esc(title) + '"' : '') + '></i></span>';
      if (q) {
        var hay = ((c.text || '') + ' ' + trOf(c, state.target)).toLowerCase();
        if (hay.indexOf(q) === -1) row.classList.add('hidden-row');
      }
      return row;
    }

    if (cues.length <= 240) {
      var frag = document.createDocumentFragment();
      for (var i = 0; i < cues.length; i++) frag.appendChild(makeRow(cues[i], i));
      list.appendChild(frag);
      autoSizeAll();
    } else {
      var idx = 0;
      var chunk = 160;
      (function step() {
        if (token !== renderToken) return;
        var frag = document.createDocumentFragment();
        for (var k = 0; k < chunk && idx < cues.length; k++, idx++) frag.appendChild(makeRow(cues[idx], idx));
        list.appendChild(frag);
        autoSizeAll();
        if (idx < cues.length) requestAnimationFrame(step);
      })();
    }
    // Re-rendering must not move the reader: restore both scroll positions.
    if (keepY || keepTop) {
      requestAnimationFrame(function () {
        window.scrollTo(0, keepY);
        list.scrollTop = keepTop;
      });
    }
  }

  function autoSizeAll() {
    $$('#cueList textarea').forEach(autoSize);
  }

  window.addEventListener('resize', debounce(function () { autoSizeAll(); }, 150));

  function autoSize(ta) {
    if (!ta) return;
    ta.style.height = 'auto';
    var border = ta.offsetHeight - ta.clientHeight;
    ta.style.height = Math.max(32, ta.scrollHeight + border) + 'px';
  }

  function renderQC(a) {
    var list = $('#qcList');
    var count = $('#qcCount');
    if (!list) return;
    var issues = a.issues || [];
    count.textContent = issues.length;
    count.style.display = issues.length ? '' : 'none';
    list.innerHTML = '';
    if (!issues.length) {
      var li = document.createElement('li');
      li.className = 'qc-empty';
      li.innerHTML = '<span>✓</span><span>' + esc(t('ed.noIssues')) + '</span>';
      list.appendChild(li);
      return;
    }
    var shown = issues.slice(0, 40);
    shown.forEach(function (it) {
      var cue = cueById(it.id);
      if (!cue) return;
      var i = state.doc.cues.indexOf(cue);
      var row = document.createElement('li');
      row.className = 'warn';
      row.dataset.id = it.id;
      row.innerHTML = '<span class="qnum">' + (i + 1) + '</span><span>' + esc(issueText(it)) + '</span>';
      row.addEventListener('click', function () {
        focusCue(it.id);
        if (window.innerWidth < 861) switchTab('editor');
      });
      list.appendChild(row);
    });
    if (issues.length > shown.length) {
      var more = document.createElement('li');
      more.innerHTML = '<span class="qnum">+</span><span>' + (issues.length - shown.length) + ' …</span>';
      list.appendChild(more);
    }
  }

  function focusCue(id) {
    state.activeId = id;
    var row = $('#cueList .cue[data-id="' + id + '"]');
    if (row) {
      row.scrollIntoView({ block: 'center', behavior: 'smooth' });
      var ta = $('textarea', row);
      if (ta) setTimeout(function () { ta.focus(); }, 220);
    }
    $$('#cueList .cue.active').forEach(function (r) { r.classList.remove('active'); });
    if (row) row.classList.add('active');
    renderPlayerCue();
  }

  function isPro() {
    return state.plan === 'pro' || AUTH.planIsPro();
  }

  /* Real plan (from users/{uid}/billing/status) wins over the local demo switch. */
  function planLabel() {
    if (AUTH.planIsPro()) return t('plan.badgePro');
    if (state.plan === 'pro') return t('plan.badgeDemo');
    return t('plan.badgeFree');
  }

  function renderQuota() {
    var used = Math.min(trCount(), FREE_LIMIT);
    var pro = isPro();
    var pct = pro ? 100 : (used / FREE_LIMIT) * 100;
    var text = pro ? t('plan.pro') : used + '/' + FREE_LIMIT;
    /* Cloud AI shows the server-side balance it just reported. */
    var billing = AUTH.billing();
    if (state.engine === 'proxy' && billing && billing.loaded) {
      if (billing.plan === 'pro') {
        pct = 100;
        text = t('plan.pro');
      } else if (billing.credits > 0) {
        pct = Math.min(100, billing.credits);
        text = t('plan.creditsLeft', { n: billing.credits });
      } else if (billing.freeLimit > 0 && billing.remaining != null) {
        pct = (billing.remaining / billing.freeLimit) * 100;
        text = billing.remaining + '/' + billing.freeLimit;
      }
    }
    $('#quotaFill').style.width = pct + '%';
    $('#pcQuotaFill').style.width = pct + '%';
    $('#quotaText').textContent = text;
    $('#quotaText').style.display = '';
  }

  function renderPlan() {
    var pro = isPro();
    var badge = $('#btnPlan');
    badge.classList.toggle('is-pro', pro);
    badge.setAttribute('aria-label', t('auth.planLabel') + ': ' + planLabel());
    badge.setAttribute('title', planLabel());
    $('#planBadgeText').textContent = planLabel();
    $('#pcBadge').textContent = planLabel();
    $('#pcPrice').textContent = AUTH.planIsPro() || pro ? '$9' : '$0';
    $('#pcDesc').textContent = pro ? t('plan.proD') : t('plan.freeD');
    $('#pcCta').textContent = pro ? t('plan.active') : t('plan.upgrade');
    $('#glossaryCount').textContent = state.glossary.length;
    var allowGloss = pro;
    $('#btnGlossary').classList.toggle('locked', !allowGloss);
  }

  function updateTranslationsCount() {
    renderQuota();
    renderPlan();
  }

  /* ------------------------------------------------------------------ *
   * account · cloud sync
   * ------------------------------------------------------------------ */

  var authModalOpen = false;
  var prevAuthSnap = null;

  function googleIcon() {
    return '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">' +
      '<path fill="#4285F4" d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.9h5.4a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.4Z"/>' +
      '<path fill="#34A853" d="M12 22c2.7 0 4.9-.9 6.6-2.4l-3.2-2.5c-.9.6-2 .9-3.4.9a6 6 0 0 1-5.6-4.1H3.1v2.6A10 10 0 0 0 12 22Z"/>' +
      '<path fill="#FBBC05" d="M6.4 13.9a6 6 0 0 1 0-3.8V7.5H3.1a10 10 0 0 0 0 8.9l3.3-2.5Z"/>' +
      '<path fill="#EA4335" d="M12 6c1.5 0 2.8.5 3.9 1.5l2.9-2.9A10 10 0 0 0 3.1 7.5l3.3 2.6A6 6 0 0 1 12 6Z"/></svg>';
  }

  function syncText(s) {
    return t('auth.sync.' + (s || 'off'));
  }

  function shortEmail(email) {
    var e = String(email || '');
    return e.length > 18 ? e.slice(0, 17) + '…' : e;
  }

  function badgeText(s) {
    if (s.status === 'signed-in') return t('auth.badge.signedIn');
    if (!s.configured) return t('auth.notice.setup');
    if (s.sdk === 'failed') return t('auth.notice.offline');
    return t('auth.sync.off');
  }

  function renderAuth() {
    var s = AUTH.state();
    var btn = $('#btnAuth');
    if (!btn) return;
    var signed = s.status === 'signed-in' && !!s.user;
    btn.classList.toggle('is-signed', signed);
    $('#authAvatar').textContent = signed ? (s.user.initial || '☁') : '👤';
    var label = $('#authBtnLabel');
    if (signed) {
      label.removeAttribute('data-i18n');
      label.textContent = s.user.displayName || shortEmail(s.user.email);
    } else {
      label.setAttribute('data-i18n', 'auth.signIn');
      label.textContent = t('auth.signIn');
    }
    btn.setAttribute('aria-label', signed
      ? t('auth.account') + ' — ' + (s.user.email || s.user.displayName || '')
      : t('auth.openAria'));
    var dot = $('#authSyncDot');
    dot.hidden = !(signed && s.sync !== 'off');
    dot.className = 'auth-sync ' + (s.sync || 'off');
    dot.setAttribute('title', syncText(s.sync));

    $('#authMenuAvatar').textContent = signed ? (s.user.initial || '☁') : '☁';
    $('#authMenuName').textContent = signed ? (s.user.displayName || s.user.email || '—') : '—';
    var mail = $('#authMenuMail');
    mail.textContent = signed && s.user.displayName ? (s.user.email || '') : '';
    mail.hidden = !mail.textContent;
    $('#authMenuPlan').textContent = planLabel();
    $('#authMenuPlan').classList.toggle('is-pro', isPro());
    $('#authMenuCredits').textContent = s.billing && s.billing.loaded ? String(s.billing.credits) : '—';
    $('#authMenuSync').textContent = syncText(s.sync);
    $('#authSyncNow').disabled = !signed || s.busy;
    $('#authSignOut').disabled = !signed;
  }

  function authModalBody(s) {
    var disabled = (!s.ready || s.busy) ? ' disabled' : '';
    var notice = '';
    if (!s.configured) {
      notice = '<div class="auth-notice" id="authNotice"><strong>' + esc(t('auth.notice.setup')) + '</strong>' +
        '<span>' + esc(t('auth.notice.setupHint')) + '</span></div>';
    } else if (s.sdk === 'failed') {
      notice = '<div class="auth-notice warn" id="authNotice"><strong>' + esc(t('auth.notice.offline')) + '</strong>' +
        '<span>' + esc(t('auth.notice.offlineHint')) + '</span></div>';
    }
    return '<div class="auth-badge-row"><span class="auth-badge ' + (s.configured ? 'off' : 'setup') + '" id="authBadge">' +
        esc(badgeText(s)) + '</span></div>' +
      notice +
      '<button type="button" class="auth-google" id="btnGoogle"' + disabled + '>' + googleIcon() +
        '<span id="authGoogleLabel">' + esc(t('auth.google')) + '</span></button>' +
      '<div class="auth-divider"><span>' + esc(t('auth.or')) + '</span></div>' +
      '<div class="auth-form">' +
        '<label class="form-row"><span>' + esc(t('auth.email')) + '</span>' +
          '<input class="input" id="authEmail" type="email" inputmode="email" autocomplete="email" spellcheck="false" placeholder="you@example.com"' + disabled + '></label>' +
        '<label class="form-row"><span>' + esc(t('auth.password')) + '</span>' +
          '<input class="input" id="authPassword" type="password" autocomplete="current-password" placeholder="••••••••"' + disabled + '></label>' +
        '<div class="auth-error" id="authError" role="alert" hidden></div>' +
        '<button type="button" class="btn primary wide" id="btnEmailAuth"' + disabled + '>' +
          esc(t(s.mode === 'signup' ? 'auth.signUp' : 'auth.signInEmail')) + '</button>' +
      '</div>' +
      '<div class="auth-links">' +
        '<button type="button" class="link-btn" id="btnAuthMode"' + disabled + '>' +
          esc(t(s.mode === 'signup' ? 'auth.toSignIn' : 'auth.toSignUp')) + '</button>' +
        '<button type="button" class="link-btn" id="btnForgot"' + disabled + '>' + esc(t('auth.forgot')) + '</button>' +
      '</div>' +
      '<p class="auth-foot-note">' + esc(t('auth.guestNote')) + '</p>';
  }

  function syncAuthModal() {
    if (!authModalOpen) return;
    var m = $('.modal');
    if (!m) return;
    var s = AUTH.state();
    var disabled = !s.ready || s.busy;
    ['#btnGoogle', '#authEmail', '#authPassword', '#btnEmailAuth', '#btnAuthMode', '#btnForgot'].forEach(function (sel) {
      var n = $(sel, m);
      if (n) n.disabled = disabled;
    });
    var badge = $('#authBadge', m);
    if (badge) { badge.className = 'auth-badge ' + (s.configured ? 'off' : 'setup'); badge.textContent = badgeText(s); }
    var note = $('#authNotice', m);
    if (note) {
      note.hidden = !!s.configured && s.sdk !== 'failed';
      note.className = 'auth-notice' + (s.configured ? ' warn' : '');
    }
    var g = $('#authGoogleLabel', m); if (g) g.textContent = t('auth.google');
    var b = $('#btnEmailAuth', m); if (b) b.textContent = t(s.mode === 'signup' ? 'auth.signUp' : 'auth.signInEmail');
    var md = $('#btnAuthMode', m); if (md) md.textContent = t(s.mode === 'signup' ? 'auth.toSignIn' : 'auth.toSignUp');
    var pw = $('#authPassword', m);
    if (pw) pw.setAttribute('autocomplete', s.mode === 'signup' ? 'new-password' : 'current-password');
    var box = $('#authError', m);
    if (box) { box.hidden = !s.error; box.textContent = s.error ? t(s.error) : ''; }
  }

  function mountAuth(m) {
    var emailEl = $('#authEmail', m);
    var passEl = $('#authPassword', m);
    function submit() {
      if (!AUTH.isConfigured()) { AUTH.setError('auth.err.setup'); return; }
      AUTH.submitEmail(emailEl ? emailEl.value : '', passEl ? passEl.value : '');
    }
    $('#btnGoogle', m).addEventListener('click', function () { AUTH.signInGoogle(); });
    $('#btnEmailAuth', m).addEventListener('click', submit);
    [emailEl, passEl].forEach(function (n) {
      if (!n) return;
      n.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); submit(); }
      });
    });
    $('#btnAuthMode', m).addEventListener('click', function () {
      AUTH.setMode(AUTH.state().mode === 'signup' ? 'signin' : 'signup');
    });
    $('#btnForgot', m).addEventListener('click', function () {
      var addr = String((emailEl && emailEl.value) || '').trim();
      if (!AUTH.emailValid(addr)) { AUTH.setError('auth.err.email'); return; }
      AUTH.resetPassword(addr).then(function (ok) {
        if (ok) toast(t('auth.toast.resetSent'), 'good');
      });
    });
    $('#authCloseBtn', m).addEventListener('click', closeModal);
    syncAuthModal();
  }

  function openAuth() {
    authModalOpen = true;
    AUTH.setError('');
    openModal({
      title: t('auth.title'),
      sub: t('auth.sub'),
      body: authModalBody(AUTH.state()),
      foot: '<button class="btn ghost" id="authCloseBtn">' + esc(t('common.close')) + '</button>',
      onMount: mountAuth,
      onClose: function () { authModalOpen = false; }
    });
    AUTH.init();
  }

  function toggleAuthMenu(force) {
    var menu = $('#authMenu');
    var open = typeof force === 'boolean' ? force : menu.hasAttribute('hidden');
    if (open) menu.removeAttribute('hidden'); else menu.setAttribute('hidden', '');
    $('#btnAuth').setAttribute('aria-expanded', String(open));
  }

  function onAuthChange(s) {
    var prev = prevAuthSnap;
    prevAuthSnap = s;
    renderAuth();
    renderPlan();
    renderQuota();
    if (authModalOpen) syncAuthModal();
    if (!prev) return;
    if (prev.status !== s.status) {
      if (s.status === 'signed-in') {
        if (authModalOpen) { authModalOpen = false; closeModal(); }
        toast(t('auth.toast.signedIn'), 'good');
      } else if (prev.status === 'signed-in') {
        toast(t('auth.toast.signedOut'), 'warn');
      }
    }
    if (s.sync === 'error' && prev.sync !== 'error') toast(t('auth.toast.syncError'), 'bad');
  }

  function manualSync() {
    if (!AUTH.isSignedIn()) return;
    AUTH.syncNow(true).then(function (ok) {
      toast(t(ok ? 'auth.toast.synced' : 'auth.toast.syncError'), ok ? 'good' : 'bad');
    });
  }

  /* ---- what the account stores: workspace state only (never the plan) ---- */

  function readLocal() {
    return {
      glossary: { terms: state.glossary || [], updatedAt: state.glossaryUpdatedAt || '' },
      session: state.doc ? {
        doc: state.doc,
        fileName: state.fileName,
        target: state.target,
        tone: state.tone,
        engine: state.engine,
        updatedAt: state.docUpdatedAt || ''
      } : null,
      ui: { lang: state.lang, theme: state.theme, updatedAt: state.uiUpdatedAt || '' }
    };
  }

  function applyCloud(merged, meta) {
    state.applyingCloud = true;
    try {
      var ui = merged && merged.ui;
      if (ui) {
        if (ui.theme && ui.theme !== state.theme) setTheme(ui.theme, { silent: true, noSave: true });
        if (ui.lang && ui.lang !== state.lang && I.LANGS.some(function (l) { return l.code === ui.lang; })) {
          setLang(ui.lang, { silent: true, noSave: true });
        }
        if (ui.updatedAt) state.uiUpdatedAt = ui.updatedAt;
      }
      var g = merged && merged.glossary;
      if (g && g.terms) {
        state.glossary = g.terms;
        if (g.updatedAt) state.glossaryUpdatedAt = g.updatedAt;
      }
      var s = merged && merged.session;
      if (s && s.doc) {
        var incoming = signatureOf(s.doc, s.fileName);
        if (incoming !== signatureOf(state.doc, state.fileName)) {
          state.doc = s.doc;
          state.fileName = s.fileName || '';
          state.target = s.target || state.target;
          state.tone = s.tone || state.tone;
          state.engine = engineOf(s.engine);
          state.selected = {};
          state.activeId = s.doc.cues && s.doc.cues.length ? s.doc.cues[0].id : null;
          state.history = [];
          state.docSig = incoming;
        }
        state.docUpdatedAt = s.updatedAt || state.docUpdatedAt;
      }
      renderAll();
      persistLocal();
      if (meta && meta.cloud && !meta.manual) {
        toast(t('auth.toast.merged', {
          cues: state.doc ? state.doc.cues.length : 0,
          terms: state.glossary.length
        }), 'good');
      }
    } finally {
      state.applyingCloud = false;
    }
  }

  /* ------------------------------------------------------------------ *
   * editing
   * ------------------------------------------------------------------ */

  var scheduleQC = debounce(function () {
    var a = analyzeCurrent();
    var issues = rowIssues(a.issues);
    var warnRows = 0;
    $$('#cueList .cue').forEach(function (row) {
      var is = issues[row.dataset.id] || [];
      var dot = $('.qc-dot', row);
      if (!dot) return;
      var lvl = is.length ? 'warn' : '';
      dot.className = 'qc-dot ' + lvl;
      dot.title = is.map(issueText).join(' · ');
    });
    $('#statsLine').textContent = t('ed.stats', { cues: a.stats.cues, chars: a.stats.chars, cps: a.stats.avgCps });
    $('#qcPill').className = 'qc-pill ' + (a.issues.length ? 'warn' : 'good');
    $('#qcPillText').textContent = a.issues.length;
    $('#footStat').textContent = t('ed.selected', { n: selectedIds().length }) + (a.issues.length ? ' · ' + t('ed.issues', { n: a.issues.length }) : '');
    renderQC(a);
    renderPlayerCue();
  }, 220);

  function onCueInput(e) {
    var ta = e.target;
    if (!ta || ta.tagName !== 'TEXTAREA') return;
    var row = ta.closest('.cue');
    if (!row) return;
    var cue = cueById(row.dataset.id);
    if (!cue) return;
    var field = ta.getAttribute('data-field');
    if (field === 'translation') {
      setTr(cue, state.target, ta.value);
      updateTranslationsCount();
    } else {
      cue.text = ta.value;
      if (state.engine === 'demo') { /* nothing */ }
    }
    autoSize(ta);
    scheduleQC();
    saveDoc();
  }

  function onTimeChange(e) {
    var input = e.target;
    if (!input || !input.classList.contains('time-input')) return;
    var row = input.closest('.cue');
    var cue = cueById(row && row.dataset.id);
    if (!cue) return;
    var ms = C.parseTime(input.value);
    if (ms == null) {
      input.classList.add('invalid');
      toast(t('toast.invalidTime'), 'bad');
      return;
    }
    var field = input.getAttribute('data-field');
    pushHistory();
    if (field === 'start') {
      cue.start = ms;
      if (cue.end <= cue.start) cue.end = cue.start + 1000;
    } else {
      cue.end = Math.max(ms, cue.start + 1);
    }
    input.classList.remove('invalid');
    input.value = C.formatTime(cue[field], state.doc.format);
    row.querySelector('.time-dur').textContent = fmtSec(Math.max(0, cue.end - cue.start));
    scheduleQC();
    saveDoc();
  }

  function onCueClick(e) {
    var row = e.target.closest('.cue');
    if (!row) return;
    state.activeId = row.dataset.id;
    $$('#cueList .cue.active').forEach(function (r) { r.classList.remove('active'); });
    row.classList.add('active');
    renderPlayerCue();
    if (e.target.matches('input[type=checkbox]')) {
      state.selected[row.dataset.id] = e.target.checked;
      row.classList.toggle('selected', e.target.checked);
      updateSelInfo();
    }
  }

  function updateSelInfo() {
    var n = selectedIds().length;
    var info = $('#selInfo');
    info.textContent = t('ed.selected', { n: n });
    info.classList.toggle('hidden', !n);
    $('#btnTranslateLabel').textContent = n ? t('act.translate') : t('act.translateAll');
    $('#footStat').textContent = t('ed.selected', { n: n });
  }

  function toggleSelectAll(checked) {
    state.selected = {};
    state.doc.cues.forEach(function (c) { if (checked) state.selected[c.id] = true; });
    $$('#cueList .cue').forEach(function (row) {
      row.classList.toggle('selected', checked);
      var cb = row.querySelector('input[type=checkbox]');
      if (cb) cb.checked = checked;
    });
    updateSelInfo();
  }

  function addCue() {
    if (!state.doc) return;
    pushHistory();
    var cues = state.doc.cues;
    var last = cues[cues.length - 1];
    var start = last ? last.end + 100 : 0;
    var cue = { id: C.uid(), index: cues.length + 1, start: start, end: start + 2000, text: '', translations: {} };
    cues.push(cue);
    state.activeId = cue.id;
    renderCues(); renderMeta(); renderRail(); saveDoc();
    focusCue(cue.id);
  }

  function deleteCues() {
    if (!state.doc) return;
    var ids = selectedIds();
    if (!ids.length && state.activeId) ids = [state.activeId];
    if (!ids.length) { toast(t('toast.needSel'), 'warn'); return; }
    pushHistory();
    var set = {};
    ids.forEach(function (i) { set[i] = true; });
    state.doc.cues = state.doc.cues.filter(function (c) { return !set[c.id]; });
    state.selected = {};
    renderAll();
    saveDoc();
  }

  function undo() {
    if (!state.history.length) return;
    var prev = JSON.parse(state.history.pop());
    state.doc.cues = prev;
    renderAll();
    saveDoc();
  }

  /* ------------------------------------------------------------------ *
   * translation
   * ------------------------------------------------------------------ */

  function translationTargets() {
    var ids = selectedIds();
    var cues = state.doc.cues;
    if (ids.length) {
      var set = {};
      ids.forEach(function (i) { set[i] = true; });
      cues = cues.filter(function (c) { return set[c.id]; });
    }
    return cues.filter(function (c) { return !trOf(c, state.target); });
  }

  function setBusy(busy) {
    state.translating = busy;
    $('#btnTranslate').disabled = busy;
    $('#btnStop').classList.toggle('hidden', !busy);
    $('#btnTranslateLabel').textContent = busy ? t('act.translate') + '…' : t('act.translateAll');
  }

  function applyResults(results) {
    var applied = 0;
    results.forEach(function (r) {
      var cue = cueById(r.id);
      if (!cue || !r.text) return;
      setTr(cue, state.target, r.text);
      applied++;
    });
    renderCues(); renderMeta(); renderQuota(); saveDoc();
    return applied;
  }

  function translate() {
    if (!state.doc || !state.doc.cues.length) { toast(t('ed.empty'), 'warn'); return; }
    if (state.translating) return;
    var targets = translationTargets();
    if (!targets.length) {
      // everything translated: re-translate all (or selected) instead
      targets = selectedIds().length
        ? state.doc.cues.filter(function (c) { return state.selected[c.id]; })
        : state.doc.cues.slice();
      if (!targets.length) { toast(t('toast.needSel'), 'warn'); return; }
    }

    if (state.engine === 'proxy') { translateProxy(targets); return; }

    var pro = isPro();
    if (!pro) {
      var allowed = Math.max(0, FREE_LIMIT - trCount());
      if (allowed === 0) {
        toast(t('plan.quotaFull'), 'warn');
        openPricing();
        return;
      }
      if (targets.length > allowed) {
        targets = targets.slice(0, allowed);
        toast(t('toast.quota', { n: FREE_LIMIT }), 'warn');
      }
    }

    pushHistory();
    setBusy(true);

    if (state.engine === 'api' && !state.apiKey) {
      setBusy(false);
      toast(t('toast.needKey'), 'warn');
      openKeys();
      return;
    }
    if (state.engine === 'demo') {
      setTimeout(function () {
        var res = C.demoTranslate(targets, state.target, { glossary: pro ? state.glossary : [] });
        var applied = applyResults(res.results.filter(function (r) { return r.matched; }));
        setBusy(false);
        if (applied < res.total) toast(t('toast.demoPartial', { n: applied, total: res.total }), 'warn');
        else toast(t('toast.translated', { n: applied }), 'good');
      }, 220);
      return;
    }

    runApi(targets).then(function (n) {
      setBusy(false);
      toast(t('toast.translated', { n: n }), 'good');
    }).catch(function (err) {
      setBusy(false);
      if (err && err.name === 'AbortError') { toast(t('toast.stopped'), 'warn'); return; }
      toast(t('toast.apiErr', { msg: (err && err.message) || 'unknown' }), 'bad');
    });
  }

  /* ------------------------------------------------------------------ *
   * Cloud AI (server) — worker/src/index.js
   * ------------------------------------------------------------------ */

  function translateProxy(targets) {
    if (!PROXY_URL) {
      toast(t('toast.cloudOff'), 'warn');
      state.engine = 'demo';
      renderEngine(); saveDoc();
      return;
    }
    if (!AUTH.isSignedIn()) {
      toast(t('toast.signInForCloud'), 'warn');
      openAuth();
      return;
    }
    pushHistory();
    setBusy(true);
    runProxy(targets).then(function (n) {
      setBusy(false);
      renderPlan(); renderQuota(); renderAuth();
      toast(t('toast.translated', { n: n }), 'good');
    }).catch(function (err) {
      setBusy(false);
      renderPlan(); renderQuota(); renderAuth();
      if (err && err.name === 'AbortError') { toast(t('toast.stopped'), 'warn'); return; }
      if (err && err.status === 401) { toast(t('toast.signInForCloud'), 'warn'); openAuth(); return; }
      if (err && err.status === 402) { toast(t('toast.outOfCredits'), 'warn'); openPricing(); return; }
      if (err && err.status === 429) { toast(t('toast.rateLimited'), 'warn'); return; }
      toast(t('toast.cloudErr', { msg: (err && err.message) || 'unknown' }), 'bad');
    });
  }

  function proxyBody(items) {
    return {
      cues: items.map(function (c, i) {
        return { i: i + 1, id: c.id, start: c.start, end: c.end, text: c.text, voice: c.voice || '' };
      }),
      targetLang: state.target,
      tone: state.tone,
      glossary: isPro() ? state.glossary : []
    };
  }

  function proxyRequest(slice) {
    var signal = state.abort ? state.abort.signal : undefined;
    return AUTH.getIdToken().then(function (token) {
      if (!token) {
        var e = new Error('Sign in again to use Cloud AI');
        e.status = 401;
        throw e;
      }
      return fetch(PROXY_URL + '/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify(proxyBody(slice)),
        signal: signal
      });
    }).then(readProxyResponse);
  }

  function readProxyResponse(res) {
    return res.text().then(function (txt) {
      var json = null;
      try { json = txt ? JSON.parse(txt) : null; } catch (e) { json = null; }
      if (!res.ok) {
        var msg = (json && json.error && (json.error.message || json.error.code)) || ('HTTP ' + res.status);
        var err = new Error(String(msg).slice(0, 160));
        err.status = res.status;
        err.code = json && json.error && json.error.code;
        throw err;
      }
      if (!json) throw new Error('invalid JSON from the proxy');
      return json;
    });
  }

  function applyProxyResults(slice, translations) {
    var list = translations || [];
    var byIndex = {};
    var byId = {};
    list.forEach(function (item) {
      if (item == null) return;
      if (item.i != null) byIndex[Number(item.i)] = item;
      if (item.id) byId[item.id] = item;
    });
    var results = [];
    for (var k = 0; k < slice.length; k++) {
      var hit = byIndex[k + 1] || byId[slice[k].id];
      if (hit && hit.text) results.push({ id: slice[k].id, text: hit.text });
    }
    return applyResults(results);
  }

  function runProxy(items) {
    var total = 0;
    var i = 0;
    state.abort = window.AbortController ? new AbortController() : null;

    function next() {
      if (i >= items.length) return Promise.resolve(total);
      var slice = items.slice(i, i + PROXY_CHUNK);
      i += PROXY_CHUNK;
      return proxyRequest(slice).then(function (res) {
        var applied = applyProxyResults(slice, res.translations);
        if (res.billing) AUTH.setBilling(res.billing);
        total += applied;
        setBusy(true);
        $('#btnTranslateLabel').textContent = Math.min(i, items.length) + '/' + items.length;
        return next();
      });
    }

    return next().then(function (n) {
      state.abort = null;
      return n;
    }, function (e) {
      state.abort = null;
      throw e;
    });
  }

  function apiRequest(items, target) {
    var p = state.api;
    var pr = C.buildPrompt(items.map(function (c) { return { text: c.text, voice: c.voice }; }), target, {
      tone: state.tone,
      glossary: isPro() ? state.glossary : []
    });
    var signal = state.abort ? state.abort.signal : undefined;

    if (p.provider === 'gemini') {
      var url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(p.model) + ':generateContent?key=' + encodeURIComponent(state.apiKey);
      var body = {
        systemInstruction: { parts: [{ text: pr.system }] },
        contents: [{ role: 'user', parts: [{ text: pr.user }] }],
        generationConfig: { temperature: 0.2, responseMimeType: 'application/json' }
      };
      return fetch(url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body), signal: signal
      }).then(readJson).then(function (j) {
        var parts = j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts;
        if (!parts) throw new Error((j.error && j.error.message) || 'empty response');
        return parts.map(function (x) { return x.text || ''; }).join('');
      });
    }

    var oaBody = {
      model: p.model,
      temperature: 0.2,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: pr.system },
        { role: 'user', content: pr.user }
      ]
    };
    return fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + state.apiKey },
      body: JSON.stringify(oaBody), signal: signal
    }).then(readJson).then(function (j) {
      var msg = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
      if (!msg) throw new Error((j.error && j.error.message) || 'empty response');
      return msg;
    });
  }

  function readJson(res) {
    return res.text().then(function (txt) {
      var json = null;
      try { json = JSON.parse(txt); } catch (e) { json = null; }
      if (!res.ok) {
        var msg = (json && json.error && (json.error.message || json.error)) || ('HTTP ' + res.status);
        throw new Error(String(msg).slice(0, 160));
      }
      if (!json) throw new Error('invalid JSON');
      return json;
    });
  }

  function runApi(items) {
    var chunk = 30;
    var total = 0;
    var i = 0;
    state.abort = window.AbortController ? new AbortController() : null;

    function next() {
      if (i >= items.length) return Promise.resolve(total);
      var slice = items.slice(i, i + chunk);
      var offset = i;
      i += chunk;
      return apiRequest(slice, state.target).then(function (content) {
        var parsed = C.parseTranslations(content, slice.length);
        if (!parsed || !parsed.length) throw new Error('Unparsable translation response');
        var results = [];
        for (var k = 0; k < slice.length; k++) {
          var hit = null;
          for (var m = 0; m < parsed.length; m++) if (Number(parsed[m].i) === k + 1) { hit = parsed[m]; break; }
          if (!hit && parsed[k]) hit = parsed[k];
          if (hit && hit.t) results.push({ id: slice[k].id, text: hit.t });
        }
        total += applyResults(results);
        setBusy(true);
        $('#btnTranslateLabel').textContent = Math.min(offset + slice.length, items.length) + '/' + items.length;
        return next();
      });
    }
    return next().then(function (n) {
      state.abort = null;
      return n;
    }, function (e) {
      state.abort = null;
      throw e;
    });
  }

  function stopTranslation() {
    if (state.abort) { state.abort.abort(); state.abort = null; }
    setBusy(false);
  }

  /* ------------------------------------------------------------------ *
   * playback preview
   * ------------------------------------------------------------------ */

  var player = { playing: false, t: 0, raf: null, last: 0 };

  function docDuration() {
    if (!state.doc || !state.doc.cues.length) return 0;
    return state.doc.cues.reduce(function (m, c) { return Math.max(m, c.end); }, 0);
  }

  function cueAt(ms) {
    if (!state.doc) return null;
    var active = null;
    for (var i = 0; i < state.doc.cues.length; i++) {
      var c = state.doc.cues[i];
      if (c.start <= ms && ms < c.end) { active = c; break; }
    }
    return active;
  }

  function renderPlayerCue() {
    var box = $('#psCue');
    if (!box) return;
    var cue = (player.t != null && player.playing) ? cueAt(player.t) : (state.activeId ? cueById(state.activeId) : null);
    if (!cue) {
      var first = state.doc && state.doc.cues[0];
      cue = first || null;
    }
    if (!cue) {
      box.innerHTML = '<span class="ps-empty">' + esc(t('prev.hint')) + '</span>';
      return;
    }
    var tr = trOf(cue, state.target);
    box.innerHTML = '<div class="ps-src">' + esc(cue.text || '') + '</div>' +
      (tr ? '<div class="ps-tr">' + esc(tr) + '</div>' : '');
    $('#playerTime').textContent = C.formatTime(player.t || 0, 'srt');
  }

  function tick(now) {
    if (!player.playing) return;
    var dt = player.last ? now - player.last : 16;
    player.last = now;
    player.t += dt;
    var dur = docDuration();
    if (player.t >= dur) { player.t = dur; stopPlaying(); }
    $('#playerTime').textContent = C.formatTime(player.t, 'srt');
    $('#playerSeek').value = dur ? String(Math.round((player.t / dur) * 1000)) : '0';
    var cue = cueAt(player.t);
    var box = $('#psCue');
    if (cue && box) {
      var tr = trOf(cue, state.target);
      box.innerHTML = '<div class="ps-src">' + esc(cue.text || '') + '</div>' + (tr ? '<div class="ps-tr">' + esc(tr) + '</div>' : '');
    } else if (box && !cue) {
      box.innerHTML = '<span class="ps-empty">' + esc(t('prev.hint')) + '</span>';
    }
    player.raf = requestAnimationFrame(tick);
  }

  function startPlaying() {
    if (!state.doc || !state.doc.cues.length) return;
    if (player.t >= docDuration()) player.t = 0;
    player.playing = true;
    player.last = 0;
    $('#btnPlay .i-play').setAttribute('hidden', '');
    $('#btnPlay .i-pause').removeAttribute('hidden');
    player.raf = requestAnimationFrame(tick);
  }

  function stopPlaying() {
    player.playing = false;
    if (player.raf) cancelAnimationFrame(player.raf);
    $('#btnPlay .i-play').removeAttribute('hidden');
    $('#btnPlay .i-pause').setAttribute('hidden', '');
  }

  /* ------------------------------------------------------------------ *
   * modals — export
   * ------------------------------------------------------------------ */

  var exportState = { format: 'srt', mode: 'translated', order: 'top', italic: true, batch: {} };

  function exportName(format) {
    var base = (state.fileName || 'subtitles').replace(/\.(srt|vtt|ass|ssa|sbv)$/i, '');
    return base + '.' + state.target + '.' + format;
  }

  function buildPreview() {
    if (!state.doc) return '';
    var lang = state.target;
    var cues = state.doc.cues.map(function (c) {
      return Object.assign({}, c, { translation: trOf(c, lang) });
    });
    var text = C.buildExport({ format: state.doc.format, cues: cues, meta: state.doc.meta }, {
      format: exportState.format, mode: exportState.mode, order: exportState.order, italic: exportState.italic
    });
    if (exportState.format === 'ass') {
      var lines = text.split('\n');
      var first = 0;
      for (var i = 0; i < lines.length; i++) { if (lines[i].indexOf('Dialogue:') === 0) { first = i; break; } }
      var head = lines.slice(0, first).filter(function (l) { return l.trim() !== ''; }).slice(0, 2).join('\n');
      return head + '\n  …\n' + lines.slice(first, first + 3).join('\n');
    }
    return text.split('\n\n').slice(0, 4).join('\n\n');
  }

  function openExport() {
    if (!state.doc || !state.doc.cues.length) { toast(t('ed.empty'), 'warn'); return; }
    var pro = isPro();
    var hasTr = trCount() > 0;
    if (!hasTr) exportState.mode = 'source';
    var un = state.doc.cues.filter(function (c) { return !trOf(c, state.target); }).length;

    var body =
      '<div class="form-row"><label>' + esc(t('export.format')) + '</label>' +
        '<div class="seg-wide" id="expFormat">' +
          ['srt', 'vtt', 'ass'].map(function (f) {
            return '<button type="button" class="opt" data-format="' + f + '" aria-pressed="' + (f === exportState.format) + '"><strong>' + f.toUpperCase() + '</strong><em>' + f + '</em></button>';
          }).join('') +
        '</div></div>' +
      '<div class="form-row"><label>' + esc(t('export.mode')) + '</label>' +
        '<div class="seg-wide" id="expMode">' +
          '<button type="button" class="opt" data-mode="translated" aria-pressed="' + (exportState.mode === 'translated') + '"><strong>' + esc(t('ed.translation')) + '</strong><em>' + esc(C.langLabel(state.target)) + '</em></button>' +
          '<button type="button" class="opt" data-mode="bilingual" aria-pressed="' + (exportState.mode === 'bilingual') + '"><strong>' + esc(t('export.bilingual')) + (pro ? '' : ' 🔒') + '</strong><em>source + ' + esc(state.target) + '</em></button>' +
        '</div>' +
        (pro ? '' : '<p class="hint-text">' + esc(t('export.proOnly')) + '</p>') +
      '</div>' +
      '<div class="form-row" id="expOrderRow"><label>' + esc(t('export.order')) + '</label>' +
        '<div class="seg-wide">' +
          '<button type="button" class="opt" data-order="top" aria-pressed="' + (exportState.order === 'top') + '"><strong>' + esc(t('export.top')) + '</strong><em>source / translation</em></button>' +
          '<button type="button" class="opt" data-order="bottom" aria-pressed="' + (exportState.order === 'bottom') + '"><strong>' + esc(t('export.bottom')) + '</strong><em>translation / source</em></button>' +
        '</div>' +
        '<label class="check-row" style="margin-top:6px"><input type="checkbox" id="expItalic"' + (exportState.italic ? ' checked' : '') + '>' + esc(t('export.italic')) + '</label>' +
      '</div>' +
      '<div class="form-row"><label>' + esc(t('export.name')) + '</label>' +
        '<input class="input" id="expName" value="' + esc(exportName(exportState.format)) + '"></div>' +
      '<div class="form-row"><label>' + esc(t('prev.title')) + '</label>' +
        '<pre class="textarea" id="expPreview" style="overflow:auto;white-space:pre-wrap">' + esc(buildPreview()) + '</pre>' +
        (un ? '<p class="hint-text">' + esc(t('toast.noTrans', { n: un })) + '</p>' : '') +
      '</div>' +
      (pro ? buildBatchSection() : '');

    var foot =
      '<button type="button" class="btn ghost" id="expCopy">' + esc(t('export.copy')) + '</button>' +
      '<button type="button" class="btn primary" id="expDownload">' + esc(t('export.download')) + '</button>';

    openModal({
      title: t('export.title'), sub: state.fileName + ' · ' + state.doc.cues.length + ' ' + t('src.cues').toLowerCase(),
      body: body, foot: foot, wide: true,
      onMount: function (m) {
        function refresh() {
          var pre = $('#expPreview', m);
          if (pre) pre.textContent = buildPreview();
          var name = $('#expName', m);
          if (name) name.value = exportName(exportState.format);
          $$('#expFormat .opt', m).forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.format === exportState.format)); });
          $$('#expMode .opt', m).forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.mode === exportState.mode)); });
          $$('#expOrderRow .opt', m).forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.order === exportState.order)); });
          var orow = $('#expOrderRow', m);
          if (orow) orow.style.display = exportState.mode === 'bilingual' ? '' : 'none';
        }
        m.addEventListener('click', function (e) {
          var f = e.target.closest('[data-format]');
          if (f) { exportState.format = f.dataset.format; refresh(); return; }
          var md = e.target.closest('[data-mode]');
          if (md) {
            if (md.dataset.mode === 'bilingual' && !isPro()) { openPricing(); return; }
            exportState.mode = md.dataset.mode; refresh(); return;
          }
          var or = e.target.closest('[data-order]');
          if (or) { exportState.order = or.dataset.order; refresh(); return; }
        });
        var it = $('#expItalic', m);
        if (it) it.addEventListener('change', function () { exportState.italic = it.checked; refresh(); });
        $('#expCopy', m).addEventListener('click', function () {
          copyText(buildFullExport()).then(function () { toast(t('toast.copied'), 'good'); });
        });
        $('#expDownload', m).addEventListener('click', function () {
          var name = ($('#expName', m).value || exportName(exportState.format)).replace(/[\\/:*?"<>|]/g, '_');
          download(name, buildFullExport());
          toast(t('toast.exported', { name: name }), 'good');
        });
        var batchBtn = $('#expZip', m);
        if (batchBtn) batchBtn.addEventListener('click', function () { batchExport(); });
        refresh();
      }
    });
  }

  function buildFullExport() {
    var lang = state.target;
    var cues = state.doc.cues.map(function (c) {
      return Object.assign({}, c, { translation: trOf(c, lang) });
    });
    return C.buildExport({ format: state.doc.format, cues: cues, meta: state.doc.meta }, {
      format: exportState.format, mode: exportState.mode, order: exportState.order, italic: exportState.italic
    });
  }

  function buildBatchSection() {
    var langs = [];
    (state.doc ? state.doc.cues : []).forEach(function (c) {
      Object.keys(c.translations || {}).forEach(function (l) { if (langs.indexOf(l) === -1) langs.push(l); });
    });
    if (!langs.length) return '';
    return '<div class="form-row"><label>' + esc(t('export.batch')) + '</label>' +
      '<div class="gloss-list">' + langs.map(function (l) {
        var n = state.doc.cues.filter(function (c) { return trOf(c, l); }).length;
        return '<label class="check-row"><input type="checkbox" data-batch="' + esc(l) + '"' + (exportState.batch[l] !== false ? ' checked' : '') + '>' +
          esc(C.langLabel(l)) + ' <em style="font-style:normal;color:var(--dim);font-family:var(--mono)">' + n + '/' + state.doc.cues.length + '</em></label>';
      }).join('') + '</div>' +
      '<button type="button" class="btn wide sm" id="expZip">' + esc(t('export.zip')) + '</button></div>';
  }

  function batchExport() {
    var boxes = $$('#modalRoot [data-batch]');
    var files = [];
    boxes.forEach(function (b) {
      if (!b.checked) return;
      var l = b.dataset.batch;
      var cues = state.doc.cues.map(function (c) { return Object.assign({}, c, { translation: trOf(c, l) }); });
      var text = C.buildExport({ format: state.doc.format, cues: cues, meta: state.doc.meta }, {
        format: exportState.format, mode: exportState.mode, order: exportState.order, italic: exportState.italic
      });
      var base = (state.fileName || 'subtitles').replace(/\.(srt|vtt|ass|ssa|sbv)$/i, '');
      files.push({ name: base + '.' + l + '.' + exportState.format, data: text });
    });
    if (!files.length) { toast(t('toast.needSel'), 'warn'); return; }
    var bytes = C.makeZip(files);
    var blob = new Blob([new Uint8Array(bytes)], { type: 'application/zip' });
    downloadBlob((state.fileName || 'subtitles').replace(/\.(srt|vtt|ass|ssa|sbv)$/i, '') + '.' + exportState.format + '.zip', blob);
    toast(t('toast.exported', { name: 'ZIP · ' + files.length }), 'good');
  }

  function download(name, text) {
    var blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    downloadBlob(name, blob);
  }

  function downloadBlob(name, blob) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1200);
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text);
    return new Promise(function (resolve, reject) {
      try {
        var ta = document.createElement('textarea');
        ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        document.execCommand('copy'); ta.remove(); resolve();
      } catch (e) { reject(e); }
    });
  }

  /* ------------------------------------------------------------------ *
   * modals — pricing / keys / glossary / shift / cleanup / paste
   * ------------------------------------------------------------------ */

  function openPricing() {
    var pro = isPro();
    var body =
      '<div class="price-grid">' +
        '<div class="price-card">' +
          '<h4>' + esc(t('plan.free')) + '</h4>' +
          '<div class="price">$0</div>' +
          '<ul><li>' + esc(t('plan.freeD')) + '</li><li>SRT · VTT · ASS · SBV</li><li>' + esc(t('hero.chip2')) + '</li></ul>' +
          '<button class="btn wide sm" disabled>' + esc(t('plan.ctaFree')) + '</button>' +
        '</div>' +
        '<div class="price-card featured"><span class="ribbon">' + esc(t('plan.popular')) + '</span>' +
          '<h4>' + esc(t('plan.pro')) + '</h4>' +
          '<div class="price">$9<small>/mo</small></div>' +
          '<ul><li>' + esc(t('plan.proD')) + '</li><li>' + esc(t('export.batch')) + '</li><li>Glossary</li></ul>' +
          '<button class="btn primary wide sm" id="pricePro">' + esc(pro ? t('plan.active') : t('plan.ctaPro')) + '</button>' +
        '</div>' +
        '<div class="price-card">' +
          '<h4>' + esc(t('plan.credits')) + '</h4>' +
          '<div class="price">$5</div>' +
          '<ul><li>' + esc(t('plan.credD')) + '</li><li>≈ 40 h ' + esc(t('ed.translation').toLowerCase()) + '</li></ul>' +
          '<button class="btn wide sm" id="priceCred">' + esc(t('plan.ctaCred')) + '</button>' +
        '</div>' +
      '</div>' +
      '<p class="hint-text">' + esc(t('plan.demoNote')) + '</p>' +
      '<p class="hint-text">' + esc(t('plan.demoLocal')) + '</p>';

    var realPro = AUTH.planIsPro();
    var foot = (pro && !realPro)
      ? '<span class="hint-text" style="margin-right:auto">' + esc(t('plan.active')) + '</span>' +
        '<button class="btn ghost" id="priceReset">' + esc(t('common.reset')) + '</button>'
      : (realPro
        ? '<span class="hint-text" style="margin-right:auto">' + esc(t('plan.badgePro')) + '</span>' +
          '<button class="btn ghost" id="priceClose">' + esc(t('common.close')) + '</button>'
        : '<span class="hint-text" style="margin-right:auto">' + esc(t('plan.quota', { used: Math.min(trCount(), FREE_LIMIT), limit: FREE_LIMIT })) + '</span>' +
          '<button class="btn ghost" id="priceClose">' + esc(t('common.close')) + '</button>' +
          '<button class="btn primary" id="priceActivate">' + esc(t('plan.activate')) + '</button>');

    openModal({
      title: t('plan.title'), sub: t('plan.sub'), body: body, foot: foot, wide: true,
      onMount: function (m) {
        var act = $('#priceActivate', m);
        if (act) act.addEventListener('click', function () {
          state.plan = 'pro';
          renderPlan(); renderQuota(); renderEngine(); saveDoc();
          closeModal();
          toast(t('plan.active'), 'good');
        });
        var pro2 = $('#pricePro', m);
        if (pro2) pro2.addEventListener('click', function () {
          state.plan = 'pro'; saveDoc(); closeModal(); toast(t('plan.active'), 'good');
          renderPlan(); renderQuota();
        });
        var cred = $('#priceCred', m);
        if (cred) cred.addEventListener('click', function () { toast(t('plan.demoNote'), 'warn'); });
        var res = $('#priceReset', m);
        if (res) res.addEventListener('click', function () {
          state.plan = 'free'; saveDoc(); closeModal(); renderPlan(); renderQuota(); toast(t('plan.badgeFree'), 'warn');
        });
        var cl = $('#priceClose', m);
        if (cl) cl.addEventListener('click', closeModal);
      }
    });
  }

  function openKeys() {
    var p = state.api;
    var models = p.provider === 'openai'
      ? [['gpt-4o-mini', 'gpt-4o-mini'], ['gpt-4o', 'gpt-4o'], ['gpt-4.1-mini', 'gpt-4.1-mini']]
      : [['gemini-2.5-flash', 'gemini-2.5-flash'], ['gemini-2.5-pro', 'gemini-2.5-pro'], ['gemini-2.0-flash', 'gemini-2.0-flash']];
    var body =
      '<div class="form-row"><label>' + esc(t('key.provider')) + '</label>' +
        '<div class="seg-wide" id="keyProvider">' +
          '<button class="opt" data-provider="openai" aria-pressed="' + (p.provider === 'openai') + '"><strong>OpenAI</strong><em>api.openai.com</em></button>' +
          '<button class="opt" data-provider="gemini" aria-pressed="' + (p.provider === 'gemini') + '"><strong>Google Gemini</strong><em>generativelanguage</em></button>' +
        '</div></div>' +
      '<div class="form-row"><label>' + esc(t('key.model')) + '</label>' +
        '<select class="select" id="keyModel">' + models.map(function (mo) {
          return '<option value="' + mo[0] + '"' + (p.model === mo[0] ? ' selected' : '') + '>' + mo[1] + '</option>';
        }).join('') + '</select></div>' +
      '<div class="form-row"><label>' + esc(t('key.label')) + '</label>' +
        '<input class="input" id="keyInput" type="password" autocomplete="off" spellcheck="false" placeholder="sk-…" value="' + esc(state.apiKey) + '"></div>' +
      '<p class="hint-text">' + esc(t('key.hint')) + '</p>' +
      '<p class="hint-text">' + esc(t('key.note')) + '</p>';

    var foot = '<button class="btn ghost" id="keyRemove">' + esc(t('key.remove')) + '</button>' +
      '<button class="btn primary" id="keySave">' + esc(t('key.save')) + '</button>';

    openModal({
      title: t('key.title'), body: body, foot: foot,
      onMount: function (m) {
        function syncModels() {
          var pp = state.api.provider;
          var list = pp === 'openai'
            ? [['gpt-4o-mini', 'gpt-4o-mini'], ['gpt-4o', 'gpt-4o'], ['gpt-4.1-mini', 'gpt-4.1-mini']]
            : [['gemini-2.5-flash', 'gemini-2.5-flash'], ['gemini-2.5-pro', 'gemini-2.5-pro'], ['gemini-2.0-flash', 'gemini-2.0-flash']];
          var sel = $('#keyModel', m);
          sel.innerHTML = list.map(function (mo) { return '<option value="' + mo[0] + '">' + mo[1] + '</option>'; }).join('');
          state.api.model = list[0][0];
          $$('#keyProvider .opt', m).forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.provider === pp)); });
        }
        m.addEventListener('click', function (e) {
          var b = e.target.closest('[data-provider]');
          if (!b) return;
          state.api.provider = b.dataset.provider;
          syncModels();
        });
        $('#keySave', m).addEventListener('click', function () {
          var v = $('#keyInput', m).value.trim();
          if (v && v.length < 12) { toast(t('key.bad'), 'bad'); return; }
          state.apiKey = v;
          state.api.model = $('#keyModel', m).value;
          saveKeys();
          renderEngine(); applyI18n();
          closeModal();
          toast(t('opt.keySaved'), 'good');
        });
        $('#keyRemove', m).addEventListener('click', function () {
          state.apiKey = '';
          saveKeys(); renderEngine(); applyI18n(); closeModal();
          toast(t('opt.keyNone'), 'warn');
        });
      }
    });
  }

  function openGlossary() {
    if (!isPro()) {
      openModal({
        title: t('gloss.title'), sub: t('gloss.desc'),
        body: '<p class="hint-text">' + esc(t('export.proOnly')) + '</p>',
        foot: '<button class="btn ghost" data-close="1">' + esc(t('common.close')) + '</button>' +
          '<button class="btn primary" id="glossUnlock">' + esc(t('plan.activate')) + '</button>',
        onMount: function (m) {
          $('#glossUnlock', m).addEventListener('click', function () {
            state.plan = 'pro'; saveDoc(); renderPlan(); closeModal(); openGlossary();
          });
          $('[data-close]', m).addEventListener('click', closeModal);
        }
      });
      return;
    }
    function rowsHtml() {
      var rows = state.glossary.length ? state.glossary : [{ term: '', tr: '' }];
      return rows.map(function (g, i) {
        return '<div class="gloss-row" data-i="' + i + '">' +
          '<input class="input" data-g="term" value="' + esc(g.term) + '" placeholder="' + esc(t('gloss.term')) + '">' +
          '<input class="input" data-g="tr" value="' + esc(g.tr) + '" placeholder="' + esc(t('gloss.tr')) + '">' +
          '<button class="icon-x" data-del="' + i + '" aria-label="' + esc(t('gloss.delete')) + '">✕</button>' +
        '</div>';
      }).join('');
    }
    openModal({
      title: t('gloss.title'), sub: t('gloss.desc'),
      body: '<div class="gloss-head"><span>' + esc(t('gloss.term')) + '</span><span>' + esc(t('gloss.tr')) + '</span><span></span></div>' +
        '<div class="gloss-list" id="glossList">' + rowsHtml() + '</div>' +
        '<button class="btn ghost sm" id="glossAdd">+ ' + esc(t('gloss.add')) + '</button>',
      foot: '<button class="btn primary" id="glossDone">' + esc(t('common.save')) + '</button>',
      onMount: function (m) {
        var list = $('#glossList', m);
        function collect() {
          var out = [];
          $$('.gloss-row', list).forEach(function (r) {
            var term = $('[data-g=term]', r).value.trim();
            var tr = $('[data-g=tr]', r).value.trim();
            if (term) out.push({ term: term, tr: tr });
          });
          state.glossary = out;
        }
        list.addEventListener('input', collect);
        list.addEventListener('click', function (e) {
          var b = e.target.closest('[data-del]');
          if (!b) return;
          collect();
          state.glossary.splice(Number(b.dataset.del), 1);
          list.innerHTML = rowsHtml();
        });
        $('#glossAdd', m).addEventListener('click', function () {
          collect();
          state.glossary.push({ term: '', tr: '' });
          list.innerHTML = rowsHtml();
          var inputs = $$('[data-g=term]', list);
          if (inputs.length) inputs[inputs.length - 1].focus();
        });
        $('#glossDone', m).addEventListener('click', function () {
          collect();
          state.glossaryUpdatedAt = new Date().toISOString();
          saveDoc(); renderPlan(); closeModal();
        });
      }
    });
  }

  function openShift() {
    if (!state.doc || !state.doc.cues.length) { toast(t('ed.empty'), 'warn'); return; }
    var sel = selectedIds().length;
    var body =
      '<p class="hint-text">' + esc(t('shift.desc')) + '</p>' +
      '<div class="form-row"><label>' + esc(t('act.shift')) + ' (ms)</label>' +
        '<input class="input" id="shiftValue" type="number" step="50" value="0" inputmode="numeric"></div>' +
      '<div class="shift-presets">' +
        [-1000, -500, -100, 100, 500, 1000].map(function (v) {
          return '<button class="btn ghost sm" data-preset="' + v + '">' + (v > 0 ? '+' : '') + v + '</button>';
        }).join('') +
      '</div>' +
      '<div class="form-row"><label>' + esc(t('shift.scope')) + '</label>' +
        '<div class="seg-wide">' +
          '<button class="opt" data-scope="all" aria-pressed="true"><strong>' + esc(t('shift.scopeAll')) + '</strong><em>' + (state.doc ? state.doc.cues.length : 0) + '</em></button>' +
          '<button class="opt" data-scope="sel" aria-pressed="false"' + (sel ? '' : ' disabled') + '><strong>' + esc(t('shift.scopeSel', { n: sel })) + '</strong><em>' + sel + '</em></button>' +
        '</div></div>';
    openModal({
      title: t('shift.title'), body: body,
      foot: '<button class="btn ghost" data-close="1">' + esc(t('common.cancel')) + '</button>' +
        '<button class="btn primary" id="shiftApply">' + esc(t('shift.apply')) + '</button>',
      onMount: function (m) {
        var val = $('#shiftValue', m);
        m.addEventListener('click', function (e) {
          var p = e.target.closest('[data-preset]');
          if (p) { val.value = p.dataset.preset; }
          var s = e.target.closest('[data-scope]');
          if (s && !s.disabled) {
            state.shiftScope = s.dataset.scope;
            $$('[data-scope]', m).forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.scope === state.shiftScope)); });
          }
          if (e.target.closest('[data-close]')) closeModal();
        });
        $('#shiftApply', m).addEventListener('click', function () {
          var ms = Math.round(Number(val.value) || 0);
          if (!ms) { closeModal(); return; }
          pushHistory();
          var ids = state.shiftScope === 'sel' ? selectedIds() : null;
          var res = C.shiftCues(state.doc.cues, ms, ids);
          state.doc.cues = res.cues;
          renderAll(); saveDoc(); closeModal();
          toast(t('shift.result', { n: res.shifted, ms: ms > 0 ? '+' + ms : ms }), 'good');
          if (res.clamped) toast(t('shift.clamped', { n: res.clamped }), 'warn');
        });
      }
    });
  }

  function openCleanup() {
    if (!state.doc || !state.doc.cues.length) { toast(t('ed.empty'), 'warn'); return; }
    var o = state.cleanOpts;
    var body =
      '<p class="hint-text">' + esc(t('clean.desc')) + '</p>' +
      ['spaces', 'brackets', 'speaker', 'empty', 'fixDur'].map(function (k) {
        return '<label class="check-row"><input type="checkbox" data-clean="' + k + '"' + (o[k] ? ' checked' : '') + '>' + esc(t('clean.' + k)) + '</label>';
      }).join('');
    openModal({
      title: t('clean.title'), body: body,
      foot: '<button class="btn ghost" data-close="1">' + esc(t('common.cancel')) + '</button>' +
        '<button class="btn primary" id="cleanApply">' + esc(t('clean.apply')) + '</button>',
      onMount: function (m) {
        m.addEventListener('click', function (e) { if (e.target.closest('[data-close]')) closeModal(); });
        $('#cleanApply', m).addEventListener('click', function () {
          $$('[data-clean]', m).forEach(function (cb) { state.cleanOpts[cb.dataset.clean] = cb.checked; });
          pushHistory();
          var res = C.cleanupCues(state.doc.cues, {
            spaces: state.cleanOpts.spaces, brackets: state.cleanOpts.brackets,
            speaker: state.cleanOpts.speaker, dropEmpty: state.cleanOpts.empty,
            fixDurations: state.cleanOpts.fixDur, trim: true
          });
          state.doc.cues = res.cues;
          renderAll(); saveDoc(); closeModal();
          toast(t('clean.result', { n: res.changes }), 'good');
        });
      }
    });
  }

  function openPaste() {
    openModal({
      title: t('src.pasteTitle'), sub: t('src.pasteHint'),
      body: '<textarea class="textarea" id="pasteBox" placeholder="1\n00:00:01,000 --> 00:00:04,000\nHello world"></textarea>',
      foot: '<button class="btn ghost" data-close="1">' + esc(t('common.cancel')) + '</button>' +
        '<button class="btn primary" id="pasteLoad">' + esc(t('src.load')) + '</button>',
      onMount: function (m) {
        m.addEventListener('click', function (e) { if (e.target.closest('[data-close]')) closeModal(); });
        $('#pasteLoad', m).addEventListener('click', function () {
          var text = $('#pasteBox', m).value;
          if (!text.trim()) return;
          if (loadText(text, 'pasted.' + (C.detectFormat(text) || 'srt'))) { closeModal(); switchTab('editor'); }
        });
      }
    });
  }

  function confirmDialog(opts) {
    openModal({
      title: opts.title,
      body: '<p class="hint-text">' + esc(opts.message) + '</p>',
      foot: '<button class="btn ghost" data-cancel="1">' + esc(t('common.cancel')) + '</button>' +
        '<button class="btn danger" data-ok="1">' + esc(opts.okLabel || t('common.save')) + '</button>',
      onMount: function (m) {
        $('[data-cancel]', m).addEventListener('click', closeModal);
        $('[data-ok]', m).addEventListener('click', function () { closeModal(); opts.onOk(); });
      }
    });
  }

  function openShortcuts() {
    var rows = [
      ['⌘/Ctrl + Enter', 'shortcut.translate'],
      ['⌘/Ctrl + Shift + E', 'shortcut.export'],
      ['⌘/Ctrl + Z', 'shortcut.undo'],
      ['⌘/Ctrl + F', 'shortcut.search'],
      ['Space', 'shortcut.play']
    ];
    openModal({
      title: t('shortcut.title'),
      body: '<div class="gloss-list">' + rows.map(function (r) {
        return '<div class="gloss-row" style="grid-template-columns:1fr auto"><span style="font-size:12.5px;color:var(--muted)">' + esc(t(r[1])) + '</span>' +
          '<kbd style="font-family:var(--mono);font-size:11px;background:var(--panel-2);border:1px solid var(--line);border-radius:6px;padding:2px 7px">' + esc(r[0]) + '</kbd></div>';
      }).join('') + '</div>',
      foot: '<button class="btn primary" data-close="1">' + esc(t('common.close')) + '</button>',
      onMount: function (m) { m.addEventListener('click', function (e) { if (e.target.closest('[data-close]')) closeModal(); }); }
    });
  }

  /* ------------------------------------------------------------------ *
   * misc UI wiring
   * ------------------------------------------------------------------ */

  function switchTab(tab) {
    state.tab = tab;
    $$('.mtab').forEach(function (b) { b.classList.toggle('active', b.dataset.tab === tab); });
    if (window.innerWidth < 861) {
      $$('.studio-grid > .panel').forEach(function (p) { p.classList.toggle('active', p.dataset.panel === tab); });
      if (tab === 'editor') requestAnimationFrame(autoSizeAll);
    }
  }

  function toggleInspector(force) {
    var open = typeof force === 'boolean' ? force : !document.body.classList.contains('inspector-open');
    document.body.classList.toggle('inspector-open', open);
    $('#btnInspector').setAttribute('aria-expanded', String(open));
  }

  function populateTargets() {
    var sel = $('#targetLang');
    sel.innerHTML = C.TARGET_LANGS.map(function (l) {
      return '<option value="' + l.code + '">' + esc(l.label) + '</option>';
    }).join('');
    sel.value = state.target;
  }

  function populateUiLangs() {
    var menu = $('#uiLangMenu');
    menu.innerHTML = I.LANGS.map(function (l) {
      return '<button role="menuitemradio" data-lang="' + l.code + '" aria-checked="' + (l.code === state.lang) + '">' +
        '<span>' + esc(l.label) + '</span><em>' + l.short + '</em></button>';
    }).join('');
  }

  function init() {
    // theme + language
    var savedTheme;
    try { savedTheme = localStorage.getItem('cuelingo.theme'); } catch (e) {}
    if (!savedTheme) {
      savedTheme = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    }
    var savedLang;
    try { savedLang = localStorage.getItem('cuelingo.lang'); } catch (e) {}
    if (savedLang && I.LANGS.some(function (l) { return l.code === savedLang; })) state.lang = savedLang;
    else state.lang = (navigator.language || 'en').toLowerCase().indexOf('ko') === 0 ? 'ko' : 'en';

    loadKeys();
    var restored = loadSaved();
    setTheme(savedTheme || 'dark', { silent: true });

    populateTargets();
    populateUiLangs();
    applyI18n();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { autoSizeAll(); });
    renderAll();
    switchTab('source');

    if (restored && state.doc && state.doc.cues.length) {
      toast(t('toast.restored'), 'good');
    } else {
      // first visit: nothing loaded — keep the empty state clean
    }

    // account · cloud sync (optional; guest mode needs nothing here)
    AUTH.bind({ readLocal: readLocal, applyMerged: applyCloud });
    AUTH.onChange(onAuthChange);
    prevAuthSnap = AUTH.state();
    renderAuth();
    AUTH.boot();

    $('#btnAuth').addEventListener('click', function (e) {
      e.stopPropagation();
      if (AUTH.state().status === 'signed-in') toggleAuthMenu();
      else openAuth();
    });
    $('#authSyncNow').addEventListener('click', function () {
      toggleAuthMenu(false);
      manualSync();
    });
    $('#authSignOut').addEventListener('click', function () {
      toggleAuthMenu(false);
      AUTH.signOut();
    });
    document.addEventListener('click', function (e) {
      if (!e.target.closest('#authWrap')) toggleAuthMenu(false);
    });

    // topbar
    $('#btnTheme').addEventListener('click', function () {
      setTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
    });
    $('#btnUiLang').addEventListener('click', function (e) {
      e.stopPropagation();
      var menu = $('#uiLangMenu');
      var open = menu.hasAttribute('hidden');
      if (open) menu.removeAttribute('hidden'); else menu.setAttribute('hidden', '');
      $('#btnUiLang').setAttribute('aria-expanded', String(open));
    });
    document.addEventListener('click', function (e) {
      if (!e.target.closest('#uiLangWrap')) {
        $('#uiLangMenu').setAttribute('hidden', '');
        $('#btnUiLang').setAttribute('aria-expanded', 'false');
      }
    });
    $('#uiLangMenu').addEventListener('click', function (e) {
      var b = e.target.closest('[data-lang]');
      if (!b) return;
      setLang(b.dataset.lang);
      populateUiLangs();
      $('#uiLangMenu').setAttribute('hidden', '');
    });

    // plan / pricing / shortcuts
    document.addEventListener('click', function (e) {
      var m = e.target.closest('[data-modal]');
      if (!m) return;
      e.preventDefault();
      var kind = m.dataset.modal;
      if (kind === 'pricing') openPricing();
      else if (kind === 'shift') openShift();
      else if (kind === 'cleanup') openCleanup();
      else if (kind === 'export') openExport();
    });
    $('#btnShortcuts').addEventListener('click', openShortcuts);
    $('#btnInspector').addEventListener('click', function () { toggleInspector(); });
    $('#btnInspectClose').addEventListener('click', function () { toggleInspector(false); });

    // source
    $('#btnBrowse').addEventListener('click', function (e) { e.stopPropagation(); $('#fileInput').click(); });
    $('#dropzone').addEventListener('click', function (e) {
      if (e.target.closest('#btnBrowse')) return;
      $('#fileInput').click();
    });
    $('#dropzone').addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('#fileInput').click(); }
    });
    $('#fileInput').addEventListener('change', function (e) {
      var f = e.target.files && e.target.files[0];
      handleFile(f);
      e.target.value = '';
    });
    ['dragenter', 'dragover'].forEach(function (ev) {
      document.addEventListener(ev, function (e) {
        if (!e.dataTransfer) return;
        e.preventDefault();
        $('#dropzone').classList.add('dragover');
      });
    });
    ['dragleave', 'drop'].forEach(function (ev) {
      document.addEventListener(ev, function (e) {
        if (ev === 'drop') e.preventDefault();
        $('#dropzone').classList.remove('dragover');
      });
    });
    document.addEventListener('drop', function (e) {
      if (!e.dataTransfer || !e.dataTransfer.files) return;
      var f = e.dataTransfer.files[0];
      if (f) handleFile(f);
    });
    $('#btnPaste').addEventListener('click', openPaste);
    $$('.sample').forEach(function (b) { b.addEventListener('click', function () { loadSample(b.dataset.sample); }); });
    $('#btnHeroSample').addEventListener('click', function () {
      loadSample(state.target === 'en' ? 'drama' : 'travel');
    });
    $('#btnNew').addEventListener('click', function () {
      if (!state.doc || !state.doc.cues.length) { switchTab('source'); return; }
      confirmDialog({
        title: t('common.new'),
        message: t('src.replace'),
        okLabel: t('src.clear'),
        onOk: function () {
          pushHistory();
          state.doc = { format: 'srt', cues: [], meta: {}, sourceFormat: 'srt' };
          state.fileName = '';
          state.selected = {};
          state.activeId = null;
          renderAll(); saveDoc();
          switchTab('source');
          toast(t('src.clear'), 'good');
        }
      });
    });

    // translation settings
    $('#targetLang').addEventListener('change', function (e) {
      state.target = e.target.value;
      renderCues(); renderMeta(); renderQuota(); renderPlayerCue(); saveDoc();
    });
    $('#toneSeg').addEventListener('click', function (e) {
      var b = e.target.closest('[data-tone]');
      if (!b) return;
      state.tone = b.dataset.tone;
      renderEngine(); saveDoc();
    });
    $('#engineSeg').addEventListener('click', function (e) {
      var b = e.target.closest('[data-engine]');
      if (!b) return;
      if (b.dataset.engine === 'api' && !state.apiKey) { openKeys(); return; }
      if (b.dataset.engine === 'proxy' && !PROXY_URL) return;
      state.engine = b.dataset.engine;
      renderEngine(); saveDoc();
      if (state.engine === 'proxy' && !AUTH.isSignedIn()) {
        toast(t('toast.signInForCloud'), 'warn');
        openAuth();
      }
    });
    $('#btnKey').addEventListener('click', openKeys);
    $('#btnGlossary').addEventListener('click', openGlossary);
    $('#pcCta').addEventListener('click', function (e) { e.preventDefault(); openPricing(); });

    // editor
    $('#btnTranslate').addEventListener('click', translate);
    $('#btnStop').addEventListener('click', stopTranslation);
    $('#btnAddCue').addEventListener('click', addCue);
    $('#btnUndo').addEventListener('click', undo);
    $('#btnDelCue').addEventListener('click', deleteCues);
    $('#checkAll').addEventListener('change', function (e) { toggleSelectAll(e.target.checked); });
    $('#searchCues').addEventListener('input', debounce(function (e) {
      state.query = e.target.value;
      renderCues();
    }, 160));
    var cueList = $('#cueList');
    cueList.addEventListener('input', onCueInput);
    cueList.addEventListener('change', onTimeChange);
    cueList.addEventListener('click', onCueClick);
    cueList.addEventListener('focusin', function (e) {
      var row = e.target.closest('.cue');
      if (row) { state.activeId = row.dataset.id; }
    });

    // player
    $('#btnPlay').addEventListener('click', function () {
      if (player.playing) stopPlaying(); else startPlaying();
    });
    $('#playerSeek').addEventListener('input', function (e) {
      var dur = docDuration();
      player.t = Math.round((Number(e.target.value) / 1000) * dur);
      $('#playerTime').textContent = C.formatTime(player.t, 'srt');
      renderPlayerCue();
    });

    // mobile tabs
    $$('.mtab').forEach(function (b) {
      b.addEventListener('click', function () { switchTab(b.dataset.tab); });
    });

    // keyboard
    document.addEventListener('keydown', function (e) {
      var mod = e.metaKey || e.ctrlKey;
      var tag = (e.target.tagName || '').toLowerCase();
      var typing = tag === 'input' || tag === 'textarea' || e.target.isContentEditable;
      if (mod && e.key === 'Enter') { e.preventDefault(); translate(); return; }
      if (mod && (e.key === 'e' || e.key === 'E')) { e.preventDefault(); openExport(); return; }
      if (mod && !e.shiftKey && (e.key === 'z' || e.key === 'Z') && !typing) { e.preventDefault(); undo(); return; }
      if (mod && (e.key === 'f' || e.key === 'F')) { e.preventDefault(); var s = $('#searchCues'); if (s) { s.focus(); s.select(); } return; }
      if ((e.key === '?' || (e.shiftKey && e.key === '/')) && !typing) { e.preventDefault(); openShortcuts(); return; }
      if (e.key === ' ' && !typing && !modalEl) {
        e.preventDefault();
        if (player.playing) stopPlaying(); else startPlaying();
      }
    });

  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  // expose a small surface for tests / console debugging
  window.CueLingo = {
    state: state,
    loadSample: loadSample,
    loadText: loadText,
    translate: translate,
    openExport: openExport,
    openPricing: openPricing,
    buildFullExport: buildFullExport,
    renderAll: renderAll,
    switchTab: switchTab,
    openAuth: openAuth,
    isPro: isPro,
    auth: AUTH,
    proxyUrl: function () { return PROXY_URL; },
    engineOf: engineOf
  };
})();
