# CueLingo — 타임코드를 지키는 자막 번역 스튜디오

> **한 줄 요약** — SRT · VTT · ASS · SBV 자막을 브라우저에서 바로 번역하고, 원문·번역을 나란히 고치고, 이중 자막으로 내보내는 1단계 Micro‑SaaS MVP입니다. 서버·계정 없이 `index.html` 하나로 동작하며, AI 번역만 BYOK(OpenAI/Gemini)로 호출합니다.

- 데모: `index.html`을 열면 바로 사용할 수 있습니다 (샘플 자막 3종 포함). 또는 **https://progress-kim.github.io/subtitle-saas/** 에서 바로 써볼 수 있습니다.
- 배포: 정적 호스팅(GitHub Pages, Cloudflare Pages, Netlify)에 그대로 올리면 됩니다. GitHub Pages 배포 준비는 끝나 있고, 저장소 **Settings → Pages**에서 Source를 `main` / `/`로 한 번 지정하면 <https://progress-kim.github.io/subtitle-saas/> 에서 열립니다.
- 결제: 이 MVP에는 결제가 연결되어 있지 않습니다. 요금제 화면에서 **데모 Pro**를 켜면 모든 Pro 기능을 무료로 써볼 수 있고, 실제 결제는 일어나지 않습니다.

---

## 1. What it does

CueLingo is a browser-only subtitle translation workspace for YouTubers, course
creators, translators and indie editors.

| Capability | Free | Pro |
| --- | --- | --- |
| Parse / convert SRT · VTT · ASS · SBV | ✅ | ✅ |
| Time shift (±ms, all or selected cues) | ✅ | ✅ |
| Cue cleanup (spaces, `[music]`, speaker labels, empty cues) | ✅ | ✅ |
| Side-by-side cue editor + live QC | ✅ | ✅ |
| AI translation preview | first 20 cues | full file |
| Bilingual (dual) subtitle export | — | ✅ |
| Batch export — one file per language in a ZIP | — | ✅ |
| Glossary / terminology lock | — | ✅ |

Everything except the optional AI request happens locally: no upload, no account,
no tracking. Subtitle text only leaves the browser if you add your own OpenAI or
Gemini key and press translate.

## 2. Run it

```bash
python3 build.py                 # bundle src/* → index.html (single file)
python3 -m http.server 8000      # then open http://localhost:8000
```

`index.html` is fully self-contained (inline CSS/JS + embedded Inter subset), so
opening the file directly with `file://` also works in most browsers.

### Deploy

