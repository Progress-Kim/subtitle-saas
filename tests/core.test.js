/* CueLingo engine tests — runs in QuickJS (no DOM). Returns a JSON summary. */
(function () {
  var C = SubCore;
  var fails = [];
  var total = 0;

  function eq(name, a, b, extra) {
    total++;
    var ok;
    if (typeof a === 'number' && typeof b === 'number') ok = Math.abs(a - b) < 1e-9;
    else if (typeof a === 'string' && typeof b === 'string') ok = a === b;
    else ok = JSON.stringify(a) === JSON.stringify(b);
    if (!ok) fails.push({ name: name, detail: 'got=' + JSON.stringify(a) + ' want=' + JSON.stringify(b) + (extra ? ' | ' + extra : '') });
  }

  function ok(name, cond, detail) {
    total++;
    if (!cond) fails.push({ name: name, detail: detail || 'assertion failed' });
  }

  /* ---------- time ---------- */
  eq('time.srt', C.parseTime('00:01:02,500'), 62500);
  eq('time.vtt', C.parseTime('01:02.500'), 62500);
  eq('time.vtt.hours', C.parseTime('01:02:03.004'), 3723004);
  eq('time.ass', C.parseTime('1:02:03.50'), 3723500);
  eq('time.ass.cs', C.parseTime('0:00:01.05'), 1050);
  eq('time.bad', C.parseTime('nope'), null);
  eq('time.fmt.srt', C.formatTime(62500, 'srt'), '00:01:02,500');
  eq('time.fmt.vtt', C.formatTime(62500, 'vtt'), '00:01:02.500');
  eq('time.fmt.ass', C.formatTime(3723500, 'ass'), '1:02:03.50');
  eq('time.fmt.ass.carry', C.formatTime(9999, 'ass'), '0:00:10.00');
  eq('time.fmt.neg', C.formatTime(-50, 'srt'), '00:00:00,000');
  ok('time.roundtrip', Math.abs(C.parseTime(C.formatTime(86399999, 'ass'), 'ass') - 86399999) <= 10, 'ass centisecond precision');

  /* ---------- detection ---------- */
  eq('detect.srt', C.detectFormat(C.SAMPLES.travel.text), 'srt');
  eq('detect.vtt', C.detectFormat(C.SAMPLES.tutorial.text), 'vtt');
  eq('detect.ass', C.detectFormat(C.SAMPLES.drama.text), 'ass');
  eq('detect.sbv', C.detectFormat('0:00:01.000,0:00:03.000\nHello\n'), 'sbv');

  /* ---------- SRT ---------- */
  var srt = C.parse(C.SAMPLES.travel.text);
  eq('srt.cues', srt.cues.length, 12);
  eq('srt.start', srt.cues[0].start, 1000);
  eq('srt.end', srt.cues[11].end, 43800);
  eq('srt.text', srt.cues[3].text, 'Look at this waterfall — it never freezes, even in winter.');
  eq('srt.index', srt.cues[4].index, 5);
  eq('srt.warnings', srt.warnings.length, 0);

  // roundtrip: canonical source text is reproduced byte for byte
  eq('srt.roundtrip', C.serialize(srt, srt.cues, 'srt'), C.SAMPLES.travel.text.replace(/\n$/, '\n'));

  // crlf + BOM + settings + no index
  var messy = '\uFEFF00:00:01,000 --> 00:00:02,000 X1:10 X2:20\r\nHello\r\nthere\r\n\r\n00:00:03,000 --> 00:00:04,000\r\nNo index cue\r\n';
  var m = C.parse(messy);
  eq('srt.messy.cues', m.cues.length, 2);
  eq('srt.messy.settings', m.cues[0].settings, 'X1:10 X2:20');
  eq('srt.messy.lines', m.cues[0].text, 'Hello\nthere');
  ok('srt.messy.indexAuto', m.cues[1].index === 2, 'index=' + m.cues[1].index);

  /* ---------- VTT ---------- */
  var vtt = C.parse(C.SAMPLES.tutorial.text);
  eq('vtt.cues', vtt.cues.length, 8);
  eq('vtt.note', vtt.meta.notes.length, 1);
  eq('vtt.settings', vtt.cues[0].settings, 'align:start position:10%');
  eq('vtt.voice-field', vtt.cues[0].voice, 'Anna');
  eq('vtt.voice-stripped', vtt.cues[0].text, 'Welcome back to the studio.');
  ok('vtt.voice-bilingual', C.buildExport({ format: 'vtt', cues: vtt.cues.map(function (c) { return Object.assign({}, c, { translation: 'T' }); }), meta: vtt.meta }, { format: 'vtt', mode: 'bilingual' }).indexOf('<v Anna>Welcome back to the studio.</v>\nT') > 0, 'voice tag lost in bilingual export');
  eq('vtt.roundtrip', C.serialize(vtt, vtt.cues, 'vtt'), C.SAMPLES.tutorial.text.replace(/\n$/, '\n'));
  var vttShort = C.parse('WEBVTT\n\n01:02.500 --> 01:04.000\nHi\n');
  eq('vtt.shortTime', vttShort.cues[0].start, 62500);
  eq('vtt.headerOnly', C.parse('WEBVTT\n\n').cues.length, 0);

  /* ---------- ASS ---------- */
  var ass = C.parse(C.SAMPLES.drama.text);
  eq('ass.cues', ass.cues.length, 8);
  eq('ass.start', ass.cues[0].start, 1000);
  eq('ass.style', ass.cues[1].style, 'Default');
  eq('ass.name', ass.cues[1].name, '민호');
  eq('ass.text', ass.cues[6].text, '아무것도 아니에요. 그냥...');
  eq('ass.roundtrip', C.serialize(ass, ass.cues, 'ass'), C.SAMPLES.drama.text.replace(/\n$/, '\n'));

  var assNl = C.parse('[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,line one\\Nline two, with comma\n');
  eq('ass.newline', assNl.cues[0].text, 'line one\nline two, with comma');
  ok('ass.commaKept', C.serialize(assNl, assNl.cues, 'ass').indexOf('line one\\Nline two, with comma') > 0, 'comma in text lost');

  /* ---------- SBV ---------- */
  var sbv = C.parse('0:00:01.000,0:00:03.500\nHello SBV\n\n0:00:04.000,0:00:06.000\nSecond\n');
  eq('sbv.cues', sbv.cues.length, 2);
  eq('sbv.start', sbv.cues[0].start, 1000);
  eq('sbv.toVtt', C.convert('0:00:01.000,0:00:03.500\nHello SBV\n', 'vtt').indexOf('00:00:01.000 --> 00:00:03.500') > 0, true);

  /* ---------- conversion ---------- */
  var asVtt = C.convert(C.SAMPLES.travel.text, 'vtt');
  var backSrt = C.convert(asVtt, 'srt');
  var p2 = C.parse(backSrt);
  eq('convert.cues', p2.cues.length, 12);
  eq('convert.time', p2.cues[5].start, 19200);
  eq('convert.text', p2.cues[5].text, "I've never seen colors like this before.");
  var asAss = C.convert(C.SAMPLES.travel.text, 'ass');
  ok('convert.assHeader', asAss.indexOf('[Script Info]') === 0 && asAss.indexOf('[Events]') > 0, asAss.slice(0, 40));
  ok('convert.assStyle', asAss.indexOf('Style: Default') > 0, 'default style missing');
  var assBack = C.parse(asAss);
  eq('convert.assCues', assBack.cues.length, 12);
  eq('convert.assTime', assBack.cues[0].end, 4200);

  /* ---------- shift ---------- */
  var sh = C.shiftCues(srt.cues, 500);
  eq('shift.count', sh.shifted, 12);
  eq('shift.start', sh.cues[0].start, 1500);
  eq('shift.dur', sh.cues[0].end - sh.cues[0].start, srt.cues[0].end - srt.cues[0].start);
  var sh2 = C.shiftCues(srt.cues, -5000);
  eq('shift.clampStart', sh2.cues[0].start, 0);
  eq('shift.clampDur', sh2.cues[0].end - sh2.cues[0].start, 3200);
  eq('shift.clamped', sh2.clamped, 2);
  var sh3 = C.shiftCues(srt.cues, 1000, [srt.cues[0].id]);
  eq('shift.sel', sh3.shifted, 1);
  eq('shift.selOther', sh3.cues[1].start, srt.cues[1].start);
  eq('shift.negAll', C.shiftCues(srt.cues, -100000).cues.every(function (c) { return c.start === 0 && c.end > c.start; }), true);

  /* ---------- cleanup ---------- */
  var dirty = [
    { id: 'a', start: 0, end: 1000, text: 'Anna:  Hello   world  ' },
    { id: 'b', start: 1000, end: 2000, text: '[Music]' },
    { id: 'c', start: 2000, end: 3000, text: 'Line one\n\nLine two' },
    { id: 'd', start: 3000, end: 3200, text: '' }
  ];
  var cl = C.cleanupCues(dirty, { brackets: true });
  eq('clean.count', cl.cues.length, 2);
  eq('clean.spaces', cl.cues[0].text, 'Hello world');
  eq('clean.brackets', cl.cues[1].text, 'Line one\nLine two');
  ok('clean.changes', cl.changes >= 4, 'changes=' + cl.changes);
  var cl2 = C.cleanupCues(dirty, { speaker: false, brackets: false });
  eq('clean.keepSpeaker', cl2.cues[0].text, 'Anna: Hello world');

  /* ---------- bilingual ---------- */
  var bi = srt.cues.map(function (c, i) { return Object.assign({}, c, { translation: 'T' + (i + 1) }); });
  var top = C.mergeBilingual(bi, { order: 'top' });
  eq('bi.top', top[0].text, srt.cues[0].text + '\nT1');
  var bottom = C.mergeBilingual(bi, { order: 'bottom' });
  eq('bi.bottom', bottom[0].text, 'T1\n' + srt.cues[0].text);
  var biUn = C.mergeBilingual([{ id: 'x', start: 0, end: 1000, text: 'src', translation: '' }], {});
  eq('bi.untranslated', biUn[0].text, 'src');

  var dramaBi = C.buildExport({ format: 'ass', cues: ass.cues.map(function (c) { return Object.assign({}, c, { translation: 'EN: ' + c.index }); }), meta: ass.meta }, { format: 'ass', mode: 'bilingual' });
  ok('bi.assSeparator', dramaBi.indexOf('여기 앉아도 돼요?\\N{\\i1}EN: 1{\\i0}') > 0, 'ass bilingual line not found');

  /* ---------- buildExport ---------- */
  var doc = { format: 'srt', cues: bi.map(function (c) { return Object.assign({}, c); }), meta: {} };
  eq('export.translated', C.parse(C.buildExport(doc, { format: 'srt', mode: 'translated' })).cues[0].text, 'T1');
  eq('export.source', C.parse(C.buildExport(doc, { format: 'srt', mode: 'source' })).cues[0].text, srt.cues[0].text);
  var mixed = [{ id: 'm', start: 0, end: 1000, text: 'src', translation: '' }];
  eq('export.fallback', C.parse(C.buildExport({ format: 'srt', cues: mixed, meta: {} }, { mode: 'translated' })).cues[0].text, 'src');
  var vttOut = C.buildExport(doc, { format: 'vtt', mode: 'bilingual', order: 'bottom' });
  ok('export.vttHeader', vttOut.indexOf('WEBVTT') === 0, vttOut.slice(0, 10));

  /* ---------- QC ---------- */
  var qc = C.analyze({
    cues: [
      { id: 'q1', start: 0, end: 1000, text: 'This line is deliberately made far too long to fit into two readable subtitle lines on screen.' },
      { id: 'q2', start: 900, end: 1300, text: 'Short' },
      { id: 'q3', start: 2000, end: 2100, text: 'Blink' },
      { id: 'q4', start: 3000, end: 4000, text: '' },
      { id: 'q5', start: 4000, end: 6000, text: 'a\nb\nc' }
    ]
  });
  var codes = qc.issues.map(function (i) { return i.code; });
  ok('qc.cpl', codes.indexOf('cpl') >= 0, codes.join(','));
  ok('qc.short', codes.indexOf('short') >= 0, codes.join(','));
  ok('qc.empty', codes.indexOf('empty') >= 0, codes.join(','));
  ok('qc.overlap', codes.indexOf('overlap') >= 0, codes.join(','));
  ok('qc.lines', codes.indexOf('lines') >= 0, codes.join(','));
  eq('qc.stats.cues', qc.stats.cues, 5);
  var qcClean = C.analyze({ cues: [{ id: 'z', start: 0, end: 2000, text: 'A clean line.' }] });
  eq('qc.cleanNoIssues', qcClean.issues.length, 0);

  /* ---------- demo translation ---------- */
  var samples = ['travel', 'tutorial', 'drama'];
  var targets = ['ko', 'en', 'ja', 'zh', 'es', 'fr', 'de'];
  for (var s = 0; s < samples.length; s++) {
    var sd = C.parse(C.SAMPLES[samples[s]].text);
    for (var t = 0; t < targets.length; t++) {
      var res = C.demoTranslate(sd.cues, targets[t]);
      var expectFull = !(C.SAMPLES[samples[s]].lang === targets[t]);
      if (expectFull) eq('demo.' + samples[s] + '.' + targets[t], res.matched, res.total);
      ok('demoText.' + samples[s] + '.' + targets[t], res.results.every(function (r) { return r.matched && r.text.length > 0; }), 'empty translation');
    }
  }
  var idRes = C.demoTranslate(C.parse(C.SAMPLES.drama.text).cues, 'ko');
  eq('demo.identity', idRes.results[0].text, '여기 앉아도 돼요?');
  var gl = C.demoTranslate(C.parse(C.SAMPLES.travel.text).cues, 'ko', { glossary: [{ term: 'Reykjavík', tr: '레이캬비크' }, { term: 'euros', tr: '유로' }] });
  ok('demo.glossary', gl.results[7].text.indexOf('유로') >= 0, gl.results[7].text);

  /* ---------- prompt / response ---------- */
  var pr = C.buildPrompt([{ text: 'Hello' }, { text: 'Bye' }], 'ko', { tone: 'formal', glossary: [{ term: 'CueLingo', tr: '큐링고' }] });
  ok('prompt.count', pr.system.indexOf('exactly 2 items') > 0, pr.system);
  ok('prompt.lang', pr.system.indexOf('Korean') > 0, pr.system);
  ok('prompt.glossary', pr.user.indexOf('CueLingo → 큐링고') > 0, pr.user);
  ok('prompt.lines', pr.user.indexOf('2. Bye') > 0, pr.user);

  var pj = C.parseTranslations('```json\n{"translations":[{"i":2,"t":"둘"},{"i":1,"t":"하나"}]}\n```', 2);
  eq('resp.fenced', pj.length, 2);
  eq('resp.order', pj[0].t, '둘');
  eq('resp.array', C.parseTranslations('[{"i":1,"t":"a"}]', 1)[0].t, 'a');
  eq('resp.strings', C.parseTranslations('{"translations":["x","y"]}', 2)[1].t, 'y');
  eq('resp.bad', C.parseTranslations('sorry, I cannot', 2), null);

  /* ---------- zip ---------- */
  eq('crc32', C.crc32(C.utf8Bytes('123456789')), 0xCBF43926);
  var zip = C.makeZip([{ name: 'a.txt', data: 'hello' }, { name: 'b.txt', data: '안녕' }]);
  ok('zip.sig', zip[0] === 0x50 && zip[1] === 0x4b && zip[2] === 3 && zip[3] === 4, 'bad local header');
  ok('zip.eocd', zip.slice(-22)[0] === 0x50 && zip.slice(-22)[1] === 0x4b && zip.slice(-22)[2] === 5 && zip.slice(-22)[3] === 6, 'bad EOCD');
  ok('zip.size', zip.length > 100 && zip.length < 400, 'size=' + zip.length);
  var utf = C.utf8Bytes('한글');
  eq('utf8.len', utf.length, 6);

  /* ---------- misc ---------- */
  eq('escape', C.escapeHtml('<b>"x"</b>'), '&lt;b&gt;&quot;x&quot;&lt;/b&gt;');
  eq('words', C.countWords('One two three'), 3);
  eq('words.cjk', C.countWords('안녕 하세요'), 5);
  eq('lang.en', C.detectLang('Hello there'), 'en');
  eq('lang.ko', C.detectLang('안녕하세요'), 'ko');
  eq('lang.ja', C.detectLang('こんにちは'), 'ja');
  eq('lines.strip', C.cueLines('<i>hi</i>\\Nthere').length, 1);
  ok('targetLangs', C.TARGET_LANGS.length === 16, String(C.TARGET_LANGS.length));
  eq('langLabel', C.langLabel('ja'), '日本語');

  return JSON.stringify({ total: total, pass: total - fails.length, fails: fails.slice(0, 40), zip: zip });
})();
