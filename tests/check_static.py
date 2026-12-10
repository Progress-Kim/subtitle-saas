#!/usr/bin/env python3
"""Static checks for the bundled CueLingo build.

    python3 tests/check_static.py
"""
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
import build  # noqa: E402
import quickjs  # noqa: E402

results = []

# The public GitHub Pages URL this build is deployed to.
SITE_URL = 'https://progress-kim.github.io/subtitle-saas/'


def check(name, cond, detail=''):
    results.append((name, bool(cond), detail))


def main():
    html = open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read()
    template = open(os.path.join(ROOT, 'src', 'index.template.html'), encoding='utf-8').read()
    i18n = open(os.path.join(ROOT, 'src', 'i18n.js'), encoding='utf-8').read()
    ui = open(os.path.join(ROOT, 'src', 'ui.js'), encoding='utf-8').read()
    core = open(os.path.join(ROOT, 'src', 'core.js'), encoding='utf-8').read()

    # ---- build freshness -------------------------------------------------
    check('build.up-to-date', build.build() == html, 'run python3 build.py')

    # ---- single-file deployment -----------------------------------------
    check('bundle.no-script-src', '<script src=' not in html)
    check('bundle.no-stylesheet-link', not re.search(r'<link[^>]+stylesheet', html))
    check('bundle.no-img', '<img' not in html.lower())
    removed = [u for u in re.findall(r'https?://[^\s"\'<>]+', html)
               if not u.startswith(('https://schema.org', 'http://www.w3.org/2000/svg', 'https://www.w3.org/1999'))]
    # SITE_URL is a self-reference (canonical / og:url), not a fetched asset.
    allowed = ('https://api.openai.com', 'https://generativelanguage.googleapis.com', SITE_URL)
    bad = [u for u in removed if not u.startswith(allowed)]
    check('bundle.no-external-assets', not bad, bad[:5])
    check('bundle.size', len(html.encode()) < 400 * 1024, '%d KB' % (len(html.encode()) // 1024))

    # ---- document metadata ----------------------------------------------
    check('meta.charset', '<meta charset="utf-8">' in html)
    check('meta.viewport', 'name="viewport"' in html and 'width=device-width' in html)
    desc = re.search(r'<meta name="description" content="([^"]+)"', html)
    check('meta.description', desc and len(desc.group(1)) > 60, desc.group(1) if desc else 'missing')
    check('meta.og', 'property="og:title"' in html and 'property="og:description"' in html)
    check('meta.og-url', 'property="og:url" content="%s"' % SITE_URL in html, SITE_URL)
    check('meta.canonical', 'rel="canonical" href="%s"' % SITE_URL in html, SITE_URL)
    check('meta.title', '<title>CueLingo' in html)
    check('meta.jsonld', 'application/ld+json' in html and '"SoftwareApplication"' in html)
    check('meta.lang', re.search(r'<html[^>]+lang="', html) is not None)
    check('meta.theme-color', 'name="theme-color"' in html)
    check('meta.favicon', 'rel="icon"' in html)

    # ---- accessibility ---------------------------------------------------
    ids = re.findall(r'\sid="([^"]+)"', template)
    dupes = sorted({i for i in ids if ids.count(i) > 1})
    check('a11y.unique-ids', not dupes, dupes)
    check('a11y.sr-status', 'aria-live="polite"' in html)
    check('a11y.dialog-role', "role=\"dialog\"" in ui)
    buttons = re.findall(r'<button\b([^>]*)>(.*?)</button>', template, re.S)
    unlabelled = [re.sub(r'<[^>]+>', '', b).strip() for attrs, b in buttons
                  if not re.sub(r'<[^>]+>', '', b).strip() and 'aria-label' not in attrs]
    check('a11y.buttons-labelled', not unlabelled, unlabelled[:4])
    unlabelled_inputs = [m for m in re.findall(r'<input[^>]*>', template)
                         if 'aria-label' not in m and 'type="hidden"' not in m
                         and 'placeholder' not in m and 'id="fileInput"' not in m]
    check('a11y.inputs-labelled', not unlabelled_inputs, unlabelled_inputs[:3])
    check('a11y.skip-link', 'skip-link' in html)
    check('a11y.focus-visible', ':focus-visible' in html)

    # ---- i18n (evaluated, not regex-scraped) -----------------------------
    ctx = quickjs.Context()
    ctx.eval(i18n)
    data = json.loads(ctx.eval('JSON.stringify(SubI18n.D)'))
    lang_codes = json.loads(ctx.eval('JSON.stringify(SubI18n.LANGS.map(function(l){ return l.code }))'))
    check('i18n.7-languages', len(lang_codes) == 7, lang_codes)
    check('i18n.key-count', len(data) > 150, len(data))
    incomplete = [k for k, row in data.items() if len(row) != 7 or any(not str(v).strip() for v in row)]
    check('i18n.all-complete', not incomplete, incomplete[:6])
    used_html = set(re.findall(r'data-i18n(?:-ph)?="([\w.]+)"', html))
    check('i18n.html-keys-exist', used_html <= set(data), sorted(used_html - set(data))[:6])
    used_js = {k for k in re.findall(r"\bt\('([\w.]+)'", ui) if not k.endswith('.')}
    check('i18n.js-keys-exist', used_js <= set(data), sorted(used_js - set(data))[:6])
    dynamic = sorted(set(re.findall(r"t\('(\w+\.)'\s*\+", ui)))
    check('i18n.dynamic-keys-exist', all(any(k.startswith(p) for k in data) for p in dynamic), dynamic)
    bad_ph = []
    for key, row in data.items():
        sets = {tuple(sorted(re.findall(r'\{(\w+)\}', str(v)))) for v in row}
        if len(sets) > 1:
            bad_ph.append(key)
    check('i18n.placeholders-match', not bad_ph, bad_ph[:6])
    check('i18n.no-empty-lang', all(len(row) == 7 for row in data.values()))

    # ---- code hygiene ----------------------------------------------------
    for name, body in (('core.js', core), ('ui.js', ui), ('i18n.js', i18n)):
        check('code.no-todo.%s' % name, 'TODO' not in body and 'FIXME' not in body)
    check('code.core-no-dom', 'document.querySelector' not in core and 'window.addEventListener' not in core)
    check('code.ui-no-unsafe-innerhtml-vars', 'innerHTML =' in ui or 'innerHTML=' in ui)

    # ---- placeholder substitution left behind ---------------------------
    check('bundle.no-placeholders', '@@' not in html, [m for m in re.findall(r'@@\w+@@', html)][:5])

    # ---- README ----------------------------------------------------------
    readme = os.path.join(ROOT, 'README.md')
    check('docs.readme', os.path.exists(readme) and os.path.getsize(readme) > 2000)

    # ---- crawlability (GitHub Pages) -------------------------------------
    robots_path = os.path.join(ROOT, 'robots.txt')
    sitemap_path = os.path.join(ROOT, 'sitemap.xml')
    robots = open(robots_path, encoding='utf-8').read() if os.path.exists(robots_path) else ''
    sitemap = open(sitemap_path, encoding='utf-8').read() if os.path.exists(sitemap_path) else ''
    check('seo.robots', 'User-agent: *' in robots, robots_path)
    check('seo.robots-sitemap', ('Sitemap: %ssitemap.xml' % SITE_URL) in robots)
    check('seo.sitemap-loc', '<loc>%s</loc>' % SITE_URL in sitemap)

    total = len(results)
    passed = sum(1 for _, c, _ in results if c)
    print('[static] %d/%d checks passed' % (passed, total))
    for name, cond, detail in results:
        if not cond:
            print('  FAIL %s | %s' % (name, detail))
    return 0 if passed == total else 2


if __name__ == '__main__':
    sys.exit(main())
