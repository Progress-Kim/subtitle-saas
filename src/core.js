/*!
 * CueLingo — subtitle engine (pure, DOM-free).
 * Parsers, serializers, timing, bilingual merge, QC and demo translation.
 * Loaded as a plain script; exposes globalThis.SubCore.
 */
(function (root) {
  'use strict';

  var VERSION = '1.0.0';

  /* ------------------------------------------------------------------ *
   * Languages
   * ------------------------------------------------------------------ */

  var TARGET_LANGS = [
    { code: 'ko', label: '한국어', en: 'Korean' },
    { code: 'en', label: 'English', en: 'English' },
    { code: 'ja', label: '日本語', en: 'Japanese' },
    { code: 'zh', label: '中文（简体）', en: 'Chinese (Simplified)' },
    { code: 'zh-Hant', label: '中文（繁體）', en: 'Chinese (Traditional)' },
    { code: 'es', label: 'Español', en: 'Spanish' },
    { code: 'fr', label: 'Français', en: 'French' },
    { code: 'de', label: 'Deutsch', en: 'German' },
    { code: 'pt', label: 'Português', en: 'Portuguese' },
    { code: 'it', label: 'Italiano', en: 'Italian' },
    { code: 'ru', label: 'Русский', en: 'Russian' },
    { code: 'ar', label: 'العربية', en: 'Arabic' },
    { code: 'hi', label: 'हिन्दी', en: 'Hindi' },
    { code: 'vi', label: 'Tiếng Việt', en: 'Vietnamese' },
    { code: 'th', label: 'ไทย', en: 'Thai' },
    { code: 'id', label: 'Bahasa Indonesia', en: 'Indonesian' }
  ];

  function langLabel(code) {
    for (var i = 0; i < TARGET_LANGS.length; i++) {
      if (TARGET_LANGS[i].code === code) return TARGET_LANGS[i].label;
    }
    return code;
  }

  /* ------------------------------------------------------------------ *
   * Small utilities
   * ------------------------------------------------------------------ */

  var _seq = 0;
  function uid(prefix) {
    _seq += 1;
    return (prefix || 'cue') + '-' + Date.now().toString(36) + '-' + _seq.toString(36);
  }

  function pad(n, w) {
    var s = String(n);
    while (s.length < w) s = '0' + s;
    return s;
  }

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function countWords(text) {
    var t = String(text || '').replace(/<[^>]+>/g, ' ').replace(/\{[^}]*\}/g, ' ');
    var parts = t.trim().split(/\s+/).filter(Boolean);
    var n = 0;
    for (var i = 0; i < parts.length; i++) {
      // CJK runs count per character so the stat stays meaningful for ko/ja/zh.
      var cjk = parts[i].match(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g);
      if (cjk) n += cjk.length; else n += 1;
    }
    return n;
  }

  function normalizeNewlines(text) {
    return String(text == null ? '' : text).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  }

  function splitBlocks(text) {
    return normalizeNewlines(text).split(/\n{2,}/);
  }

  /* ------------------------------------------------------------------ *
   * Time
   * ------------------------------------------------------------------ */

  var TS_RE = /^(?:(\d{1,3}):)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?$/;

  function parseTime(str) {
    if (str == null) return null;
    var m = TS_RE.exec(String(str).trim());
    if (!m) return null;
    var h = m[1] ? parseInt(m[1], 10) : 0;
    var mi = parseInt(m[2], 10);
    var s = parseInt(m[3], 10);
    var frac = m[4] || '';
    var ms = 0;
    if (frac.length === 1) ms = parseInt(frac, 10) * 100;
    else if (frac.length === 2) ms = parseInt(frac, 10) * 10;
    else if (frac.length === 3) ms = parseInt(frac, 10);
    return ((h * 60 + mi) * 60 + s) * 1000 + ms;
  }

  function formatTime(ms, fmt) {
    if (typeof ms !== 'number' || !isFinite(ms)) ms = 0;
    if (ms < 0) ms = 0;
    if (fmt === 'ass' || fmt === 'ssa') {
      var cs = Math.round(ms / 10);
      var t = Math.floor(cs / 100);
      var frac = cs % 100;
      return Math.floor(t / 3600) + ':' + pad(Math.floor(t / 60) % 60, 2) + ':' + pad(t % 60, 2) + '.' + pad(frac, 2);
    }
    var total = Math.floor(ms);
    var hh = Math.floor(total / 3600000);
    var mm = Math.floor(total / 60000) % 60;
    var ss = Math.floor(total / 1000) % 60;
    var mmm = total % 1000;
    if (fmt === 'vtt') return pad(hh, 2) + ':' + pad(mm, 2) + ':' + pad(ss, 2) + '.' + pad(mmm, 3);
    if (fmt === 'sbv') return hh + ':' + pad(mm, 2) + ':' + pad(ss, 2) + '.' + pad(mmm, 3);
    return pad(hh, 2) + ':' + pad(mm, 2) + ':' + pad(ss, 2) + ',' + pad(mmm, 3);
  }

  /* ------------------------------------------------------------------ *
   * Format detection
   * ------------------------------------------------------------------ */

  function detectFormat(text) {
    var t = normalizeNewlines(text).replace(/^\s+/, '');
    if (/^WEBVTT(\s|$)/.test(t)) return 'vtt';
    if (/^\s*\[Script Info\]/i.test(t) || /^\s*\[Events\]/i.test(t) || /^\s*Dialogue\s*:/im.test(t)) return 'ass';
    if (/^\d{1,2}:\d{2}:\d{2}\.\d{1,3},\d{1,2}:\d{2}:\d{2}\.\d{1,3}\s*$/m.test(t)) return 'sbv';
    if (/^\d+\s*\n\s*\d{1,2}:\d{2}:\d{2},\d{1,3}\s*-->/m.test(t)) return 'srt';
    if (/-->\s*\d{1,2}:\d{2}(:\d{2})?[.,]\d{1,3}/.test(t)) return 'srt';
    return null;
  }

  /* ------------------------------------------------------------------ *
   * SRT
   * ------------------------------------------------------------------ */

  var CUE_TIME_RE = /^\s*(\d[\d:.,]*)\s*-->\s*(\d[\d:.,]*)\s*(.*)$/;

  function parseSRT(text) {
    var blocks = splitBlocks(text);
    var cues = [];
    var warnings = [];
    for (var i = 0; i < blocks.length; i++) {
      var raw = blocks[i];
      var lines = raw.split('\n');
      while (lines.length && lines[0].trim() === '') lines.shift();
      while (lines.length && lines[lines.length - 1].trim() === '') lines.pop();
      if (!lines.length) continue;
      var idx = null;
      var ti = -1;
      for (var l = 0; l < lines.length && l < 3; l++) {
        if (CUE_TIME_RE.test(lines[l])) { ti = l; break; }
      }
      if (ti === -1) {
        warnings.push({ code: 'block', detail: raw.slice(0, 60) });
        continue;
      }
      var head = lines.slice(0, ti).join(' ').trim();
      if (/^\d+$/.test(head)) idx = parseInt(head, 10);
      var tm = CUE_TIME_RE.exec(lines[ti]);
      var start = parseTime(tm[1]);
      var end = parseTime(tm[2]);
      if (start == null || end == null) {
        warnings.push({ code: 'time', detail: lines[ti] });
        continue;
      }
      var body = lines.slice(ti + 1).join('\n').replace(/[ \t]+$/gm, '');
      cues.push({
        id: uid(),
        index: idx == null ? cues.length + 1 : idx,
        start: start,
        end: end,
        settings: (tm[3] || '').trim(),
        text: body,
        translation: ''
      });
    }
    return {
      format: 'srt',
      cues: cues,
      meta: { settings: [] },
      warnings: warnings
    };
  }

  function serializeSRT(cues) {
    var out = [];
    for (var i = 0; i < cues.length; i++) {
      var c = cues[i];
      out.push(String(i + 1));
      out.push(formatTime(c.start, 'srt') + ' --> ' + formatTime(c.end, 'srt') + (c.settings ? ' ' + c.settings : ''));
      out.push(c.text == null ? '' : c.text);
      out.push('');
    }
    return out.join('\n').replace(/\n+$/, '\n');
  }

  /* ------------------------------------------------------------------ *
   * WebVTT
   * ------------------------------------------------------------------ */

  function parseVTT(text) {
    var src = normalizeNewlines(text);
    var head = [];
    var blocks = [];
    var lines = src.split('\n');
    var i = 0;
    // header
    if (/^WEBVTT/.test(lines[0] || '')) {
      head.push(lines[0]);
      i = 1;
      while (i < lines.length && lines[i].trim() !== '') { head.push(lines[i]); i++; }
      while (i < lines.length && lines[i].trim() === '') i++;
    }
    var buf = [];
    for (; i < lines.length; i++) {
      if (lines[i].trim() === '') {
        if (buf.length) { blocks.push(buf.join('\n')); buf = []; }
      } else buf.push(lines[i]);
    }
    if (buf.length) blocks.push(buf.join('\n'));

    var cues = [];
    var notes = [];
    var warnings = [];
    for (var b = 0; b < blocks.length; b++) {
      var blk = blocks[b];
      var first = blk.split('\n')[0];
      if (/^(NOTE|STYLE|REGION)\b/.test(first)) { notes.push({ block: blk, at: cues.length }); continue; }
      var bl = blk.split('\n');
      var ti = -1;
      for (var k = 0; k < bl.length && k < 3; k++) {
        if (bl[k].indexOf('-->') !== -1) { ti = k; break; }
      }
      if (ti === -1) { warnings.push({ code: 'block', detail: blk.slice(0, 60) }); continue; }
      var tm = CUE_TIME_RE.exec(bl[ti]);
      if (!tm) { warnings.push({ code: 'time', detail: bl[ti] }); continue; }
      var start = parseTime(tm[1]);
      var end = parseTime(tm[2]);
      if (start == null || end == null) { warnings.push({ code: 'time', detail: bl[ti] }); continue; }
      var id = ti > 0 ? bl.slice(0, ti).join(' ').trim() : '';
      var body = bl.slice(ti + 1).join('\n');
      var voice = '';
      var vm = /^<v(?:\.[\w.-]+)?(?:\s+([^>]*))?>([\s\S]*)<\/v>$/.exec(body.trim());
      if (vm) { voice = (vm[1] || '').trim(); body = vm[2]; }
      cues.push({
        id: uid(),
        index: cues.length + 1,
        cueId: id,
        voice: voice,
        start: start,
        end: end,
        settings: (tm[3] || '').trim(),
        text: body,
        translation: ''
      });
    }
    return {
      format: 'vtt',
      cues: cues,
      meta: { header: head.length ? head : ['WEBVTT'], notes: notes },
      warnings: warnings
    };
  }

  function serializeVTT(doc, cues) {
    var meta = doc.meta || {};
    var head = (meta.header && meta.header.length) ? meta.header.slice() : ['WEBVTT'];
    if (head[0].indexOf('WEBVTT') !== 0) head.unshift('WEBVTT');
    var out = head.join('\n') + '\n\n';
    var notes = meta.notes || [];
    for (var n = 0; n < notes.length; n++) {
      if (notes[n].at === 0) out += notes[n].block + '\n\n';
    }
    for (var i = 0; i < cues.length; i++) {
      var c = cues[i];
      if (c.cueId) out += c.cueId + '\n';
      out += formatTime(c.start, 'vtt') + ' --> ' + formatTime(c.end, 'vtt') + (c.settings ? ' ' + c.settings : '') + '\n';
      var body = c.text == null ? '' : String(c.text);
      if (c.voice && !/<v[\s.>]/.test(body)) body = '<v ' + c.voice + '>' + body + '</v>';
      out += body + '\n\n';
    }
    return out.replace(/\n+$/, '\n');
  }

  /* ------------------------------------------------------------------ *
   * ASS / SSA
   * ------------------------------------------------------------------ */

  var DEFAULT_ASS_STYLES = [
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    'Style: Default,Arial,48,&H00FFFFFF,&H000000FF,&H00101010,&H64000000,0,0,0,0,100,100,0,0,1,2,1,2,40,40,48,1',
    'Style: Bilingual,Arial,40,&H00C8E6FF,&H000000FF,&H00101010,&H64000000,-1,0,0,0,100,100,0,0,1,2,1,2,40,40,28,1'
  ];

  function assTimeToMs(v) { return parseTime(v); }

  function stripBlankEdges(lines) {
    var a = lines.slice();
    while (a.length && a[0].trim() === '') a.shift();
    while (a.length && a[a.length - 1].trim() === '') a.pop();
    return a;
  }

  function parseASS(text) {
    var src = normalizeNewlines(text);
    var lines = src.split('\n');
    var sections = [];
    var current = null;
    for (var i = 0; i < lines.length; i++) {
      var ln = lines[i];
      var sm = /^\s*\[([^\]]+)\]\s*$/.exec(ln);
      if (sm) {
        current = { name: sm[1].trim(), lines: [] };
        sections.push(current);
        continue;
      }
      if (!current) {
        current = { name: '', lines: [] };
        sections.push(current);
      }
      current.lines.push(ln);
    }

    var meta = {
      assVersion: 'v4+',
      scriptInfo: [],
      styles: null,
      eventsFormat: ['Layer', 'Start', 'End', 'Style', 'Name', 'MarginL', 'MarginR', 'MarginV', 'Effect', 'Text'],
      eventOther: [],
      assExtra: [],
      stylesFormat: null
    };
    var cues = [];
    var warnings = [];

    for (var s = 0; s < sections.length; s++) {
      var sec = sections[s];
      var name = sec.name.toLowerCase();
      if (name === 'script info') {
        meta.scriptInfo = stripBlankEdges(sec.lines);
        for (var k = 0; k < sec.lines.length; k++) {
          if (/^\s*ScriptType\s*:/i.test(sec.lines[k]) && /v4\.00\+/i.test(sec.lines[k])) meta.assVersion = 'v4+';
          else if (/^\s*ScriptType\s*:/i.test(sec.lines[k])) meta.assVersion = 'v4';
        }
      } else if (name === 'v4+ styles' || name === 'v4 styles' || name === 'v4 styles+') {
        meta.styles = { name: sec.name, lines: stripBlankEdges(sec.lines) };
        for (var q = 0; q < sec.lines.length; q++) {
          var fm = /^\s*Format\s*:\s*(.+)$/i.exec(sec.lines[q]);
          if (fm) { meta.stylesFormat = fm[1].split(',').map(function (x) { return x.trim(); }); break; }
        }
        if (name === 'v4 styles') meta.assVersion = 'v4';
      } else if (name === 'events') {
        for (var e = 0; e < sec.lines.length; e++) {
          var ln2 = sec.lines[e];
          var fm2 = /^\s*Format\s*:\s*(.+)$/i.exec(ln2);
          if (fm2) {
            meta.eventsFormat = fm2[1].split(',').map(function (x) { return x.trim(); });
            continue;
          }
          var dm = /^\s*(Dialogue|Comment)\s*:\s*(.*)$/i.exec(ln2);
          if (!dm) {
            if (ln2.trim() !== '') meta.eventOther.push(ln2);
            continue;
          }
          if (dm[1].toLowerCase() === 'comment') { meta.eventOther.push(ln2); continue; }
          var fields = splitAssFields(dm[2], meta.eventsFormat.length);
          if (fields.length < meta.eventsFormat.length) {
            warnings.push({ code: 'event', detail: ln2.slice(0, 80) });
            continue;
          }
          var rec = {};
          for (var f = 0; f < meta.eventsFormat.length; f++) rec[meta.eventsFormat[f].toLowerCase()] = fields[f];
          var start = assTimeToMs(rec.start);
          var end = assTimeToMs(rec.end);
          if (start == null || end == null) { warnings.push({ code: 'time', detail: ln2.slice(0, 80) }); continue; }
          cues.push({
            id: uid(),
            index: cues.length + 1,
            layer: rec.layer || '0',
            start: start,
            end: end,
            style: rec.style || 'Default',
            name: rec.name || '',
            marginL: rec.marginl || '0',
            marginR: rec.marginr || '0',
            marginV: rec.marginv || '0',
            effect: rec.effect || '',
            text: (rec.text || '').replace(/\\N/g, '\n').replace(/\\n/g, '\n'),
            translation: ''
          });
        }
      } else if (sec.lines.join('').trim() !== '') {
        meta.assExtra.push({ name: sec.name, lines: sec.lines.slice() });
      }
    }

    return {
      format: 'ass',
      cues: cues,
      meta: meta,
      warnings: warnings
    };
  }

  function splitAssFields(s, count) {
    var out = [];
    var cur = '';
    var max = Math.max(1, count - 1);
    for (var i = 0; i < s.length; i++) {
      var ch = s.charAt(i);
      if (ch === ',' && out.length < max) { out.push(cur); cur = ''; }
      else cur += ch;
    }
    out.push(cur);
    return out;
  }

  function serializeASS(doc, cues) {
    var meta = doc.meta || {};
    var out = [];
    var info = (meta.scriptInfo && meta.scriptInfo.length) ? meta.scriptInfo.slice() : [
      '; Script generated by CueLingo',
      'Title: CueLingo export',
      'ScriptType: v4.00+',
      'WrapStyle: 0',
      'ScaledBorderAndShadow: yes',
      'PlayResX: 1920',
      'PlayResY: 1080'
    ];
    out.push('[Script Info]');
    for (var i = 0; i < info.length; i++) if (info[i].trim() !== '') out.push(info[i]);
    out.push('');
    out.push('[' + ((meta.styles && meta.styles.name) || 'V4+ Styles') + ']');
    var styles = (meta.styles && meta.styles.lines && meta.styles.lines.length) ? meta.styles.lines : DEFAULT_ASS_STYLES.slice(1);
    for (var s = 0; s < styles.length; s++) out.push(styles[s]);
    out.push('');
    out.push('[Events]');
    var fmt = meta.eventsFormat && meta.eventsFormat.length ? meta.eventsFormat : ['Layer', 'Start', 'End', 'Style', 'Name', 'MarginL', 'MarginR', 'MarginV', 'Effect', 'Text'];
    out.push('Format: ' + fmt.join(', '));
    var other = meta.eventOther || [];
    for (var o = 0; o < other.length; o++) out.push(other[o]);
    for (var c = 0; c < cues.length; c++) {
      var cue = cues[c];
      var vals = {
        layer: cue.layer || '0',
        start: formatTime(cue.start, 'ass'),
        end: formatTime(cue.end, 'ass'),
        style: cue.style || 'Default',
        name: cue.name || '',
        marginl: cue.marginL || '0',
        marginr: cue.marginR || '0',
        marginv: cue.marginV || '0',
        effect: cue.effect || '',
        text: String(cue.text == null ? '' : cue.text).replace(/\n/g, '\\N')
      };
      var row = [];
      for (var f = 0; f < fmt.length; f++) row.push(vals[fmt[f].toLowerCase()] != null ? vals[fmt[f].toLowerCase()] : '');
      out.push('Dialogue: ' + row.join(','));
    }
    if (meta.assExtra && meta.assExtra.length) {
      for (var x = 0; x < meta.assExtra.length; x++) {
        out.push('');
        if (meta.assExtra[x].name) out.push('[' + meta.assExtra[x].name + ']');
        for (var y = 0; y < meta.assExtra[x].lines.length; y++) out.push(meta.assExtra[x].lines[y]);
      }
    }
    return out.join('\n').replace(/\n+$/, '') + '\n';
  }

  /* ------------------------------------------------------------------ *
   * SBV
   * ------------------------------------------------------------------ */

  function parseSBV(text) {
    var blocks = splitBlocks(text);
    var cues = [];
    var warnings = [];
    for (var i = 0; i < blocks.length; i++) {
      var lines = blocks[i].split('\n').filter(function (l) { return true; });
      while (lines.length && lines[0].trim() === '') lines.shift();
      if (!lines.length) continue;
      var tm = /^\s*(\d{1,2}:\d{2}:\d{2}\.\d{1,3})\s*,\s*(\d{1,2}:\d{2}:\d{2}\.\d{1,3})\s*$/.exec(lines[0]);
      if (!tm) { warnings.push({ code: 'block', detail: blocks[i].slice(0, 60) }); continue; }
      var start = parseTime(tm[1]);
      var end = parseTime(tm[2]);
      if (start == null || end == null) { warnings.push({ code: 'time', detail: lines[0] }); continue; }
      cues.push({
        id: uid(),
        index: cues.length + 1,
        start: start,
        end: end,
        text: lines.slice(1).join('\n').replace(/[ \t]+$/gm, ''),
        translation: ''
      });
    }
    return { format: 'srt', sourceFormat: 'sbv', cues: cues, meta: {}, warnings: warnings };
  }

  /* ------------------------------------------------------------------ *
   * Dispatch
   * ------------------------------------------------------------------ */

  function parse(text, hint) {
    var fmt = hint || detectFormat(text);
    var doc;
    if (fmt === 'vtt') doc = parseVTT(text);
    else if (fmt === 'ass' || fmt === 'ssa') doc = parseASS(text);
    else if (fmt === 'sbv') doc = parseSBV(text);
    else doc = parseSRT(text);
    doc.detected = fmt;
    if (doc.sourceFormat == null) doc.sourceFormat = doc.format;
    return doc;
  }

  function serialize(doc, cues, format) {
    var fmt = format || doc.format;
    if (fmt === 'vtt') return serializeVTT(doc, cues);
    if (fmt === 'ass') return serializeASS(doc, cues);
    return serializeSRT(cues);
  }

  function convert(text, toFormat) {
    var doc = parse(text);
    return serialize(doc, doc.cues, toFormat);
  }

  /* ------------------------------------------------------------------ *
   * Timing operations
   * ------------------------------------------------------------------ */

  function shiftCues(cues, deltaMs, ids) {
    var set = null;
    if (ids && ids.length) {
      set = {};
      for (var i = 0; i < ids.length; i++) set[ids[i]] = true;
    }
    var shifted = 0;
    var clamped = 0;
    var out = cues.map(function (c) {
      if (set && !set[c.id]) return c;
      var start = c.start + deltaMs;
      var end = c.end + deltaMs;
      if (start < 0) { end = Math.max(0, end - start); start = 0; clamped++; }
      if (end <= start) end = start + Math.max(1, Math.round((c.end - c.start) || 500));
      shifted++;
      return Object.assign({}, c, { start: start, end: end });
    });
    return { cues: out, shifted: shifted, clamped: clamped };
  }

  function sortCues(cues) {
    return cues.slice().sort(function (a, b) { return a.start - b.start || a.end - b.end; });
  }

  /* ------------------------------------------------------------------ *
   * Cleanup
   * ------------------------------------------------------------------ */

  function cleanupCues(cues, opts) {
    opts = opts || {};
    var changes = 0;
    var out = [];
    for (var i = 0; i < cues.length; i++) {
      var c = Object.assign({}, cues[i]);
      var text = c.text == null ? '' : String(c.text);
      var before = text;
      if (opts.speaker !== false) {
        text = text.replace(/^\s*[-–—]?\s*[A-Z][A-Za-z0-9 .'-]{0,18}:\s+(?=[A-Z0-9"'“])/gm, '');
      }
      if (opts.brackets) {
        text = text.replace(/\[[^\]]*\]|\([^)]*\)|♪[^♪]*♪/g, '');
      }
      if (opts.spaces !== false) text = text.replace(/[ \t]{2,}/g, ' ');
      if (opts.trim !== false) text = text.split('\n').map(function (l) { return l.trim(); }).join('\n');
      text = text.replace(/\n{2,}/g, '\n').replace(/\n+$/, '');
      if (text !== before) changes++;
      c.text = text;
      if (!text && opts.dropEmpty !== false) { changes++; continue; }
      out.push(c);
    }
    if (opts.fixDurations) {
      for (var j = 0; j < out.length; j++) {
        if (out[j].end - out[j].start < 500) {
          out[j] = Object.assign({}, out[j], { end: out[j].start + 500 });
          changes++;
        }
      }
    }
    return { cues: out, changes: changes };
  }

  /* ------------------------------------------------------------------ *
   * Bilingual merge
   * ------------------------------------------------------------------ */

  function mergeBilingual(cues, opts) {
    opts = opts || {};
    var order = opts.order === 'bottom' ? 'bottom' : 'top';
    var italic = opts.italic !== false;
    var ass = opts.format === 'ass';
    return cues.map(function (c) {
      var src = c.text == null ? '' : String(c.text);
      var tr = c.translation == null ? '' : String(c.translation);
      if (!tr) return Object.assign({}, c);
      if (ass) {
        var second = italic ? '{\\i1}' + tr + '{\\i0}' : tr;
        return Object.assign({}, c, {
          text: order === 'top' ? src + '\\N' + second : second + '\\N' + src,
          bilingual: true
        });
      }
      if (c.voice && !/<v[\s.>]/.test(src)) src = '<v ' + c.voice + '>' + src + '</v>';
      return Object.assign({}, c, {
        text: order === 'top' ? src + '\n' + tr : tr + '\n' + src,
        voice: '',
        bilingual: true
      });
    });
  }

  /**
   * Build an export document.
   * opts: { format, mode: 'translated'|'source'|'bilingual', order, italic, lang }
   */
  function buildExport(doc, opts) {
    opts = opts || {};
    var format = opts.format || doc.format || 'srt';
    var mode = opts.mode || 'translated';
    var cues = doc.cues.map(function (c) { return Object.assign({}, c); });

    if (mode !== 'source') {
      cues = cues.map(function (c) {
        if (c.translation) return Object.assign({}, c, { text: c.translation });
        return c;
      });
    }
    if (mode === 'bilingual') {
      cues = mergeBilingual(doc.cues, { order: opts.order, italic: opts.italic, format: format });
    }
    // Numbers always follow the exported order, whatever the source numbering was.
    cues = cues.map(function (c, i) { return Object.assign({}, c, { index: i + 1 }); });
    return serialize(doc, cues, format);
  }

  /* ------------------------------------------------------------------ *
   * QC / analysis
   * ------------------------------------------------------------------ */

  var QC_DEFAULTS = { maxChars: 42, maxLines: 2, maxCps: 20, minDuration: 833 };

  function cueLines(text) {
    if (text == null || text === '') return [];
    return String(text).replace(/\{[^}]*\}/g, '').replace(/<[^>]+>/g, '').split('\n').filter(function (l) { return l !== ''; });
  }

  function analyze(doc, opts) {
    opts = Object.assign({}, QC_DEFAULTS, opts || {});
    var cues = doc.cues || [];
    var issues = [];
    var totalChars = 0;
    var totalWords = 0;
    var spoken = 0;
    var prev = null;
    for (var i = 0; i < cues.length; i++) {
      var c = cues[i];
      var lines = cueLines(c.translation || c.text);
      var field = c.translation ? 'translation' : 'text';
      var dur = Math.max(0, c.end - c.start);
      var chars = lines.join('').length;
      totalChars += chars;
      totalWords += countWords((c.translation || c.text) || '');
      spoken += dur;

      if (!lines.length) {
        issues.push({ id: c.id, code: 'empty', level: 'warn', field: field });
      } else {
        for (var l = 0; l < lines.length; l++) {
          if (lines[l].length > opts.maxChars) {
            issues.push({ id: c.id, code: 'cpl', level: 'warn', field: field, line: l + 1, value: lines[l].length, max: opts.maxChars });
          }
        }
        if (lines.length > opts.maxLines) {
          issues.push({ id: c.id, code: 'lines', level: 'warn', field: field, value: lines.length, max: opts.maxLines });
        }
        if (dur > 0 && chars / (dur / 1000) > opts.maxCps) {
          issues.push({ id: c.id, code: 'cps', level: 'warn', field: field, value: Math.round(chars / (dur / 1000)) });
        }
        if (dur > 0 && dur < opts.minDuration) {
          issues.push({ id: c.id, code: 'short', level: 'warn', field: field, value: dur });
        }
      }
      if (prev && c.start < prev.end && c.start >= prev.start) {
        issues.push({ id: c.id, code: 'overlap', level: 'warn', field: 'time', withId: prev.id });
      }
      prev = c;
    }
    return {
      stats: {
        cues: cues.length,
        chars: totalChars,
        words: totalWords,
        duration: cues.length ? Math.max.apply(null, cues.map(function (c) { return c.end; })) : 0,
        spoken: spoken,
        avgCps: spoken ? Math.round((totalChars / (spoken / 1000)) * 10) / 10 : 0,
        translated: cues.filter(function (c) { return !!c.translation; }).length
      },
      issues: issues,
      thresholds: opts
    };
  }

  /* ------------------------------------------------------------------ *
   * Text normalisation for the demo engine
   * ------------------------------------------------------------------ */

  function plainText(s) {
    return String(s == null ? '' : s)
      .replace(/\{\\[^}]*\}/g, '')
      .replace(/\\N/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/[ \t]+/g, ' ')
      .trim();
  }

  function normKey(s) {
    return plainText(s)
      .toLowerCase()
      .replace(/[\u2018\u2019']/g, "'")
      .replace(/[\u201c\u201d"]/g, '"')
      .replace(/[.,!?;:…\-–—()\[\]{}·"']/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /* ------------------------------------------------------------------ *
   * Demo phrasebook (covers the three bundled sample files)
   * ------------------------------------------------------------------ */

  var PHRASES = [
    /* --- Iceland travel vlog (English source) --- */
    ['Reykjavík at six in the morning is completely silent.', {
      ko: '아침 여섯 시의 레이캬비크는 완전히 고요합니다.',
      ja: '朝六時のレイキャビクは、まったく静かです。',
      zh: '清晨六点的雷克雅未克一片寂静。',
      es: 'Reikiavik a las seis de la mañana está en completo silencio.',
      fr: 'Reykjavik à six heures du matin est complètement silencieuse.',
      de: 'Reykjavík um sechs Uhr morgens ist völlig still.'
    }],
    ['We drove south along the coast for three hours.', {
      ko: '우리는 해안을 따라 남쪽으로 세 시간을 달렸습니다.',
      ja: '私たちは海岸沿いを南へ三時間走りました。',
      zh: '我们沿着海岸向南开了三个小时。',
      es: 'Condujimos hacia el sur por la costa durante tres horas.',
      fr: 'Nous avons roulé vers le sud le long de la côte pendant trois heures.',
      de: 'Wir fuhren drei Stunden die Küste entlang nach Süden.'
    }],
    ['The wind was so strong it pushed the car sideways.', {
      ko: '바람이 너무 세서 차가 옆으로 밀렸습니다.',
      ja: '風が強すぎて、車が横に押されました。',
      zh: '风太大了，把车吹得向侧面滑。',
      es: 'El viento era tan fuerte que empujaba el coche de lado.',
      fr: 'Le vent était si fort qu’il poussait la voiture sur le côté.',
      de: 'Der Wind war so stark, dass er das Auto zur Seite drückte.'
    }],
    ['Look at this waterfall — it never freezes, even in winter.', {
      ko: '이 폭포 좀 보세요. 겨울에도 절대 얼지 않습니다.',
      ja: 'この滝を見てください。冬でも決して凍りません。',
      zh: '看看这个瀑布，即使在冬天也从不结冰。',
      es: 'Mira esta cascada: nunca se congela, ni siquiera en invierno.',
      fr: 'Regardez cette cascade : elle ne gèle jamais, même en hiver.',
      de: 'Schauen Sie sich diesen Wasserfall an – er friert selbst im Winter nie zu.'
    }],
    ['Our guide said the ice is over a thousand years old.', {
      ko: '가이드가 이 얼음은 천 년이 넘었다고 했습니다.',
      ja: 'ガイドが、この氷は千年以上前のものだと言っていました。',
      zh: '导游说这些冰已有一千多年的历史。',
      es: 'Nuestro guía dijo que el hielo tiene más de mil años.',
      fr: 'Notre guide a dit que la glace a plus de mille ans.',
      de: 'Unser Guide sagte, das Eis sei über tausend Jahre alt.'
    }],
    ["I've never seen colors like this before.", {
      ko: '이런 색은 처음 봅니다.',
      ja: 'こんな色は初めて見ました。',
      zh: '我从没见过这样的颜色。',
      es: 'Nunca había visto colores así.',
      fr: 'Je n’ai jamais vu des couleurs comme ça.',
      de: 'Solche Farben habe ich noch nie gesehen.'
    }],
    ['Time for lunch: lamb soup and fresh bread.', {
      ko: '점심 시간입니다. 양고기 수프와 갓 구운 빵.',
      ja: 'お昼の時間です。ラムのスープと焼きたてのパン。',
      zh: '午饭时间：羊肉汤和新鲜面包。',
      es: 'Hora de comer: sopa de cordero y pan fresco.',
      fr: 'C’est l’heure du déjeuner : soupe d’agneau et pain frais.',
      de: 'Zeit fürs Mittagessen: Lammssuppe und frisches Brot.'
    }],
    ["It costs about fifteen euros, and it's worth every cent.", {
      ko: '15유로 정도인데, 한 푼도 아깝지 않습니다.',
      ja: '15ユーロくらいで、一円の無駄もありません。',
      zh: '大约十五欧元，每一分钱都值得。',
      es: 'Cuesta unos quince euros, y vale cada céntimo.',
      fr: 'Ça coûte environ quinze euros, et ça les vaut largement.',
      de: 'Es kostet etwa fünfzehn Euro, und das ist jeden Cent wert.'
    }],
    ['Next stop is the black sand beach.', {
      ko: '다음 목적지는 검은 모래 해변입니다.',
      ja: '次は黒砂海岸です。',
      zh: '下一站是黑沙滩。',
      es: 'La próxima parada es la playa de arena negra.',
      fr: 'Prochaine étape : la plage de sable noir.',
      de: 'Nächster Halt ist der schwarze Sandstrand.'
    }],
    ['The waves here are dangerous, so stay back.', {
      ko: '여기 파도는 위험하니까 뒤로 물러나 계세요.',
      ja: 'ここの波は危険なので、下がっていてください。',
      zh: '这里的海浪很危险，请退后。',
      es: 'Las olas aquí son peligrosas, así que manténgase atrás.',
      fr: 'Les vagues ici sont dangereuses, restez en arrière.',
      de: 'Die Wellen hier sind gefährlich, bleiben Sie zurück.'
    }],
    ['Tomorrow we head north to see the northern lights.', {
      ko: '내일은 오로라를 보러 북쪽으로 갑니다.',
      ja: '明日はオーロラを見に北へ向かいます。',
      zh: '明天我们北上去看极光。',
      es: 'Mañana vamos al norte para ver la aurora boreal.',
      fr: 'Demain, nous partons vers le nord pour voir les aurores boréales.',
      de: 'Morgen fahren wir nach Norden, um die Nordlichter zu sehen.'
    }],
    ['If the sky is clear, we might get lucky.', {
      ko: '하늘이 맑으면 운이 좋을지도 모릅니다.',
      ja: '空が晴れれば、運がいいかもしれません。',
      zh: '如果天空晴朗，我们也许能幸运地看到。',
      es: 'Si el cielo está despejado, puede que tengamos suerte.',
      fr: 'Si le ciel est dégagé, nous aurons peut-être de la chance.',
      de: 'Wenn der Himmel klar ist, haben wir vielleicht Glück.'
    }],

    /* --- Studio lighting tutorial (English source) --- */
    ['Welcome back to the studio.', {
      ko: '스튜디오에 다시 오신 것을 환영합니다.',
      ja: 'スタジオへおかえりなさい。',
      zh: '欢迎回到演播室。',
      es: 'Bienvenidos de nuevo al estudio.',
      fr: 'Bienvenue à nouveau au studio.',
      de: 'Willkommen zurück im Studio.'
    }],
    ["Today we're setting up the new light kit.", {
      ko: '오늘은 새 조명 키트를 설치해 볼게요.',
      ja: '今日は新しいライトキットを組み立てます。',
      zh: '今天我们来安装新的灯光套装。',
      es: 'Hoy vamos a montar el nuevo kit de luces.',
      fr: 'Aujourd’hui, nous installons le nouveau kit d’éclairage.',
      de: 'Heute bauen wir das neue Lichtset auf.'
    }],
    ['Start by unpacking the two softboxes.', {
      ko: '먼저 소프트박스 두 개를 꺼내 주세요.',
      ja: 'まずソフトボックスを二つ取り出します。',
      zh: '先拿出两个柔光箱。',
      es: 'Empiecen por desempaquetar los dos softboxes.',
      fr: 'Commencez par déballer les deux softbox.',
      de: 'Zuerst packen Sie die beiden Softboxen aus.'
    }],
    ['Attach the power cable before you mount the bulb.', {
      ko: '전구를 끼우기 전에 전원 케이블을 연결하세요.',
      ja: '電球を取り付ける前に電源ケーブルをつなぎます。',
      zh: '安装灯泡之前先接好电源线。',
      es: 'Conecten el cable de alimentación antes de montar la bombilla.',
      fr: 'Branchez le câble d’alimentation avant de monter l’ampoule.',
      de: 'Schließen Sie das Netzkabel an, bevor Sie die Lampe einsetzen.'
    }],
    ['Then open the umbrella until it clicks.', {
      ko: '그다음 우산을 딸깍 소리가 날 때까지 펼칩니다.',
      ja: '次に、カチッと音がするまで傘を開きます。',
      zh: '然后撑开伞架，直到听到咔哒声。',
      es: 'Luego abran la sombrilla hasta que haga clic.',
      fr: 'Ouvrez ensuite le parapluie jusqu’au clic.',
      de: 'Dann öffnen Sie den Schirm, bis er einrastet.'
    }],
    ['Position the key light at a forty-five degree angle.', {
      ko: '키 라이트는 45도 각도로 배치하세요.',
      ja: 'キーライトは45度の角度に置きます。',
      zh: '把主光放在四十五度角的位置。',
      es: 'Coloquen la luz principal en un ángulo de cuarenta y cinco grados.',
      fr: 'Placez la lumière principale à un angle de quarante-cinq degrés.',
      de: 'Positionieren Sie das Hauptlicht in einem 45-Grad-Winkel.'
    }],
    ["Don't point it directly at the subject.", {
      ko: '피사체를 정면으로 비추지 마세요.',
      ja: '被写体に直接向けないでください。',
      zh: '不要直接对着拍摄对象。',
      es: 'No la dirijan directamente al sujeto.',
      fr: 'Ne la pointez pas directement vers le sujet.',
      de: 'Richten Sie es nicht direkt auf das Motiv.'
    }],
    ["That's it for today — see you next week.", {
      ko: '오늘은 여기까지입니다. 다음 주에 만나요.',
      ja: '今日はここまで。また来週。',
      zh: '今天就到这里，下周见。',
      es: 'Eso es todo por hoy. Nos vemos la próxima semana.',
      fr: 'C’est tout pour aujourd’hui. À la semaine prochaine.',
      de: 'Das war’s für heute. Bis nächste Woche.'
    }],

    /* --- K-drama scene (Korean source) --- */
    ['여기 앉아도 돼요?', {
      en: 'May I sit here?',
      ja: 'ここに座ってもいいですか？',
      zh: '我可以坐这里吗？',
      es: '¿Puedo sentarme aquí?',
      fr: 'Puis-je m’asseoir ici ?',
      de: 'Darf ich mich hier hinsetzen?'
    }],
    ['그쪽이 먼저 왔잖아요.', {
      en: 'You were here first.',
      ja: 'そちらが先に来たじゃないですか。',
      zh: '是您先来的嘛。',
      es: 'Usted llegó primero.',
      fr: 'C’est vous qui êtes arrivé d’abord.',
      de: 'Sie waren doch zuerst hier.'
    }],
    ['커피 한 잔 할래요?', {
      en: 'Want to grab a coffee?',
      ja: 'コーヒーでも飲みますか？',
      zh: '要不要喝杯咖啡？',
      es: '¿Tomamos un café?',
      fr: 'On prend un café ?',
      de: 'Wollen wir einen Kaffee trinken?'
    }],
    ['오늘 날씨 진짜 좋네요.', {
      en: 'The weather is really nice today.',
      ja: '今日は本当にいい天気ですね。',
      zh: '今天天气真好。',
      es: 'Hoy hace muy buen tiempo.',
      fr: 'Il fait vraiment beau aujourd’hui.',
      de: 'Das Wetter ist heute wirklich schön.'
    }],
    ['사실 어제부터 계속 생각했어요.', {
      en: 'Actually, I’ve been thinking about it since yesterday.',
      ja: '実は昨日からずっと考えていました。',
      zh: '其实我从昨天开始就一直在想。',
      es: 'La verdad es que lo pienso desde ayer.',
      fr: 'En fait, j’y pense depuis hier.',
      de: 'Eigentlich denke ich seit gestern darüber nach.'
    }],
    ['뭘 생각했는데요?', {
      en: 'Thinking about what?',
      ja: '何を考えていたんですか？',
      zh: '在想什么？',
      es: '¿Pensando en qué?',
      fr: 'À quoi donc ?',
      de: 'Worüber denn?'
    }],
    ['아무것도 아니에요. 그냥...', {
      en: 'It’s nothing. I just…',
      ja: '何でもないです。ただ…',
      zh: '没什么，只是……',
      es: 'No es nada. Solo…',
      fr: 'Ce n’est rien. Je…',
      de: 'Es ist nichts. Ich nur…'
    }],
    ['말해 봐요. 들어줄게요.', {
      en: 'Tell me. I’m listening.',
      ja: '話してみてください。聞きますよ。',
      zh: '说吧，我会听的。',
      es: 'Cuénteme. Le escucho.',
      fr: 'Dites-moi. Je vous écoute.',
      de: 'Sagen Sie es. Ich höre zu.'
    }]
  ];

  var PHRASE_INDEX = null;
  function phraseIndex() {
    if (PHRASE_INDEX) return PHRASE_INDEX;
    PHRASE_INDEX = {};
    for (var i = 0; i < PHRASES.length; i++) {
      PHRASE_INDEX[normKey(PHRASES[i][0])] = PHRASES[i][1];
    }
    return PHRASE_INDEX;
  }

  function lookupPhrase(text, target) {
    var idx = phraseIndex();
    var key = normKey(text);
    var hit = idx[key];
    if (hit && hit[target]) return hit[target];
    // Clause-level retry: split on sentence punctuation and conjunctions.
    var parts = plainText(text).split(/[.!?…]\s+|,\s+|\s+—\s+/).filter(function (p) { return p.trim().length > 3; });
    if (parts.length > 1) {
      var outs = [];
      var all = true;
      for (var i = 0; i < parts.length; i++) {
        var p = idx[normKey(parts[i])];
        if (p && p[target]) outs.push(p[target]);
        else { all = false; break; }
      }
      if (all && outs.length) return outs.join(' ');
    }
    return null;
  }

  function detectLang(text) {
    var t = String(text || '');
    var ko = (t.match(/[\uac00-\ud7af]/g) || []).length;
    var ja = (t.match(/[\u3040-\u30ff]/g) || []).length;
    var zh = (t.match(/[\u4e00-\u9fff]/g) || []).length;
    if (ko > 0 && ko >= ja) return 'ko';
    if (ja > 0) return 'ja';
    if (zh > 0) return 'zh';
    return 'en';
  }

  function demoTranslateOne(text, target, glossary) {
    var src = String(text == null ? '' : text);
    if (!src.trim()) return { text: '', matched: true };
    var sourceLang = detectLang(src);
    if (sourceLang === target) return { text: src, matched: true, identity: true };
    var hit = lookupPhrase(src, target);
    if (hit) return { text: applyGlossary(hit, glossary, target), matched: true };

    return { text: '', matched: false };
  }

  function applyGlossary(text, glossary, target) {
    if (!glossary || !glossary.length) return text;
    var out = String(text);
    for (var i = 0; i < glossary.length; i++) {
      var g = glossary[i];
      if (!g || !g.term) continue;
      var tr = g.tr || (g.byLang && g.byLang[target]);
      if (!tr) continue;
      var re = new RegExp(escapeReg(g.term), 'gi');
      out = out.replace(re, tr);
    }
    return out;
  }

  function escapeReg(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  /**
   * Demo translation over a cue list.
   * Returns { results: [{id, text, matched}], matched, total }
   */
  function demoTranslate(cues, target, opts) {
    opts = opts || {};
    var glossary = opts.glossary || [];
    var results = [];
    var matched = 0;
    for (var i = 0; i < cues.length; i++) {
      var r = demoTranslateOne(cues[i].text, target, glossary);
      if (r.matched) matched++;
      results.push({ id: cues[i].id, text: r.text, matched: r.matched });
    }
    return { results: results, matched: matched, total: cues.length };
  }

  /* ------------------------------------------------------------------ *
   * LLM prompt + response parsing (used by the BYOK path)
   * ------------------------------------------------------------------ */

  var LANG_NAMES = {
    ko: 'Korean', en: 'English', ja: 'Japanese', zh: 'Simplified Chinese', 'zh-Hant': 'Traditional Chinese',
    es: 'Spanish', fr: 'French', de: 'German', pt: 'Brazilian Portuguese', it: 'Italian', ru: 'Russian',
    ar: 'Arabic', hi: 'Hindi', vi: 'Vietnamese', th: 'Thai', id: 'Indonesian', tr: 'Turkish'
  };

  function langName(code) { return LANG_NAMES[code] || code; }

  function buildPrompt(items, target, opts) {
    opts = opts || {};
    var tone = opts.tone || 'neutral';
    var lines = [];
    for (var i = 0; i < items.length; i++) {
      var line = String(items[i].text == null ? '' : items[i].text).replace(/\n/g, ' / ');
      if (items[i].voice) line = items[i].voice + ': ' + line;
      lines.push((i + 1) + '. ' + line);
    }
    var sys = [
      'You are a professional subtitle translator. Translate each numbered subtitle line into ' + langName(target) + '.',
      'Rules:',
      '- Keep the line count and order identical: return exactly ' + items.length + ' items.',
      '- Preserve inline tags such as <i>, <b>, <v Speaker> and ASS overrides in curly braces.',
      '- Never merge, split, add or drop lines. Never translate proper nouns that are already in ' + langName(target) + '.',
      '- Keep each line under 42 characters where the target language allows it, and use natural spoken phrasing.',
      '- Tone: ' + tone + '.',
      '- Output JSON only: {"translations":[{"i":1,"t":"..."}]}'
    ].join('\n');
    var glue = '';
    if (opts.glossary && opts.glossary.length) {
      var g = [];
      for (var k = 0; k < opts.glossary.length; k++) {
        if (opts.glossary[k].term && opts.glossary[k].tr) g.push(opts.glossary[k].term + ' → ' + opts.glossary[k].tr);
      }
      if (g.length) glue = 'Glossary (always use these translations): ' + g.join('; ');
    }
    var user = (glue ? glue + '\n\n' : '') + 'Subtitle lines:\n' + lines.join('\n');
    return { system: sys, user: user };
  }

  function parseTranslations(content, expected) {
    if (content == null) return null;
    var raw = String(content).trim();
    raw = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
    var obj = null;
    try { obj = JSON.parse(raw); } catch (e) { obj = null; }
    if (!obj) {
      var m = raw.match(/\[[\s\S]*\]/);
      if (m) { try { obj = JSON.parse(m[0]); } catch (e2) { obj = null; } }
      if (obj && Array.isArray(obj)) obj = { translations: obj };
    }
    if (!obj) return null;
    var arr = obj.translations || obj.items || obj.data || (Array.isArray(obj) ? obj : null);
    if (!arr || !arr.length) return null;
    var out = [];
    for (var i = 0; i < arr.length; i++) {
      var it = arr[i];
      if (it == null) continue;
      if (typeof it === 'string') { out.push({ i: i + 1, t: it }); continue; }
      var idx = it.i != null ? Number(it.i) : (it.index != null ? Number(it.index) : (it.id != null ? Number(it.id) : i + 1));
      var t = it.t != null ? it.t : (it.text != null ? it.text : (it.translation != null ? it.translation : ''));
      out.push({ i: idx, t: String(t) });
    }
    if (!out.length) return null;
    return out.slice(0, expected || out.length);
  }

  /* ------------------------------------------------------------------ *
   * ZIP (store method) for multi-language export
   * ------------------------------------------------------------------ */

  var CRC_TABLE = null;
  function crcTable() {
    if (CRC_TABLE) return CRC_TABLE;
    var t = [];
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t.push(c >>> 0);
    }
    CRC_TABLE = t;
    return t;
  }

  function crc32(bytes) {
    var t = crcTable();
    var c = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) c = t[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  function utf8Bytes(str) {
    var out = [];
    var s = String(str);
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) { out.push(0xC0 | (c >> 6), 0x80 | (c & 63)); }
      else if (c >= 0xD800 && c < 0xDC00 && i + 1 < s.length) {
        var c2 = s.charCodeAt(++i);
        var cp = 0x10000 + ((c - 0xD800) << 10) + (c2 - 0xDC00);
        out.push(0xF0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
      } else { out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63)); }
    }
    return out;
  }

  function u16(n) { return [n & 255, (n >>> 8) & 255]; }
  function u32(n) { return [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255]; }

  function makeZip(files) {
    var chunks = [];
    var central = [];
    var offset = 0;
    var DOS_TIME = 0;
    var DOS_DATE = 0x0021; // 1980-01-01
    for (var i = 0; i < files.length; i++) {
      var f = files[i];
      var nameBytes = utf8Bytes(f.name);
      var dataBytes = utf8Bytes(f.data);
      var crc = crc32(dataBytes);
      var size = dataBytes.length;
      var local = [];
      local = local.concat(u32(0x04034b50), u16(20), u16(0x0800), u16(0), u16(DOS_TIME), u16(DOS_DATE),
        u32(crc), u32(size), u32(size), u16(nameBytes.length), u16(0), nameBytes, dataBytes);
      chunks = chunks.concat(local);
      central = central.concat(u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(0), u16(DOS_TIME), u16(DOS_DATE),
        u32(crc), u32(size), u32(size), u16(nameBytes.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(offset), nameBytes);
      offset += local.length;
    }
    var cdSize = central.length;
    var end = [].concat(u32(0x06054b50), u16(0), u16(0), u16(files.length), u16(files.length), u32(cdSize), u32(offset), u16(0));
    return chunks.concat(central, end);
  }

  /* ------------------------------------------------------------------ *
   * Sample files
   * ------------------------------------------------------------------ */

  var SAMPLES = {
    travel: {
      name: 'iceland-travel-vlog.srt',
      format: 'srt',
      lang: 'en',
      text: [
        '1',
        '00:00:01,000 --> 00:00:04,200',
        'Reykjavík at six in the morning is completely silent.',
        '',
        '2',
        '00:00:04,400 --> 00:00:07,800',
        'We drove south along the coast for three hours.',
        '',
        '3',
        '00:00:08,000 --> 00:00:11,400',
        'The wind was so strong it pushed the car sideways.',
        '',
        '4',
        '00:00:11,600 --> 00:00:15,200',
        'Look at this waterfall — it never freezes, even in winter.',
        '',
        '5',
        '00:00:15,500 --> 00:00:19,000',
        'Our guide said the ice is over a thousand years old.',
        '',
        '6',
        '00:00:19,200 --> 00:00:22,000',
        "I've never seen colors like this before.",
        '',
        '7',
        '00:00:22,400 --> 00:00:25,600',
        'Time for lunch: lamb soup and fresh bread.',
        '',
        '8',
        '00:00:25,800 --> 00:00:29,800',
        "It costs about fifteen euros, and it's worth every cent.",
        '',
        '9',
        '00:00:30,000 --> 00:00:32,600',
        'Next stop is the black sand beach.',
        '',
        '10',
        '00:00:32,800 --> 00:00:36,000',
        'The waves here are dangerous, so stay back.',
        '',
        '11',
        '00:00:36,400 --> 00:00:40,200',
        'Tomorrow we head north to see the northern lights.',
        '',
        '12',
        '00:00:40,400 --> 00:00:43,800',
        'If the sky is clear, we might get lucky.',
        ''
      ].join('\n')
    },
    tutorial: {
      name: 'studio-lighting-tutorial.vtt',
      format: 'vtt',
      lang: 'en',
      text: [
        'WEBVTT',
        'Kind: captions',
        'Language: en',
        '',
        'NOTE Demo file for CueLingo — speaker tags and cue settings are preserved.',
        '',
        '1',
        '00:00:01.000 --> 00:00:03.600 align:start position:10%',
        '<v Anna>Welcome back to the studio.</v>',
        '',
        '2',
        '00:00:03.800 --> 00:00:07.200',
        "<v Anna>Today we're setting up the new light kit.</v>",
        '',
        '3',
        '00:00:07.400 --> 00:00:10.600',
        '<v Anna>Start by unpacking the two softboxes.</v>',
        '',
        '4',
        '00:00:10.800 --> 00:00:14.400',
        '<v Anna>Attach the power cable before you mount the bulb.</v>',
        '',
        '5',
        '00:00:14.600 --> 00:00:17.800',
        '<v Anna>Then open the umbrella until it clicks.</v>',
        '',
        '6',
        '00:00:18.000 --> 00:00:22.200',
        '<v Anna>Position the key light at a forty-five degree angle.</v>',
        '',
        '7',
        '00:00:22.400 --> 00:00:25.400',
        "<v Anna>Don't point it directly at the subject.</v>",
        '',
        '8',
        '00:00:25.600 --> 00:00:29.000',
        "<v Anna>That's it for today — see you next week.</v>",
        ''
      ].join('\n')
    },
    drama: {
      name: 'kdrama-cafe-scene.ass',
      format: 'ass',
      lang: 'ko',
      text: [
        '[Script Info]',
        '; Demo file for CueLingo',
        'Title: Cafe scene',
        'ScriptType: v4.00+',
        'WrapStyle: 0',
        'PlayResX: 1920',
        'PlayResY: 1080',
        '',
        '[V4+ Styles]',
        'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
        'Style: Default,Noto Sans KR,52,&H00FFFFFF,&H000000FF,&H00101010,&H64000000,0,0,0,0,100,100,0,0,1,2,1,2,60,60,54,1',
        '',
        '[Events]',
        'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
        'Dialogue: 0,0:00:01.00,0:00:03.20,Default,진아,0,0,0,,여기 앉아도 돼요?',
        'Dialogue: 0,0:00:03.30,0:00:05.60,Default,민호,0,0,0,,그쪽이 먼저 왔잖아요.',
        'Dialogue: 0,0:00:05.80,0:00:08.20,Default,진아,0,0,0,,커피 한 잔 할래요?',
        'Dialogue: 0,0:00:08.40,0:00:11.00,Default,민호,0,0,0,,오늘 날씨 진짜 좋네요.',
        'Dialogue: 0,0:00:11.20,0:00:14.40,Default,진아,0,0,0,,사실 어제부터 계속 생각했어요.',
        'Dialogue: 0,0:00:14.60,0:00:16.80,Default,민호,0,0,0,,뭘 생각했는데요?',
        'Dialogue: 0,0:00:17.00,0:00:19.20,Default,진아,0,0,0,,아무것도 아니에요. 그냥...',
        'Dialogue: 0,0:00:19.40,0:00:22.00,Default,민호,0,0,0,,말해 봐요. 들어줄게요.',
        ''
      ].join('\n')
    }
  };

  function sample(key) {
    var s = SAMPLES[key];
    if (!s) return null;
    return { name: s.name, format: s.format, lang: s.lang, text: s.text };
  }

  /* ------------------------------------------------------------------ *
   * Export
   * ------------------------------------------------------------------ */

  root.SubCore = {
    VERSION: VERSION,
    TARGET_LANGS: TARGET_LANGS,
    langLabel: langLabel,
    langName: langName,
    uid: uid,
    pad: pad,
    clamp: clamp,
    escapeHtml: escapeHtml,
    countWords: countWords,
    parseTime: parseTime,
    formatTime: formatTime,
    detectFormat: detectFormat,
    detectLang: detectLang,
    parse: parse,
    parseSRT: parseSRT,
    parseVTT: parseVTT,
    parseASS: parseASS,
    parseSBV: parseSBV,
    serialize: serialize,
    serializeSRT: serializeSRT,
    serializeVTT: serializeVTT,
    serializeASS: serializeASS,
    convert: convert,
    shiftCues: shiftCues,
    sortCues: sortCues,
    cleanupCues: cleanupCues,
    mergeBilingual: mergeBilingual,
    buildExport: buildExport,
    analyze: analyze,
    cueLines: cueLines,
    plainText: plainText,
    normKey: normKey,
    demoTranslate: demoTranslate,
    demoTranslateOne: demoTranslateOne,
    applyGlossary: applyGlossary,
    buildPrompt: buildPrompt,
    parseTranslations: parseTranslations,
    makeZip: makeZip,
    crc32: crc32,
    utf8Bytes: utf8Bytes,
    sample: sample,
    SAMPLES: SAMPLES,
    PHRASES: PHRASES,
    QC_DEFAULTS: QC_DEFAULTS
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
