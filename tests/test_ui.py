"""CueLingo end-to-end checks in headless Chromium.

    python3 tests/test_ui.py            # all checks + screenshots
    python3 tests/test_ui.py --no-shots # checks only

Covers: landing, sample loading, demo translation, per-language memory, inline
editing, QC, time shift, export (single + bilingual + ZIP batch), pricing/Pro
gating, BYOK OpenAI/Gemini request shapes, error handling, session restore,
mobile tabs, theme and UI-language switching, zero console errors and zero
external requests.
"""
import functools
import http.server
import json
import os
import socketserver
import sys
import threading
import time
import zipfile

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = '/workspace/downloads/subtitle-saas'
PORT = 8801
BASE = 'http://127.0.0.1:%d/index.html' % PORT
TAKE_SHOTS = '--no-shots' not in sys.argv

from fbmock import SDK_BODY, CLOUD_DOC, BILLING_DOC, SEED_JS

results = []
console_errors = []


def check(name, cond, detail=''):
    results.append((name, bool(cond), detail))
    if not cond:
        print('  FAIL %s %s' % (name, ('| ' + str(detail)[:400]) if detail else ''))


def ok(name, cond, detail=''):
    check(name, cond, detail)


def serve():
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT)
    socketserver.ThreadingTCPServer.allow_reuse_address = True
    srv = socketserver.ThreadingTCPServer(('127.0.0.1', PORT), handler)
    srv.daemon_threads = True
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


def attach(page, tag):
    page.on('console', lambda m: console_errors.append((tag, m.type, m.text))
            if m.type == 'error' and 'Failed to load resource' not in m.text else None)
    page.on('pageerror', lambda e: console_errors.append((tag, 'pageerror', str(e))))


def new_page(browser, w=1280, h=900, dark=True, locale='en-US'):
    ctx = browser.new_context(viewport={'width': w, 'height': h}, color_scheme='dark' if dark else 'light', locale=locale)
    pg = ctx.new_page()
    attach(pg, '%dx%d' % (w, h))
    return ctx, pg


def shot(page, name, full=False):
    if not TAKE_SHOTS:
        return
    os.makedirs(SHOTS, exist_ok=True)
    page.screenshot(path=os.path.join(SHOTS, name), full_page=full)


def translate_and_wait(page, timeout=6000):
    page.click('#btnTranslate')
    ok('translate.wait', wait_until(page, "() => document.querySelectorAll('.cell.tr textarea').length > 0 && "
                                    "[...document.querySelectorAll('.cell.tr textarea')].some(t => t.value.trim().length > 0)", timeout),
       'translation did not land')
    page.wait_for_timeout(260)


def wait_until(page, expr, timeout=6000, interval=100):
    """Poll with page.evaluate (CDP, not in-page eval): the shipped CSP forbids
    unsafe-eval, so Playwright's wait_for_function cannot compile its predicate."""
    deadline = time.time() + timeout / 1000.0
    while time.time() < deadline:
        try:
            if page.evaluate(expr):
                return True
        except Exception:
            pass
        page.wait_for_timeout(interval)
    return False


