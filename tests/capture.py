"""Capture the presentation screenshots for CueLingo.

    python3 tests/capture.py

Writes to /workspace/downloads/subtitle-saas/.
"""
import functools
import http.server
import os
import socketserver
import threading

from playwright.sync_api import sync_playwright

from fbmock import SDK_BODY, CLOUD_DOC, BILLING_DOC, SEED_JS

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = '/workspace/downloads/subtitle-saas'
PORT = 8807
BASE = 'http://127.0.0.1:%d/index.html' % PORT


def serve():
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT)
    socketserver.ThreadingTCPServer.allow_reuse_address = True
    srv = socketserver.ThreadingTCPServer(('127.0.0.1', PORT), handler)
    srv.daemon_threads = True
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


def clear_toasts(page):
    page.evaluate("document.querySelector('#toasts').innerHTML = ''")


def shot(page, name, full=False):
    clear_toasts(page)
    page.wait_for_timeout(120)
    page.screenshot(path=os.path.join(OUT, name), full_page=full)
    print('  ', name)


def studio_scroll(page, offset=-70):
    page.evaluate("window.scrollTo(0, document.querySelector('#studio').offsetTop + %d)" % offset)
    page.evaluate("document.querySelector('.rail-scroll').scrollTop = 0;"
                  "document.querySelector('#cueList').scrollTop = 0;")
    page.wait_for_timeout(250)