**Live (GitHub Pages)** — <https://progress-kim.github.io/subtitle-saas/>
(repository: <https://github.com/Progress-Kim/subtitle-saas>, `main` branch, `/` root).
One-time setup: repository **Settings → Pages → Source: Deploy from a branch → `main` / `/` → Save**.
Every push to `main` then repubishes the site in about a minute.
`robots.txt` and `sitemap.xml` point at that URL, and the bundled `index.html`
carries the matching `<link rel="canonical">` and `og:url`.

* **GitHub Pages** — push the folder, enable Pages on the branch root (`Deploy from a branch` → `main` / `/`). No build step required.
* **Cloudflare Pages** — framework preset “None”, build command `python3 build.py`, output directory `/`.
* **Netlify / Vercel** — publish directory `.`, no build command.

If you deploy to a different host or path, update the URL in four places:
`src/index.template.html` (canonical + `og:url`), `robots.txt`, `sitemap.xml`,
and `SITE_URL` in `tests/check_static.py`.

Keep `index.html` at the root: it is the only file the app needs.

## 3. Feature tour

**Source panel** — drag & drop, file picker (5 MB cap) or paste text; format is
detected automatically. Three demo files ship with the app:

| File | Format | Language | What it demonstrates |
| --- | --- | --- | --- |
| `iceland-travel-vlog.srt` | SRT | EN | 12 cues, em dashes, numbers |
| `studio-lighting-tutorial.vtt` | WebVTT | EN | `NOTE` block, cue settings, `<v Anna>` speaker tags |
| `kdrama-cafe-scene.ass` | ASS | KO | `[Script Info]`, styles, actor field, centisecond timing |

**Editor** — index, editable start/end timecodes, source and translation text
areas, per-cue QC dot. Cues renumber on export regardless of the source numbering.
VTT voice tags become a speaker chip (`Anna`) so the text stays readable; the tag
is restored on export. `dir="auto"` keeps Arabic/Hebrew readable.

**QC** — flags lines over 42 characters, more than 2 lines, reading speed over
20 characters/second, cues shorter than 833 ms, empty cues and overlaps. The
inspector lists every issue; clicking one jumps to the cue.

**Time shift** — offset every cue, or only the selected ones, by ±ms. Negative
offsets clamp at 00:00 and keep the cue duration.

**Cleanup** — collapse spaces, trim line edges, remove `[music]` / `(laughs)`,
strip `Anna:`‑style speaker labels, drop empty cues, widen cues shorter than
500 ms.

**Export** — SRT/VTT/ASS, single language or bilingual (source + translation,
either order, italic second line for ASS), with a live preview. Pro additionally
exports every translated language as a ZIP of files, generated client-side with a
small store-method ZIP writer (no dependencies).

**Translation** — two engines:

1. **Demo** (default, no key): a built-in phrasebook covers the three sample files
   in six languages (ko, ja, zh, es, fr, de) and a Korean↔English pair for the
   drama sample. Anything outside the phrasebook is reported honestly —
   “Demo phrasebook matched 9 of 12 cues” — never silently faked.
2. **BYOK**: OpenAI (`gpt-4o-mini` default) or Gemini (`gemini-2.5-flash` default).
   The key is stored in `localStorage`, sent straight to the provider, and never
   to us. Requests are batched (30 cues), use JSON output, preserve inline tags and
   speaker context (`Anna: …`) and inject the glossary into the prompt.

## 4. Architecture

```
subtitle-saas/
├── index.html              # bundled, deployable single file (~290 KB)
├── robots.txt              # crawl rules + sitemap pointer
├── sitemap.xml             # single-URL sitemap for the Pages site
├── build.py                # inlines src/* + the Inter woff2 subset
├── src/
│   ├── index.template.html # markup, data-i18n attributes
│   ├── styles.css          # design tokens, dark/light, responsive 390→1512px
│   ├── core.js             # pure engine: parsers, serializers, timing, QC, demo MT, ZIP
│   ├── i18n.js             # 7 UI languages, one row per key
│   ├── ui.js               # state, rendering, modals, translate/export flows
│   └── assets/inter-latin.woff2
├── samples/                # the three demo files as real downloads
└── tests/
    ├── core.test.js        # 148 engine assertions (QuickJS, no DOM)
    ├── run_core.py         # runs the engine suite + validates the ZIP in Python
    ├── test_ui.py          # 77 headless-Chromium checks, desktop + mobile
    ├── check_static.py     # 42 static/SEO/i18n/a11y/bundle checks
    └── fonts.conf          # deterministic fontconfig for CI screenshots
```

### Engine API (`SubCore`)

| Method | Purpose |
| --- | --- |
| `parse(text, hint?)` | format detection + parse → `{format, cues, meta, warnings}` |
| `serialize(doc, cues, format)` | SRT / VTT / ASS serializer |
| `convert(text, format)` | parse → serialize |
| `shiftCues(cues, ms, ids?)` | offset with 0 ms clamping |
| `cleanupCues(cues, opts)` | subtitle tidy-up |
| `mergeBilingual(cues, opts)` | dual-line merge (`order`, `italic`, ASS `\N`) |
| `buildExport(doc, opts)` | translated / source / bilingual document |
| `analyze(doc, opts)` | stats + QC issue list |
| `demoTranslate(cues, lang, opts)` | phrasebook + glossary |
| `buildPrompt` / `parseTranslations` | LLM prompt and tolerant JSON response parsing |
| `makeZip(files)` | dependency-free ZIP (store) for batch export |

### Format notes

* **SRT** — BOM, CRLF, missing indices and trailing cue settings (`X1:10 X2:20`) are handled; indices are renumbered on export.
* **WebVTT** — `WEBVTT` header, `NOTE`/`STYLE`/`REGION` blocks, cue identifiers, cue settings and `<v Name>` tags survive a round trip.
* **ASS/SSA** — `[Script Info]`, `[V4+ Styles]`, `[Fonts]`, `[Graphics]` and `Comment:` lines are preserved verbatim; only `Dialogue:` lines are regenerated, so styling is never destroyed. Centisecond timestamps round-trip within 10 ms.
* **SBV** — accepted as input (YouTube auto-caption exports), converted to any output format.
* Round-trip tests assert that parse → serialize reproduces each sample byte for byte.

## 5. Monetisation plan (next stage)

The MVP already contains the product surface — pricing modal, plan badge, 20-cue
free preview, Pro gating, glossary and batch export. To turn it into a business:

1. **Billing** — Polar or Creem checkout; `plan` in `localStorage` becomes a signed
   entitlement from a `/entitlements` endpoint.
2. **Translation proxy** — Cloudflare Worker (`/api/translate`) holding the provider
   key, so customers don't need BYOK. Add per-user credit accounting there
   (Workers KV / D1); the $5 credit pack maps to 1,000 cue translations.
3. **Accounts** — Firebase Auth (Google/email) + Firestore for saved projects;
   `doc` is already a JSON-serialisable object, so project sync is a single write.
4. **SEO magnet** — the free tools (convert, shift, cleanup, 20-cue preview) are
   indexable routes; keep them server-rendered as `/convert/srt-to-vtt` etc.

## 6. Tests

```bash
python3 tests/run_core.py      # engine: 148 assertions (+ ZIP read by Python)
python3 tests/check_static.py  # 34 bundle/SEO/i18n/a11y checks
python3 tests/test_ui.py       # 77 Chromium checks + screenshots
```

The browser suite covers landing, sample loading, demo translation, per-language
memory, inline editing, QC, time shift, single/bilingual/ZIP export, Pro gating,
BYOK request shapes for OpenAI and Gemini (mocked), API error handling, session
restore, mobile tabs at 390 px, the 3-column desktop layout at 1512 px, theme and
UI-language switching, plus **zero console errors** and **zero external requests**
on load.

Screenshots are written to `downloads/subtitle-saas/` (1280 px desktop, 1512 px
wide, 390 px mobile, dark and light).

## 7. Known limitations / next steps

* Demo translations only cover the bundled samples; arbitrary text needs an API key.
* No server-side proxy yet, so BYOK requests go directly from the browser. OpenAI
  and Gemini both allow CORS from the browser, but a proxy is recommended for
  production (key safety, rate limiting, cost control).
* ASS export writes `Dialogue` lines with the source `Format` order; unusual
  formats (e.g. SSA v4 without `Layer`) are parsed but normalised on export.
* Line breaking is not re-flowed per target language; QC flags over-long lines and
  the editor lets you fix them by hand.
* No project history/versions yet — one session is autosaved in `localStorage`.
* The UI is translated into 7 languages; the demo phrasebook covers 6.

## 8. License

MIT — the bundled Inter font subset is licensed under the SIL Open Font License 1.1.