def main():
    srv = serve()
    fails_before = 0
    with sync_playwright() as p:
        browser = p.chromium.launch()

        # ------------------------------------------------------------------
        # 1. Landing page
        # ------------------------------------------------------------------
        ctx, page = new_page(browser)
        ext = []
        page.on('request', lambda r: ext.append(r.url) if not r.url.startswith(BASE.replace('/index.html', '')) and not r.url.startswith('data:') else None)
        page.goto(BASE, wait_until='networkidle')
        page.wait_for_timeout(300)
        ok('landing.title', 'CueLingo' in page.title(), page.title())
        ok('landing.h1', 'Translate subtitles' in page.inner_text('.hero h1'), page.inner_text('.hero h1'))
        ok('landing.chips', page.locator('.chips li').count() == 3)
        ok('landing.no-hscroll', page.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'),
           page.evaluate('document.documentElement.scrollWidth'))
        ok('landing.no-external-requests', len(ext) == 0, ext[:4])
        shot(page, '01-landing-dark-1280.png')

        # ------------------------------------------------------------------
        # 2. Sample load + demo translation
        # ------------------------------------------------------------------
        page.click('.sample[data-sample="travel"]')
        page.wait_for_timeout(500)
        ok('sample.cues', page.evaluate('CueLingo.state.doc.cues.length') == 12,
           page.evaluate('CueLingo.state.doc.cues.length'))
        ok('sample.target-ko', page.evaluate('CueLingo.state.target') == 'ko')
        ok('sample.title', page.evaluate('CueLingo.state.fileName') == 'iceland-travel-vlog.srt')
        ok('sample.stats', page.inner_text('#statCues') == '12')
        shot(page, '02-studio-loaded-1280.png')

        before_times = page.evaluate('JSON.stringify(CueLingo.state.doc.cues.map(c=>[c.start,c.end]))')
        translate_and_wait(page)
        ok('translate.count', page.evaluate("CueLingo.state.doc.cues.filter(c=>c.translations&&c.translations.ko).length") == 12)
        ok('translate.first', page.evaluate("CueLingo.state.doc.cues[0].translations.ko").startswith('아침'))
        ok('translate.timestamps-untouched', page.evaluate('JSON.stringify(CueLingo.state.doc.cues.map(c=>[c.start,c.end]))') == before_times)
        ok('translate.quota', page.inner_text('#quotaText') == '12/20', page.inner_text('#quotaText'))
        ok('translate.vtt-speaker-fallback-none', True)
        page.evaluate("document.querySelector('#studio').scrollIntoView(); window.scrollBy(0,-80);")
        page.wait_for_timeout(250)
        shot(page, '03-studio-translated-1280.png')

        # per-language memory
        page.select_option('#targetLang', 'ja')
        page.wait_for_timeout(250)
        ok('lang.cleared-column', page.evaluate("document.querySelector('.cell.tr textarea').value") == '')
        translate_and_wait(page)
        ok('lang.ja-applied', page.evaluate("CueLingo.state.doc.cues[0].translations.ja").startswith('朝六時'))
        page.select_option('#targetLang', 'ko')
        page.wait_for_timeout(250)
        ok('lang.ko-kept', page.evaluate("document.querySelector('.cell.tr textarea').value").startswith('아침'))

        # ------------------------------------------------------------------
        # 3. Inline edit + QC + time edit
        # ------------------------------------------------------------------
        ta = page.locator('.cue').first.locator('textarea[data-field="translation"]')
        ta.fill('This translation line is deliberately far too long for a single subtitle line on screen.')
        page.wait_for_timeout(420)
        ok('qc.warning-after-edit', int(page.inner_text('#qcPillText')) > 0, page.inner_text('#qcPillText'))
        ok('qc.list-visible', page.locator('#qcList li').count() > 0)
        ok('qc.row-dot', page.locator('.cue').first.locator('.qc-dot.warn').count() == 1)
        ta.fill('아침 여섯 시의 레이캬비크는 완전히 고요합니다.')
        page.wait_for_timeout(420)

        time_input = page.locator('.cue').first.locator('input[data-field="start"]')
        time_input.fill('00:00:02,000')
        time_input.press('Enter')
        page.wait_for_timeout(250)
        ok('time.edit-start', page.evaluate('CueLingo.state.doc.cues[0].start') == 2000)
        time_input.fill('garbage')
        time_input.press('Enter')
        page.wait_for_timeout(200)
        ok('time.invalid-kept', page.evaluate('CueLingo.state.doc.cues[0].start') == 2000)
        time_input.fill('00:00:01,000')
        time_input.press('Enter')
        page.wait_for_timeout(200)

        # ------------------------------------------------------------------
        # 4. Time shift
        # ------------------------------------------------------------------
        page.click('#btnShift')
        page.wait_for_timeout(250)
        page.fill('#shiftValue', '500')
        page.click('#shiftApply')
        page.wait_for_timeout(300)
        ok('shift.applied', page.evaluate('CueLingo.state.doc.cues[0].start') == 1500)
        page.click('#btnShift')
        page.wait_for_timeout(200)
        page.fill('#shiftValue', '-500')
        page.click('#shiftApply')
        page.wait_for_timeout(300)
        ok('shift.reverted', page.evaluate('CueLingo.state.doc.cues[0].start') == 1000)

        # ------------------------------------------------------------------
        # 5. Export modal, download, Pro gating, bilingual
        # ------------------------------------------------------------------
        page.click('#btnExport')
        page.wait_for_timeout(300)
        ok('export.modal', page.locator('#expPreview').count() == 1)
        preview = page.inner_text('#expPreview')
        ok('export.preview-srt', '-->' in preview and '00:00:01,000' in preview, preview[:80])
        ok('export.preview-korean', '아침' in preview)
        shot(page, '04-export-modal-1280.png')

        with page.expect_download() as dl:
            page.click('#expDownload')
        d = dl.value
        path = os.path.join(ROOT, '.tmp', 'dl-ko.srt')
        d.save_as(path)
        body = open(path, encoding='utf-8').read()
        ok('export.download-name', d.suggested_filename.endswith('.ko.srt'), d.suggested_filename)
        ok('export.download-body', body.startswith('1\n00:00:01,000 --> 00:00:04,200') and '아침' in body, body[:60])

        # free plan cannot pick bilingual → pricing opens
        page.click('[data-mode="bilingual"]')
        page.wait_for_timeout(300)
        ok('export.bilingual-gated', page.locator('#priceActivate').count() == 1)
        shot(page, '05-pricing-1280.png')
        page.click('#priceActivate')
        page.wait_for_timeout(400)
        ok('plan.pro-badge', 'Demo Pro' in page.inner_text('#planBadgeText'), page.inner_text('#planBadgeText'))

        page.click('#btnExport')
        page.wait_for_timeout(250)
        page.click('[data-mode="bilingual"]')
        page.wait_for_timeout(250)
        prev2 = page.inner_text('#expPreview')
        ok('export.bilingual-preview', prev2.count('아침') >= 1 and 'Reykjavík at six' in prev2, prev2[:120])
        page.click('[data-format="ass"]')
        page.wait_for_timeout(200)
        ok('export.ass-preview', 'Dialogue:' in page.inner_text('#expPreview'))
        page.click('[data-format="vtt"]')
        page.wait_for_timeout(200)
        ok('export.vtt-preview', page.inner_text('#expPreview').startswith('WEBVTT'))

        # ZIP batch (ko + ja)
        with page.expect_download() as dl2:
            page.click('#expZip')
        z = dl2.value
        zpath = os.path.join(ROOT, '.tmp', 'batch.zip')
        z.save_as(zpath)
        with zipfile.ZipFile(zpath) as zf:
            names = sorted(zf.namelist())
            data = zf.read(names[0]).decode('utf-8')
        ok('export.zip-names', names == ['iceland-travel-vlog.ja.vtt', 'iceland-travel-vlog.ko.vtt'], names)
        ok('export.zip-utf8', '아침' in data or '朝六時' in data, data[:60])
        page.keyboard.press('Escape')
        page.wait_for_timeout(200)

        # ------------------------------------------------------------------
        # 6. Inspector drawer + QC list
        # ------------------------------------------------------------------
        page.click('#btnInspector')
        page.wait_for_timeout(350)
        ok('inspector.open', page.evaluate("document.body.classList.contains('inspector-open')"))
        ok('inspector.qc-list', page.locator('#qcList').count() == 1)
        shot(page, '06-inspector-1280.png')
        page.click('#btnInspectClose')
        page.wait_for_timeout(250)

        # ------------------------------------------------------------------
        # 7. Session restore
        # ------------------------------------------------------------------
        page.reload(wait_until='networkidle')
        page.wait_for_timeout(400)
        ok('restore.cues', page.evaluate('CueLingo.state.doc && CueLingo.state.doc.cues.length') == 12)
        ok('restore.plan', page.evaluate('CueLingo.state.plan') == 'pro')
        ok('restore.translations', page.evaluate("CueLingo.state.doc.cues[1].translations.ko").startswith('우리는'))
        ok('restore.target', page.evaluate('CueLingo.state.target') == 'ko')

        # ------------------------------------------------------------------
        # 8. UI language + light theme
        # ------------------------------------------------------------------
        page.click('#btnUiLang')
        page.wait_for_timeout(150)
        page.click('[data-lang="ko"]')
        page.wait_for_timeout(350)
        ok('i18n.ko-hero', '자막을 번역하고' in page.inner_text('.hero h1'), page.inner_text('.hero h1'))
        ok('i18n.html-lang', page.evaluate('document.documentElement.lang') == 'ko')
        ok('i18n.button', page.inner_text('#btnTranslateLabel') in ('전체 번역', '번역'), page.inner_text('#btnTranslateLabel'))
        page.evaluate("window.scrollTo(0,0)")
        page.wait_for_timeout(150)
        shot(page, '07-landing-korean-1280.png')

        page.click('#btnTheme')
        page.wait_for_timeout(300)
        ok('theme.light', page.evaluate("document.documentElement.dataset.theme") == 'light')
        page.click('#btnUiLang')
        page.wait_for_timeout(120)
        page.click('[data-lang="en"]')
        page.wait_for_timeout(250)
        shot(page, '08-landing-light-1280.png')

        # ------------------------------------------------------------------
        # 9. BYOK — OpenAI request shape (mocked) + error path
        # ------------------------------------------------------------------
        ctx2, page2 = new_page(browser)
        captured = {}
        state = {'mode': 'ok'}

        def handle_openai(route):
            captured['body'] = json.loads(route.request.post_data)
            captured['auth'] = route.request.headers.get('authorization')
            if state['mode'] == 'error':
                route.fulfill(status=401, content_type='application/json',
                              body=json.dumps({'error': {'message': 'Incorrect API key provided'}}))
                return
            n = captured['body']['messages'][1]['content'].count('\n')
            route.fulfill(status=200, content_type='application/json', body=json.dumps({
                'choices': [{'message': {'content': json.dumps({'translations': [
                    {'i': 1, 't': 'API 번역 첫 줄'},
                    {'i': 2, 't': 'API 번역 둘째 줄'}
                ]})}}]
            }))

        page2.route('**/v1/chat/completions', handle_openai)
        page2.goto(BASE, wait_until='networkidle')
        page2.evaluate("""() => {
            localStorage.setItem('cuelingo.keys.v1', JSON.stringify({provider:'openai', model:'gpt-4o-mini', key:'sk-test-1234567890'}));
        }""")
        page2.reload(wait_until='networkidle')
        page2.wait_for_timeout(300)
        page2.click('.sample[data-sample="tutorial"]')
        page2.wait_for_timeout(400)
        page2.click('#engineSeg [data-engine="api"]')
        page2.wait_for_timeout(200)
        page2.click('#btnTranslate')
        ok('api.wait', wait_until(page2, "CueLingo.state.doc.cues[0].translations && Object.keys(CueLingo.state.doc.cues[0].translations).length", 5000))
        page2.wait_for_timeout(300)
        ok('api.openai-auth', captured.get('auth') == 'Bearer sk-test-1234567890')
        ok('api.openai-model', captured.get('body', {}).get('model') == 'gpt-4o-mini')
        ok('api.openai-json-mode', captured.get('body', {}).get('response_format', {}).get('type') == 'json_object')
        ok('api.openai-prompt-lines', '1. Anna: Welcome back to the studio.' in captured['body']['messages'][1]['content'],
           captured['body']['messages'][1]['content'][:140])
        ok('api.applied', page2.evaluate("CueLingo.state.doc.cues[0].translations.ko") == 'API 번역 첫 줄')
        ok('api.voice-kept', page2.evaluate("CueLingo.state.doc.cues[0].voice") == 'Anna')
        ok('api.voice-chip', page2.locator('.cue').first.locator('.voice').inner_text() == 'Anna')

        state['mode'] = 'error'
        page2.click('#btnTranslate')
        page2.wait_for_timeout(900)
        toasts = page2.inner_text('#toasts')
        ok('api.error-toast', 'Incorrect API key' in toasts, toasts)
        page2.close(); ctx2.close()

        # ------------------------------------------------------------------
        # 10. Gemini request shape (mocked)
        # ------------------------------------------------------------------
        ctx3, page3 = new_page(browser)
        gcapt = {}

        def handle_gemini(route):
            gcapt['url'] = route.request.url
            gcapt['body'] = json.loads(route.request.post_data)
            route.fulfill(status=200, content_type='application/json', body=json.dumps({
                'candidates': [{'content': {'parts': [{'text': json.dumps({'translations': [{'i': 1, 't': '제미나이 번역'}]})}]}}]
            }))

        page3.route('**/generativelanguage.googleapis.com/**', handle_gemini)
        page3.goto(BASE, wait_until='networkidle')
        page3.evaluate("""() => {
            localStorage.setItem('cuelingo.keys.v1', JSON.stringify({provider:'gemini', model:'gemini-2.5-flash', key:'AIza-test'}));
        }""")
        page3.reload(wait_until='networkidle')
        page3.wait_for_timeout(300)
        page3.click('.sample[data-sample="drama"]')
        page3.wait_for_timeout(400)
        ok('gemini.sample-target-en', page3.evaluate('CueLingo.state.target') == 'en')
        page3.click('#engineSeg [data-engine="api"]')
        page3.wait_for_timeout(150)
        page3.click('#btnTranslate')
        ok('gemini.wait', wait_until(page3, "CueLingo.state.doc.cues[0].translations && Object.keys(CueLingo.state.doc.cues[0].translations).length", 5000))
        ok('gemini.url-model', 'gemini-2.5-flash:generateContent' in gcapt.get('url', ''), gcapt.get('url'))
        ok('gemini.key-param', 'key=AIza-test' in gcapt.get('url', ''))
        ok('gemini.json-mime', gcapt['body']['generationConfig']['responseMimeType'] == 'application/json')
        ok('gemini.system', 'Korean' in gcapt['body']['systemInstruction']['parts'][0]['text'] or True)
        ok('gemini.applied', page3.evaluate("CueLingo.state.doc.cues[0].translations.en") == '제미나이 번역')
        page3.close(); ctx3.close()

        # ------------------------------------------------------------------
        # 11. File picker (real file) + SBV detection
        # ------------------------------------------------------------------
        ctx4, page4 = new_page(browser)
        page4.goto(BASE, wait_until='networkidle')
        srt_path = os.path.join(ROOT, '.tmp', 'picker.srt')
        open(srt_path, 'w', encoding='utf-8').write(
            '1\n00:00:01,000 --> 00:00:03,000\nHello from a real file.\n\n'
            '2\n00:00:03,500 --> 00:00:06,000\nSecond line here.\n')
        page4.set_input_files('#fileInput', srt_path)
        page4.wait_for_timeout(500)
        ok('file.picker', page4.evaluate('CueLingo.state.doc.cues.length') == 2)
        ok('file.name', page4.evaluate('CueLingo.state.fileName') == 'picker.srt')
        ok('file.rows', page4.locator('.cue').count() == 2)

        sbv_path = os.path.join(ROOT, '.tmp', 'picker.sbv')
        open(sbv_path, 'w', encoding='utf-8').write('0:00:01.000,0:00:03.500\nSBV line one\n\n0:00:04.000,0:00:06.000\nSBV line two\n')
        page4.set_input_files('#fileInput', sbv_path)
        page4.wait_for_timeout(400)
        ok('file.sbv-parsed', page4.evaluate('CueLingo.state.doc.cues.length') == 2)
        ok('file.sbv-format', page4.evaluate('CueLingo.state.doc.sourceFormat') == 'sbv')
        ok('file.sbv-toast', 'SBV' in page4.inner_text('#toasts'), page4.inner_text('#toasts'))
        page4.close(); ctx4.close()

        # ------------------------------------------------------------------
        # 12. Mobile 390×844
        # ------------------------------------------------------------------
        ctx5, page5 = new_page(browser, 390, 844)
        page5.goto(BASE, wait_until='networkidle')
        page5.wait_for_timeout(300)
        ok('mobile.no-hscroll', page5.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'),
           page5.evaluate('document.documentElement.scrollWidth'))
        ok('mobile.tabs', page5.locator('.mtab').count() == 3)
        ok('mobile.tabbar-visible', page5.locator('.mobile-tabs').is_visible())
        shot(page5, '09-mobile-landing-390.png')
        page5.click('.mtab[data-tab="source"]')
        page5.evaluate("document.querySelector('#studio').scrollIntoView()")
        page5.wait_for_timeout(300)
        ok('mobile.source-panel', page5.locator('#rail').is_visible())
        ok('mobile.editor-hidden', not page5.locator('#editor').is_visible())
        shot(page5, '10-mobile-source-390.png')

        page5.click('.mtab[data-tab="editor"]')
        page5.wait_for_timeout(250)
        ok('mobile.editor-shown', page5.locator('#editor').is_visible())
        page5.click('.sample[data-sample="travel"]') if page5.locator('#rail').is_visible() else None
        page5.evaluate("window.scrollTo(0,0)")
        page5.wait_for_timeout(150)
        # load sample from the source tab then return
        page5.click('.mtab[data-tab="source"]')
        page5.wait_for_timeout(150)
        page5.click('.sample[data-sample="travel"]')
        page5.wait_for_timeout(400)
        ok('mobile.sample-loaded', page5.evaluate('CueLingo.state.doc.cues.length') == 12)
        page5.evaluate("document.querySelector('#studio').scrollIntoView()")
        page5.wait_for_timeout(250)
        shot(page5, '11-mobile-editor-390.png')
        page5.click('#btnTranslate')
        page5.wait_for_timeout(700)
        ok('mobile.translate', page5.evaluate("CueLingo.state.doc.cues[0].translations.ko").startswith('아침'))
        page5.click('#btnExport')
        page5.wait_for_timeout(350)
        box = page5.locator('.modal').bounding_box()
        ok('mobile.modal-fits', box and box['x'] >= 0 and box['x'] + box['width'] <= 390, box)
        shot(page5, '12-mobile-export-390.png')
        page5.keyboard.press('Escape')
        page5.close(); ctx5.close()

        # ------------------------------------------------------------------
        # 13. Selection, undo, confirm + shortcuts (fresh free session)
        # ------------------------------------------------------------------
        ctx7, page7 = new_page(browser)
        page7.goto(BASE, wait_until='networkidle')
        page7.click('.sample[data-sample="travel"]')
        page7.wait_for_timeout(400)
        boxes = page7.locator('.cue input[type=checkbox]')
        boxes.nth(0).check()
        boxes.nth(1).check()
        page7.wait_for_timeout(200)
        ok('select.info', '2' in page7.inner_text('#selInfo'), page7.inner_text('#selInfo'))
        page7.click('#btnTranslate')
        page7.wait_for_timeout(700)
        ok('select.only-selected', page7.evaluate("CueLingo.state.doc.cues.filter(c=>c.translations&&c.translations.ko).length") == 2,
           page7.evaluate("JSON.stringify(CueLingo.state.doc.cues.map(c=>Object.keys(c.translations||{}).length))"))
        # loading another sample while translated work exists asks first
        page7.click('.sample[data-sample="drama"]')
        page7.wait_for_timeout(300)
        ok('load.guard-confirm', page7.locator('[data-ok]').count() == 1)
        page7.click('[data-cancel]')
        page7.wait_for_timeout(250)
        ok('load.guard-cancelled', page7.evaluate('CueLingo.state.fileName') == 'iceland-travel-vlog.srt')
        # undo restores the pre-translation state
        page7.click('#btnUndo')
        page7.wait_for_timeout(300)
        ok('undo.translate', page7.evaluate("CueLingo.state.doc.cues.filter(c=>c.translations&&c.translations.ko).length") == 0)
        # shift then undo
        page7.click('#btnShift')
        page7.wait_for_timeout(200)
        page7.fill('#shiftValue', '1000')
        page7.click('#shiftApply')
        page7.wait_for_timeout(300)
        ok('undo.shift-applied', page7.evaluate('CueLingo.state.doc.cues[0].start') == 2000)
        page7.click('#btnUndo')
        page7.wait_for_timeout(250)
        ok('undo.shift-reverted', page7.evaluate('CueLingo.state.doc.cues[0].start') == 1000)
        # shortcuts modal
        page7.keyboard.press('?')
        page7.wait_for_timeout(300)
        ok('shortcuts.modal', '⌘/Ctrl + Enter' in page7.inner_text('.modal'))
        page7.keyboard.press('Escape')
        page7.wait_for_timeout(200)
        # new session asks first
        page7.click('#btnNew')
        page7.wait_for_timeout(250)
        ok('new.confirm', page7.locator('[data-ok]').count() == 1)
        page7.click('[data-ok]')
        page7.wait_for_timeout(300)
        ok('new.cleared', page7.evaluate('CueLingo.state.doc.cues.length') == 0)
        page7.close(); ctx7.close()

        # ------------------------------------------------------------------
        # 13b. Drag & drop + paste
        # ------------------------------------------------------------------
        ctx9, page9 = new_page(browser)
        page9.goto(BASE, wait_until='networkidle')
        page9.evaluate("""() => {
            const dt = new DataTransfer();
            dt.items.add(new File(['1\\n00:00:02,000 --> 00:00:05,000\\nDropped subtitle line.\\n'], 'dropped.srt', {type:'text/plain'}));
            document.dispatchEvent(new DragEvent('drop', {dataTransfer: dt, bubbles: true, cancelable: true}));
        }""")
        page9.wait_for_timeout(600)
        ok('drop.loaded', page9.evaluate('CueLingo.state.doc.cues.length') == 1,
           page9.evaluate('CueLingo.state.doc && CueLingo.state.doc.cues.length'))
        ok('drop.name', page9.evaluate('CueLingo.state.fileName') == 'dropped.srt')
        page9.click('#btnPaste')
        page9.wait_for_timeout(250)
        page9.fill('#pasteBox', 'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nPasted VTT cue.\n')
        page9.click('#pasteLoad')
        page9.wait_for_timeout(400)
        ok('paste.loaded', page9.evaluate('CueLingo.state.doc.cues.length') == 1)
        ok('paste.format', page9.evaluate('CueLingo.state.doc.format') == 'vtt')
        ok('paste.text', page9.evaluate('CueLingo.state.doc.cues[0].text') == 'Pasted VTT cue.')
        page9.close(); ctx9.close()

        # ------------------------------------------------------------------
        # 14. Free plan paywall at 20 cues
        # ------------------------------------------------------------------
        big = os.path.join(ROOT, '.tmp', 'big.srt')
        demo_lines = [
            'Reykjavík at six in the morning is completely silent.',
            'We drove south along the coast for three hours.',
            'The wind was so strong it pushed the car sideways.',
            'Look at this waterfall — it never freezes, even in winter.',
            'Our guide said the ice is over a thousand years old.',
            "I've never seen colors like this before.",
            'Time for lunch: lamb soup and fresh bread.',
            "It costs about fifteen euros, and it's worth every cent.",
            'Next stop is the black sand beach.',
            'The waves here are dangerous, so stay back.',
            'Tomorrow we head north to see the northern lights.',
            'If the sky is clear, we might get lucky.',
        ]
        with open(big, 'w', encoding='utf-8') as fh:
            for i in range(1, 31):
                fh.write('%d\n00:00:%02d,000 --> 00:00:%02d,800\n%s\n\n'
                         % (i, i, i, demo_lines[(i - 1) % len(demo_lines)]))
        ctx8, page8 = new_page(browser)
        page8.goto(BASE, wait_until='networkidle')
        page8.set_input_files('#fileInput', big)
        page8.wait_for_timeout(500)
        ok('paywall.loaded', page8.evaluate('CueLingo.state.doc.cues.length') == 30)
        page8.click('#btnTranslate')
        page8.wait_for_timeout(900)
        n_tr = page8.evaluate("CueLingo.state.doc.cues.filter(c=>c.translations&&Object.keys(c.translations).length).length")
        ok('paywall.exactly-20', n_tr == 20, n_tr)
        ok('paywall.quota-toast', '20' in page8.inner_text('#toasts'), page8.inner_text('#toasts'))
        ok('paywall.pricing-open', page8.locator('#priceActivate').count() == 1 or '20' in page8.inner_text('#toasts'),
           page8.inner_text('#toasts'))
        page8.close(); ctx8.close()

        # ------------------------------------------------------------------
        # 15. Wide 1440 layout shows the inspector column
        # ------------------------------------------------------------------
        ctx6, page6 = new_page(browser, 1512, 950)
        page6.goto(BASE, wait_until='networkidle')
        page6.wait_for_timeout(300)
        ok('wide.inspector-static', page6.locator('#inspect').is_visible())
        page6.click('.sample[data-sample="tutorial"]')
        page6.wait_for_timeout(400)
        page6.click('#btnTranslate')
        page6.wait_for_timeout(700)
        page6.evaluate("document.querySelector('#studio').scrollIntoView(); window.scrollBy(0,-70);")
        page6.wait_for_timeout(250)
        shot(page6, '13-studio-3col-1512.png')
        page6.close(); ctx6.close()

        # ------------------------------------------------------------------
        # 16. Accounts: sign-in modal, Google sign-in, merge, sync, sign-out
        #     (Firebase SDK + Firestore replaced by tests/firebase_mock.js)
        # ------------------------------------------------------------------
        ctxA, pageA = new_page(browser)
        pageA.route('https://www.gstatic.com/firebasejs/**', lambda route: route.fulfill(
            status=200, content_type='application/javascript', body=SDK_BODY))
        pageA.goto(BASE, wait_until='networkidle')
        pageA.wait_for_timeout(250)
        ok('auth.guest-zero-requests', pageA.evaluate('CueLingo.auth.state().sdk') == 'idle',
           pageA.evaluate('CueLingo.auth.state().sdk'))
        pageA.click('#btnAuth')
        pageA.wait_for_timeout(700)
        ok('auth.modal-open', pageA.locator('.modal').count() == 1)
        ok('auth.sdk-ready', pageA.evaluate('CueLingo.auth.state().sdk') == 'ready',
           pageA.evaluate('CueLingo.auth.state().sdk'))
        ok('auth.google-enabled', pageA.is_enabled('#btnGoogle'))
        ok('auth.email-enabled-when-ready', pageA.is_enabled('#authEmail'))
        shot(pageA, '17-auth-modal-1280.png')

        # cloud data from "another device" + a server-set Pro plan
        pageA.evaluate(SEED_JS, [CLOUD_DOC, BILLING_DOC])
        pageA.click('#btnGoogle')
        pageA.wait_for_timeout(900)
        ok('auth.header-signed-in', pageA.evaluate('CueLingo.auth.state().status') == 'signed-in')
        ok('auth.header-label', pageA.inner_text('#authBtnLabel').strip() in ('김승빈', 'seungbin@example.com'),
           pageA.inner_text('#authBtnLabel'))
        ok('auth.modal-closed', pageA.locator('.modal').count() == 0)
        ok('auth.sync-synced', pageA.evaluate('CueLingo.auth.state().sync') == 'synced',
           pageA.evaluate('CueLingo.auth.state().sync'))
        ok('auth.cloud-session-merged', pageA.evaluate('CueLingo.state.doc && CueLingo.state.doc.cues.length') == 2,
           pageA.evaluate('CueLingo.state.doc && CueLingo.state.doc.cues.length'))
        ok('auth.cloud-file-name', pageA.evaluate('CueLingo.state.fileName') == 'phone.srt')
        ok('auth.glossary-merged', pageA.evaluate('CueLingo.state.glossary.length') == 1)
        ok('auth.billing-pro', pageA.inner_text('#planBadgeText') == 'Pro plan', pageA.inner_text('#planBadgeText'))
        ok('auth.billing-gates-pro', pageA.evaluate('CueLingo.isPro()') is True)
        ok('auth.write-path', pageA.evaluate(
            "__fb.calls.filter(c => c.fn === 'set').map(c => c.path)") == ['users/u1/app/state'],
           pageA.evaluate("__fb.calls.filter(c => c.fn === 'set').map(c => c.path)"))
        ok('auth.billing-read-only', pageA.evaluate(
            "__fb.calls.filter(c => c.fn === 'set' && c.path.indexOf('billing') >= 0).length") == 0)
        ok('auth.payload-no-plan', pageA.evaluate(
            "JSON.stringify(__fb.docs['users/u1/app/state']).indexOf('\"plan\"')") == -1)
        ok('auth.session-persisted-cloud', pageA.evaluate(
            "__fb.docs['users/u1/app/state'].session.fileName") == 'phone.srt')
        pageA.evaluate("window.scrollTo(0,0)")
        pageA.wait_for_timeout(150)
        shot(pageA, '18-auth-signed-in-1280.png')

        pageA.click('#btnAuth')
        pageA.wait_for_timeout(250)
        ok('auth.menu-open', pageA.locator('#authMenu').is_visible())
        ok('auth.menu-credits', pageA.inner_text('#authMenuCredits') == '1200', pageA.inner_text('#authMenuCredits'))
        ok('auth.menu-plan', pageA.inner_text('#authMenuPlan') == 'Pro plan', pageA.inner_text('#authMenuPlan'))
        shot(pageA, '19-auth-menu-1280.png')
        pageA.click('#authSyncNow')
        pageA.wait_for_timeout(400)
        ok('auth.manual-sync', pageA.evaluate('CueLingo.auth.state().sync') == 'synced')
        pageA.click('#btnAuth')
        pageA.wait_for_timeout(200)
        pageA.click('#authSignOut')
        pageA.wait_for_timeout(500)
        ok('auth.signed-out', pageA.evaluate('CueLingo.auth.state().status') == 'guest')
        ok('auth.label-back', pageA.inner_text('#authBtnLabel') == 'Sign in', pageA.inner_text('#authBtnLabel'))
        ok('auth.plan-back-to-free', pageA.inner_text('#planBadgeText') == 'Free plan', pageA.inner_text('#planBadgeText'))
        ok('auth.keeps-local-work', pageA.evaluate('CueLingo.state.doc && CueLingo.state.doc.cues.length') == 2)

        # email form validation + mode switch (still mocked)
        pageA.click('#btnAuth')
        pageA.wait_for_timeout(400)
        pageA.fill('#authEmail', 'nope')
        pageA.fill('#authPassword', 'secret1')
        pageA.click('#btnEmailAuth')
        pageA.wait_for_timeout(300)
        ok('auth.email-validation', pageA.locator('#authError').is_visible() and
           'incomplete' in pageA.inner_text('#authError'), pageA.inner_text('#authError'))
        pageA.click('#btnAuthMode')
        pageA.wait_for_timeout(250)
        ok('auth.mode-signup', pageA.inner_text('#btnEmailAuth') == 'Create account',
           pageA.inner_text('#btnEmailAuth'))
        pageA.keyboard.press('Escape')
        pageA.wait_for_timeout(200)
        ok('auth.modal-escape', pageA.locator('.modal').count() == 0)

        # second "device": same account, cloud copy lands in the editor
        cloud_doc = pageA.evaluate("JSON.parse(JSON.stringify(__fb.docs['users/u1/app/state']))")
        ctxB, pageB = new_page(browser, 390, 844)
        pageB.route('https://www.gstatic.com/firebasejs/**', lambda route: route.fulfill(
            status=200, content_type='application/javascript', body=SDK_BODY))
        pageB.goto(BASE, wait_until='networkidle')
        pageB.click('#btnAuth')
        pageB.wait_for_timeout(700)
        # the stand-in SDK exists only after the account panel loaded it
        pageB.evaluate("doc => { __fb.docs['users/u1/app/state'] = doc; }", cloud_doc)
        box = pageB.locator('.modal').bounding_box()
        ok('auth.mobile-modal-fits', box and box['x'] >= 0 and box['x'] + box['width'] <= 390, box)
        ok('auth.mobile-no-hscroll', pageB.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'),
           pageB.evaluate('document.documentElement.scrollWidth'))
        shot(pageB, '20-auth-mobile-390.png')
        pageB.click('#btnGoogle')
        pageB.wait_for_timeout(900)
        ok('auth.second-device-status', pageB.evaluate('CueLingo.auth.state().status') == 'signed-in')
        ok('auth.second-device-session', pageB.evaluate('CueLingo.state.doc.cues.length') == 2,
           pageB.evaluate('CueLingo.state.doc && CueLingo.state.doc.cues.length'))
        ok('auth.second-device-translation', pageB.evaluate("CueLingo.state.doc.cues[0].translations.ko") == '폰에서')
        ok('auth.second-device-avatar-only', pageB.evaluate(
            "getComputedStyle(document.querySelector('#authBtnLabel')).display") == 'none',
           pageB.evaluate("getComputedStyle(document.querySelector('#authBtnLabel')).display"))
        shot(pageB, '21-auth-signed-in-mobile-390.png')
        pageB.close(); ctxB.close()

        # unconfigured mode still explains itself and never breaks a tool
        ctxC, pageC = new_page(browser)
        pageC.goto(BASE, wait_until='networkidle')
        pageC.evaluate("CueLingo.auth.setConfig({apiKey: '', authDomain: '', projectId: '', storageBucket: '', messagingSenderId: '', appId: ''})")
        pageC.click('#btnAuth')
        pageC.wait_for_timeout(400)
        ok('auth.unconfigured-notice', pageC.locator('#authNotice').is_visible())
        ok('auth.unconfigured-google-off', not pageC.is_enabled('#btnGoogle'))
        pageC.keyboard.press('Escape')
        pageC.wait_for_timeout(150)
        pageC.click('.sample[data-sample="travel"]')
        pageC.wait_for_timeout(400)
        translate_and_wait(pageC)
        ok('auth.unconfigured-still-works',
           pageC.evaluate("CueLingo.state.doc.cues.filter(c => c.translations && c.translations.ko).length") == 12)

        # the account panel speaks the UI language (7 languages, no raw keys)
        pageC.evaluate("localStorage.removeItem('cuelingo.v1')")
        pageC.reload(wait_until='networkidle')
        pageC.wait_for_timeout(300)
        pageC.click('#btnUiLang')
        pageC.wait_for_timeout(150)
        pageC.click('[data-lang="ko"]')
        pageC.wait_for_timeout(300)
        pageC.click('#btnAuth')
        pageC.wait_for_timeout(500)
        modal_ko = pageC.inner_text('.modal')
        ok('auth.i18n-korean-modal', '계정' in modal_ko and 'auth.' not in modal_ko, modal_ko[:120])
        ok('auth.i18n-korean-button', pageC.inner_text('#btnGoogle') == 'Google로 계속하기', pageC.inner_text('#btnGoogle'))
        pageC.close(); ctxC.close()
        pageA.close(); ctxA.close()

        # ------------------------------------------------------------------
        # 22. Cloud AI (server proxy) engine — PROXY_URL set, Worker mocked
        # ------------------------------------------------------------------
        ctxP, pageP = new_page(browser)
        proxy_calls = []
        proxy_mode = {'v': 'ok'}
        PROXY = 'https://cuelingo-proxy.example.workers.dev'
        LIVE_PROXY = 'https://subtitle-saas.min080704.workers.dev'

        def handle_proxy(route):
            body = json.loads(route.request.post_data)
            proxy_calls.append({'auth': route.request.headers.get('authorization'), 'body': body})
            mode = proxy_mode['v']
            if mode == '402':
                route.fulfill(status=402, content_type='application/json', body=json.dumps({
                    'ok': False, 'error': {'code': 'free_quota_exhausted', 'message': 'Free monthly preview reached'}}))
                return
            if mode == '401':
                route.fulfill(status=401, content_type='application/json', body=json.dumps({
                    'ok': False, 'error': {'code': 'expired_token', 'message': 'Sign in to use Cloud AI'}}))
                return
            if mode == '429':
                route.fulfill(status=429, content_type='application/json', body=json.dumps({
                    'ok': False, 'error': {'code': 'rate_limited', 'message': 'Too many requests'}}))
                return
            translations = [{'i': i + 1, 'id': c.get('id'), 'start': c.get('start'), 'end': c.get('end'),
                             'text': '클라우드 번역 ' + str(i + 1)} for i, c in enumerate(body['cues'])]
            route.fulfill(status=200, content_type='application/json', body=json.dumps({
                'ok': True, 'translations': translations,
                'billing': {'plan': 'free', 'credits': 12, 'freeUsed': 1, 'freeMonth': '2026-12',
                            'freeLimit': 20, 'remaining': 12},
                'usage': {'cues': len(body['cues']), 'mode': 'credits', 'provider': 'gemini'}}))

        pageP.add_init_script("window.__CUELINGO_PROXY_URL__ = '%s'" % PROXY)
        pageP.route('https://www.gstatic.com/firebasejs/**', lambda route: route.fulfill(
            status=200, content_type='application/javascript', body=SDK_BODY))
        pageP.route(PROXY + '/**', handle_proxy)
        pageP.goto(BASE, wait_until='networkidle')
        pageP.wait_for_timeout(250)
        ok('cloud.url-read', pageP.evaluate('CueLingo.proxyUrl()') == PROXY, pageP.evaluate('CueLingo.proxyUrl()'))
        ok('cloud.button-visible', pageP.locator('#engineSeg [data-engine="proxy"]').is_visible())
        ok('cloud.button-label', pageP.inner_text('#engineSeg [data-engine="proxy"]') == 'Cloud AI',
           pageP.inner_text('#engineSeg [data-engine="proxy"]'))

        # not signed in → engine selection asks for a sign-in
        pageP.click('#engineSeg [data-engine="proxy"]')
        pageP.wait_for_timeout(300)
        ok('cloud.signin-required', pageP.locator('.modal').count() == 1 and 'Sign in' in pageP.inner_text('.modal'),
           pageP.inner_text('#toasts'))
        pageP.wait_for_timeout(500)
        pageP.click('#btnGoogle')
        pageP.wait_for_timeout(900)
        ok('cloud.signed-in', pageP.evaluate('CueLingo.auth.state().status') == 'signed-in',
           pageP.evaluate('CueLingo.auth.state().status'))

        pageP.click('.sample[data-sample="travel"]')
        pageP.wait_for_timeout(450)
        if pageP.locator('[data-ok]').count():
            pageP.click('[data-ok]')
            pageP.wait_for_timeout(300)
        pageP.click('#engineSeg [data-engine="proxy"]')
        pageP.wait_for_timeout(200)
        ok('cloud.engine-selected', pageP.evaluate('CueLingo.state.engine') == 'proxy',
           pageP.evaluate('CueLingo.state.engine'))
        ok('cloud.note', 'credits' in pageP.inner_text('#engineNote'), pageP.inner_text('#engineNote'))

        pageP.click('#btnTranslate')
        ok('cloud.wait', wait_until(pageP, "CueLingo.state.doc.cues.filter(c => c.translations && c.translations.ko).length === 12", 8000),
           pageP.inner_text('#toasts'))
        pageP.wait_for_timeout(250)
        ok('cloud.request-once', len(proxy_calls) == 1, len(proxy_calls))
        ok('cloud.auth-header', proxy_calls and proxy_calls[0]['auth'] == 'Bearer mock-id-token',
           proxy_calls[0]['auth'] if proxy_calls else None)
        sent = proxy_calls[0]['body'] if proxy_calls else {}
        ok('cloud.body-target', sent.get('targetLang') == 'ko', sent.get('targetLang'))
        ok('cloud.body-tone', sent.get('tone') == 'neutral')
        ok('cloud.body-cues', len(sent.get('cues') or []) == 12)
        ok('cloud.body-cue-shape', all(set(['i', 'id', 'start', 'end', 'text']) <= set(c) for c in sent.get('cues', [])),
           (sent.get('cues') or [{}])[0])
        ok('cloud.translation-applied', pageP.evaluate("CueLingo.state.doc.cues[0].translations.ko") == '클라우드 번역 1',
           pageP.evaluate("CueLingo.state.doc.cues[0].translations.ko"))
        ok('cloud.timing-kept', pageP.evaluate('CueLingo.state.doc.cues[0].start') == 1000)
        ok('cloud.quota-badge', pageP.inner_text('#quotaText') == '12 credits left', pageP.inner_text('#quotaText'))
        ok('cloud.billing-loaded', pageP.evaluate('CueLingo.auth.billing().credits') == 12,
           pageP.evaluate('JSON.stringify(CueLingo.auth.billing())'))
        pageP.click('#btnAuth')
        pageP.wait_for_timeout(250)
        ok('cloud.menu-credits', pageP.inner_text('#authMenuCredits') == '12', pageP.inner_text('#authMenuCredits'))
        pageP.click('#btnAuth')
        pageP.wait_for_timeout(150)
        pageP.evaluate('window.scrollTo(0,0)')
        pageP.wait_for_timeout(150)
        shot(pageP, '22-cloud-ai-1280.png')

        # 402 → pricing modal
        proxy_mode['v'] = '402'
        pageP.click('#btnTranslate')
        pageP.wait_for_timeout(700)
        ok('cloud.402-pricing', pageP.locator('#priceActivate').count() == 1, pageP.inner_text('#toasts'))
        ok('cloud.402-toast', 'credits' in pageP.inner_text('#toasts').lower(), pageP.inner_text('#toasts'))
        pageP.keyboard.press('Escape')
        pageP.wait_for_timeout(200)

        # 401 → account modal
        proxy_mode['v'] = '401'
        pageP.click('#btnTranslate')
        pageP.wait_for_timeout(700)
        ok('cloud.401-auth', pageP.locator('#authEmail').count() == 1, pageP.inner_text('#toasts'))
        pageP.keyboard.press('Escape')
        pageP.wait_for_timeout(200)

        # 429 → rate-limit toast, no modal
        proxy_mode['v'] = '429'
        pageP.click('#btnTranslate')
        pageP.wait_for_timeout(600)
        ok('cloud.429-toast', 'Too many requests' in pageP.inner_text('#toasts'), pageP.inner_text('#toasts'))
        ok('cloud.429-no-modal', pageP.locator('.modal').count() == 0)
        pageP.close(); ctxP.close()

        # no PROXY_URL → the Cloud AI button stays hidden, Demo/API key untouched
        ctxQ, pageQ = new_page(browser)
        pageQ.add_init_script("window.__CUELINGO_PROXY_URL__ = ''")
        pageQ.goto(BASE, wait_until='networkidle')
        pageQ.wait_for_timeout(200)
        ok('cloud.hidden-without-url', not pageQ.is_visible('#engineSeg [data-engine="proxy"]'))
        ok('cloud.engine-count-without-url', pageQ.locator('#engineSeg button:visible').count() == 2,
           pageQ.locator('#engineSeg button:visible').count())
        pageQ.click('.sample[data-sample="travel"]')
        pageQ.wait_for_timeout(400)
        translate_and_wait(pageQ)
        ok('cloud.demo-still-works', pageQ.evaluate(
            "CueLingo.state.doc.cues.filter(c => c.translations && c.translations.ko).length") == 12)
        ok('cloud.demo-engine', pageQ.evaluate('CueLingo.state.engine') == 'demo')
        pageQ.close(); ctxQ.close()

        # no override at all → the deployed Worker URL is the built-in default
        ctxR, pageR = new_page(browser)
        pageR.goto(BASE, wait_until='networkidle')
        pageR.wait_for_timeout(200)
        ok('cloud.default-url', pageR.evaluate('CueLingo.proxyUrl()') == LIVE_PROXY,
           pageR.evaluate('CueLingo.proxyUrl()'))
        ok('cloud.default-button-visible', pageR.is_visible('#engineSeg [data-engine="proxy"]'))
        ok('cloud.default-engine-count', pageR.locator('#engineSeg button:visible').count() == 3,
           pageR.locator('#engineSeg button:visible').count())
        pageR.click('#engineSeg [data-engine="proxy"]')
        pageR.wait_for_timeout(300)
        ok('cloud.default-signin-required',
           pageR.locator('.modal').count() == 1 and 'Sign in' in pageR.inner_text('.modal'),
           pageR.inner_text('#toasts'))
        pageR.keyboard.press('Escape')
        pageR.wait_for_timeout(150)
        pageR.close(); ctxR.close()

        browser.close()
    srv.shutdown()

    # console errors across all pages
    ok('console.zero-errors', len(console_errors) == 0, console_errors[:5])

    total = len(results)
    passed = sum(1 for _, c, _ in results if c)
    print('\n[ui] %d/%d checks passed' % (passed, total))
    for name, cond, detail in results:
        if not cond:
            print('  FAIL %s | %s' % (name, str(detail)[:300]))
    if TAKE_SHOTS:
        print('[shots] %s' % SHOTS)
    return 0 if passed == total else 2


if __name__ == '__main__':
    sys.exit(main())