def main():
    os.makedirs(OUT, exist_ok=True)
    srv = serve()
    with sync_playwright() as p:
        browser = p.chromium.launch()

        # ---------- desktop dark ----------
        ctx = browser.new_context(viewport={'width': 1280, 'height': 900}, color_scheme='dark', locale='en-US')
        page = ctx.new_page()
        page.goto(BASE, wait_until='networkidle')
        page.wait_for_timeout(400)
        shot(page, '01-landing-dark-1280.png')

        page.click('.sample[data-sample="travel"]')
        page.wait_for_timeout(400)
        page.click('#btnTranslate')
        page.wait_for_timeout(700)
        studio_scroll(page)
        shot(page, '02-studio-translated-1280.png')

        # a QC issue for the inspector
        page.evaluate("window.scrollTo(0, document.querySelector('#studio').offsetTop - 70)")
        ta = page.locator('.cue').nth(0).locator('textarea[data-field="translation"]')
        ta.fill('아침 여섯 시의 레이캬비크는 완전히 고요하고 아무 소리도 들리지 않습니다 정말로.')
        page.wait_for_timeout(500)
        page.click('#btnInspector')
        page.wait_for_timeout(400)
        shot(page, '03-inspector-qc-1280.png')
        page.click('#btnInspectClose')
        page.wait_for_timeout(250)
        page.evaluate("document.querySelectorAll('.cell.tr textarea')[0].value = ''")
        page.locator('.cue').nth(0).locator('textarea[data-field="translation"]').fill('아침 여섯 시의 레이캬비크는 완전히 고요합니다.')
        page.wait_for_timeout(400)

        # pro + bilingual export
        page.click('#btnPlan')
        page.wait_for_timeout(350)
        shot(page, '04-pricing-1280.png')
        page.click('#priceActivate')
        page.wait_for_timeout(400)
        page.click('#btnExport')
        page.wait_for_timeout(300)
        page.click('[data-mode="bilingual"]')
        page.wait_for_timeout(250)
        page.click('[data-format="ass"]')
        page.wait_for_timeout(250)
        shot(page, '05-export-bilingual-ass-1280.png')
        page.keyboard.press('Escape')
        page.wait_for_timeout(200)

        # glossary
        page.click('#btnGlossary')
        page.wait_for_timeout(300)
        page.fill('[data-g=term]', 'Reykjavík')
        page.fill('[data-g=tr]', '레이캬비크')
        page.click('#glossAdd')
        page.wait_for_timeout(200)
        page.locator('[data-g=term]').nth(1).fill('northern lights')
        page.locator('[data-g=tr]').nth(1).fill('오로라')
        page.wait_for_timeout(150)
        shot(page, '06-glossary-1280.png')
        page.keyboard.press('Escape')
        page.wait_for_timeout(200)

        # light theme + Korean UI
        page.click('#btnTheme')
        page.wait_for_timeout(300)
        page.evaluate('window.scrollTo(0, 0)')
        page.wait_for_timeout(200)
        shot(page, '07-landing-light-1280.png')
        page.click('#btnUiLang')
        page.wait_for_timeout(150)
        page.click('[data-lang="ko"]')
        page.wait_for_timeout(400)
        studio_scroll(page)
        shot(page, '08-studio-korean-light-1280.png')
        page.click('#btnTheme')
        page.wait_for_timeout(300)
        shot(page, '09-studio-korean-dark-1280.png')
        page.close()
        ctx.close()

        # ---------- 1512 wide, 3 columns ----------
        ctx = browser.new_context(viewport={'width': 1512, 'height': 950}, color_scheme='dark', locale='en-US')
        page = ctx.new_page()
        page.goto(BASE, wait_until='networkidle')
        page.click('.sample[data-sample="tutorial"]')
        page.wait_for_timeout(400)
        page.click('#btnTranslate')
        page.wait_for_timeout(700)
        studio_scroll(page, -60)
        shot(page, '10-studio-3col-1512.png')
        page.close()
        ctx.close()

        # ---------- mobile ----------
        ctx = browser.new_context(viewport={'width': 390, 'height': 844}, color_scheme='dark', locale='en-US')
        page = ctx.new_page()
        page.goto(BASE, wait_until='networkidle')
        page.wait_for_timeout(350)
        shot(page, '11-mobile-landing-390.png')
        page.click('.mtab[data-tab="source"]')
        page.wait_for_timeout(200)
        page.click('.sample[data-sample="travel"]')
        page.wait_for_timeout(400)
        page.click('.mtab[data-tab="editor"]')
        page.wait_for_timeout(300)
        page.evaluate("window.scrollTo(0, document.querySelector('#studio').offsetTop + 40)")
        page.wait_for_timeout(250)
        shot(page, '12-mobile-editor-empty-390.png')
        page.click('#btnTranslate')
        page.wait_for_timeout(800)
        page.evaluate("window.scrollTo(0, document.querySelector('#studio').offsetTop + 40)")
        page.wait_for_timeout(300)
        shot(page, '13-mobile-editor-translated-390.png')
        page.click('.mtab[data-tab="inspect"]')
        page.wait_for_timeout(350)
        page.evaluate("window.scrollTo(0, document.querySelector('#studio').offsetTop + 40)")
        page.wait_for_timeout(250)
        shot(page, '14-mobile-qc-390.png')
        page.click('.mtab[data-tab="editor"]')
        page.wait_for_timeout(300)
        page.click('#btnExport')
        page.wait_for_timeout(350)
        shot(page, '15-mobile-export-390.png')
        page.keyboard.press('Escape')
        page.wait_for_timeout(200)
        page.click('.mtab[data-tab="source"]')
        page.wait_for_timeout(250)
        page.evaluate("window.scrollTo(0, document.querySelector('#studio').offsetTop + 40)")
        page.wait_for_timeout(250)
        shot(page, '16-mobile-source-390.png')
        page.close()
        ctx.close()

        # ---------- accounts: sign-in modal, signed-in header, account menu ----------
        ctx = browser.new_context(viewport={'width': 1280, 'height': 900}, color_scheme='dark', locale='en-US')
        page = ctx.new_page()
        page.route('https://www.gstatic.com/firebasejs/**', lambda route: route.fulfill(
            status=200, content_type='application/javascript', body=SDK_BODY))
        page.goto(BASE, wait_until='networkidle')
        page.click('#btnAuth')
        page.wait_for_timeout(900)
        shot(page, '17-auth-modal-1280.png')

        page.evaluate(SEED_JS, [CLOUD_DOC, BILLING_DOC])
        page.click('#btnGoogle')
        page.wait_for_timeout(1000)
        page.evaluate('window.scrollTo(0, 0)')
        page.wait_for_timeout(250)
        shot(page, '18-auth-signed-in-1280.png')

        page.click('#btnAuth')
        page.wait_for_timeout(300)
        shot(page, '19-auth-menu-1280.png')
        page.close()
        ctx.close()

        # ---------- accounts on mobile ----------
        ctx = browser.new_context(viewport={'width': 390, 'height': 844}, color_scheme='dark', locale='en-US')
        page = ctx.new_page()
        page.route('https://www.gstatic.com/firebasejs/**', lambda route: route.fulfill(
            status=200, content_type='application/javascript', body=SDK_BODY))
        page.goto(BASE, wait_until='networkidle')
        page.click('#btnAuth')
        page.wait_for_timeout(900)
        page.evaluate(SEED_JS, [CLOUD_DOC, BILLING_DOC])
        shot(page, '20-auth-mobile-390.png')
        page.click('#btnGoogle')
        page.wait_for_timeout(1000)
        page.evaluate('window.scrollTo(0, 0)')
        page.wait_for_timeout(250)
        shot(page, '21-auth-signed-in-mobile-390.png')
        page.close()
        ctx.close()

        browser.close()
    srv.shutdown()
    print('screenshots →', OUT)


if __name__ == '__main__':
    main()
