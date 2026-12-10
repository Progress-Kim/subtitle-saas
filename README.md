# CueLingo — 타임코드를 지키는 자막 번역 스튜디오

> **한 줄 요약** — SRT · VTT · ASS · SBV 자막을 브라우저에서 바로 번역하고, 원문·번역을 나란히 고치고, 이중 자막으로 내보내는 1단계 Micro‑SaaS MVP입니다. `index.html` 하나로 동작하고, 계정이 없어도 무료 도구 전부가 `localStorage`로 돌아갑니다. 로그인(Firebase Auth)하면 용어집·작업 세션·UI 설정이 기기 사이에서 자동 동기화되고, AI 번역은 BYOK(OpenAI/Gemini 키) 또는 선택적으로 **Cloud AI**(`worker/` Cloudflare Worker 프록시)로 호출합니다.

- 데모: `index.html`을 열면 바로 사용할 수 있습니다 (샘플 자막 3종 포함). 또는 **https://progress-kim.github.io/subtitle-saas/** 에서 바로 써볼 수 있습니다.
- 배포: 정적 호스팅(GitHub Pages, Cloudflare Pages, Netlify)에 그대로 올리면 됩니다. GitHub Pages 배포 준비는 끝나 있고, 저장소 **Settings → Pages**에서 Source를 `main` / `/`로 한 번 지정하면 <https://progress-kim.github.io/subtitle-saas/> 에서 열립니다.
- 계정: **Google · 이메일/비밀번호** 로그인은 선택 사항입니다(Firebase 프로젝트 `subtitle-saas-a91e8`, 승인 도메인 `progress-kim.github.io`). 로그인하지 않아도 모든 도구가 그대로 동작하고, 로그인해야만 동기화가 더해집니다.
- 결제: 이 MVP에는 결제가 연결되어 있지 않습니다. 요금제 화면에서 **데모 Pro**를 켜면 모든 Pro 기능을 무료로 써볼 수 있고, 실제 결제는 일어나지 않습니다. 데모 Pro는 **이 브라우저에만** 켜지는 미리보기이며 계정(클라우드)에는 저장되지 않습니다.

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
| Cloud sync of glossary + session + UI settings | ✅ (optional account) | ✅ |

Everything except the optional AI request happens locally: no upload and no
tracking, and an account is optional. Subtitle text only leaves the browser in
three cases: you add your own OpenAI or Gemini key and press translate, you pick
the Cloud AI engine (the text goes to your own Worker, then the provider), or you
are signed in and your workspace is synced to your own Firestore document.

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
3. **Cloud AI (server)**: `worker/` is a zero-dependency Cloudflare Worker that
   holds the provider key, verifies the Firebase ID token, enforces the plan's
   monthly cues / credits in Firestore and only then calls Gemini or OpenAI.
   The deployed Worker URL is built in (`DEFAULT_PROXY_URL` in `src/ui.js`,
   `https://subtitle-saas.min080704.workers.dev`), so the Cloud AI button ships
   with the site; Demo + BYOK are unchanged. A host page or a test can override
   it with `window.__CUELINGO_PROXY_URL__` (empty string hides the engine).
   Deploy guide: [`worker/README.md`](worker/README.md).

## 4. Architecture

```
subtitle-saas/
├── index.html              # bundled, deployable single file (~353 KB)
├── firestore.rules         # Firestore security rules (owner-only state, read-only billing)
├── robots.txt              # crawl rules + sitemap pointer
├── sitemap.xml             # single-URL sitemap for the Pages site
├── build.py                # inlines src/* + the Inter woff2 subset
├── src/
│   ├── index.template.html # markup, data-i18n attributes, CSP
│   ├── styles.css          # design tokens, dark/light, responsive 390→1512px
│   ├── core.js             # pure engine: parsers, serializers, timing, QC, demo MT, ZIP
│   ├── i18n.js             # 7 UI languages, one row per key
│   ├── auth.js             # FIREBASE_CONFIG, lazy SDK, sign-in, Firestore merge/sync
│   ├── ui.js               # state, rendering, modals, account UI, translate/export
│   └── assets/inter-latin.woff2
├── samples/                # the three demo files as real downloads
├── worker/
│   ├── src/index.js        # Cloud AI proxy: CORS, Firebase JWT, Firestore quota, Gemini/OpenAI
│   ├── wrangler.toml       # vars + deploy metadata (secrets stay in the dashboard)
│   └── README.md           # exact Cloudflare Dashboard / Wrangler deploy steps
└── tests/
    ├── core.test.js        # 147 engine assertions (QuickJS, no DOM)
    ├── run_core.py         # runs the engine suite + validates the ZIP in Python
    ├── worker.test.js      # 214 proxy assertions (QuickJS, fake crypto/fetch)
    ├── run_worker.py       # drives the async worker suite in QuickJS
    ├── auth.test.js        # 154 account/merge/sync assertions (QuickJS, no DOM)
    ├── run_auth.py         # runs them against a Firebase compat stand-in
    ├── firebase_mock.js    # initializeApp / auth / firestore call shapes
    ├── check_rules.py      # evaluates firestore.rules offline for real requests
    ├── test_ui.py          # 170 headless-Chromium checks, desktop + mobile
    ├── capture.py          # the 21 documentation screenshots
    ├── fbmock.py           # serves the stand-in SDK to Chromium
    ├── check_static.py     # 69 static/SEO/i18n/a11y/CSP/bundle checks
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

## 5. Accounts & cloud sync (optional)

Guest first: without an account the app is exactly what it was — every tool runs
from `localStorage`. Signing in (Google or email/password via Firebase Auth) adds
one thing: the workspace is stored in Firestore and merged on the next device.

**What syncs**

| Field | Merge rule |
| --- | --- |
| `glossary.terms` | First sign-in from a device with no stamp yet: **union** of both lists (same term → the cloud translation wins). After that the newest `updatedAt` list wins, so deletions on one device stick. Capped at 500 terms. |
| `session` — document + cues, file name, target language, tone, engine | One active session; the newer `updatedAt` wins, and a fresh device simply adopts the cloud copy. |
| `ui` — interface language, theme | Newer `updatedAt` wins. |
| plan / credits | **never written by the browser** (see below) |

API keys and the demo Pro switch stay local on purpose.

**Document shape**

```text
users/{uid}/app/state
{
  "v": 1,
  "glossary": { "terms": [{"term": "cue", "tr": "자막 줄"}], "updatedAt": "2026-12-10T…" },
  "session":  { "doc": {"format": "srt", "cues": [...]}, "fileName": "clip.srt",
                "target": "ko", "tone": "neutral", "engine": "demo",
                "updatedAt": "2026-12-10T…" },
  "ui":       { "lang": "ko", "theme": "dark", "updatedAt": "2026-12-10T…" },
  "updatedAt": "2026-12-10T…"
}

users/{uid}/billing/status          ← server-written only
{ "plan": "pro", "credits": 1200 }
```

**Security rules** — `firestore.rules` (paste into Firebase console →
Firestore → 규칙 → 게시):

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{userId} {
      allow read: if request.auth != null && request.auth.uid == userId;
      allow write: if false;
    }
    match /users/{userId}/app/{docId} {
      allow read, write: if request.auth != null && request.auth.uid == userId;
    }
    match /users/{userId}/billing/{docId} {
      allow read: if request.auth != null && request.auth.uid == userId;
      allow write: if false;      // only Admin SDK / Cloudflare Worker
    }
    match /{document=**} {
      allow read, write: if false;
    }
  }
}
```

`tests/check_rules.py` evaluates these rules offline against the exact requests
the app makes — owner read/write, another user, anonymous, and a client write to
`billing/status` — so a loosened rule fails the suite without needing the
Firestore emulator.

**Firebase setup (one time, already done for `subtitle-saas-a91e8`)**

1. Authentication → **Google** and **Email/Password** enabled.
2. Authentication → Settings → Authorized domains → `progress-kim.github.io`.
3. Firestore → database created (production mode) → rules above published.
4. `FIREBASE_CONFIG` in `src/auth.js` holds the web app config; blank values would
   turn the whole feature off and leave a pure guest app.

**Lazy SDK, zero requests for visitors.** The compat SDK
(`firebase-app/auth/firestore-compat.js`, 10.14.1) is fetched from
`https://www.gstatic.com/firebasejs/…` only when needed: a first-time visitor who
never opens the account panel makes **no external request** (the UI test asserts
this), and a browser that signed in before restores its session automatically
after ~0.9 s by downloading the SDK in the background. If that download fails
(offline), the app silently stays in guest mode and the panel says so.

**Demo Pro stays local.** The pricing modal can still switch on *Demo Pro* so
every feature can be tried without billing. That flag is never uploaded; a real
plan is read from `users/{uid}/billing/status`, which the client cannot write.
Until billing is connected nothing is charged.

## 6. Monetisation plan (next stage)

The MVP already contains the product surface — pricing modal, plan badge, 20-cue
free preview, Pro gating, glossary and batch export. To turn it into a business:

1. **Billing** — Polar or Creem checkout; `plan` in `localStorage` becomes a signed
   entitlement from a `/entitlements` endpoint.
2. **Translation proxy** — Cloudflare Worker (`/translate`) holding the provider
   key, so customers don't need BYOK. ~~Add per-user credit accounting there.~~
   Done: `worker/` verifies the Firebase ID token, enforces 20 free cues/month,
   1 cue = 1 credit and a Pro fair-use cap, and refunds failed/partial calls.
   The $5 credit pack maps to 1,000 cue translations.
3. ~~**Accounts** — Firebase Auth (Google/email) + Firestore for saved projects.~~
   Done: one `users/{uid}/app/state` document per account (§5). Next: write
   `billing/status` from the checkout webhook instead of the browser.
4. **SEO magnet** — the free tools (convert, shift, cleanup, 20-cue preview) are
   indexable routes; keep them server-rendered as `/convert/srt-to-vtt` etc.

## 7. Tests

```bash
./tests/run_all.sh             # build + engine + worker + auth + rules + static + browser + screenshots

python3 tests/run_core.py      # engine: 147 assertions (+ ZIP read by Python)
python3 tests/run_worker.py    # Cloud AI proxy: 214 assertions (fake crypto/fetch, no network)
python3 tests/run_auth.py      # accounts: 154 assertions (Firebase stand-in, no network)
python3 tests/check_rules.py   # firestore.rules: 26 security checks, offline
python3 tests/check_static.py  # 69 bundle / SEO / i18n / a11y / CSP checks
python3 tests/test_ui.py       # 170 Chromium checks (+ screenshots without --no-shots)
```

The browser suite covers landing, sample loading, demo translation, per-language
memory, inline editing, QC, time shift, single/bilingual/ZIP export, Pro gating,
BYOK request shapes for OpenAI and Gemini (mocked), API error handling, session
restore, mobile tabs at 390 px, the 3-column desktop layout at 1512 px, theme and
UI-language switching, plus **zero console errors** and **zero external requests**
on load for a visitor who never signs in.

The account section runs the real auth/sync code against a stand-in SDK served for
`gstatic.com`: sign-in modal, Google sign-in, cloud merge into the editor, the
sync write and its path, billing read-only, account menu (plan + credits), manual
sync, sign-out keeping local work, email validation and mode switching, a second
browser context acting as the same account on another device (390 px), and the
unconfigured build still translating all 12 demo cues.

Screenshots are written to `downloads/subtitle-saas/` — 21 images: 1280 px
desktop, 1512 px wide, 390 px mobile, dark and light, plus
`17-auth-modal-1280.png`, `18-auth-signed-in-1280.png`,
`19-auth-menu-1280.png`, `20-auth-mobile-390.png`,
`21-auth-signed-in-mobile-390.png`. Running `tests/test_ui.py` with screenshots
on also saves `22-cloud-ai-1280.png`.

### Cloud AI proxy tests

`tests/worker.test.js` runs the shipped Worker in QuickJS with a fake Web Crypto
and a fetch router: CORS allow/deny and preflight, `/health` never leaking a key,
Firebase JWT signature and every claim (`aud`/`iss`/`exp`/`sub`/`iat`), JWK
rotation with a one-hour cache, service-account JWT → OAuth token, the free /
credits / Pro quota maths with month rollover and expiry, Firestore optimistic
locking with retry, partial-translation refunds, upstream failures, Gemini and
OpenAI request shapes and tolerant JSON parsing, plus 400/401/402/413/429 paths.
The browser suite adds the Cloud AI engine end to end (mocked Worker): the
built-in Worker URL fills `PROXY_URL` (an empty `window.__CUELINGO_PROXY_URL__`
hides the button), sign-in is required, the request carries
`Authorization: Bearer <idToken>` and `{cues, targetLang, tone, glossary}`, the
billing badge updates from the response, and 401/402/429 open the account modal,
the pricing modal and a rate-limit toast.

## 8. Known limitations / next steps

* Demo translations only cover the bundled samples; arbitrary text needs an API
  key or the Cloud AI proxy.
* BYOK requests still go straight from the browser (OpenAI and Gemini allow CORS);
  for production, use the Cloud AI engine so the provider key stays on the server
  and quota is enforced in Firestore.
* The Cloud AI Worker enforces quota from `users/{uid}/billing/status`, but nothing
  writes that document yet — a checkout webhook (Polar/Creem → Worker) still has to
  set `plan`/`credits` for paying customers.
* The Worker's per-minute rate limit is per isolate (in-memory); a global limit
  needs Durable Objects or KV.
* ASS export writes `Dialogue` lines with the source `Format` order; unusual
  formats (e.g. SSA v4 without `Layer`) are parsed but normalised on export.
* Line breaking is not re-flowed per target language; QC flags over-long lines and
  the editor lets you fix them by hand.
* No project history/versions yet — one session is autosaved in `localStorage`
  (and mirrored to `users/{uid}/app/state` when signed in).
* Sign-in depends on the Firebase console staying configured (Google + email
  providers, `progress-kim.github.io` in authorized domains, rules published). If
  the SDK cannot be loaded, the app keeps working as a guest and says so.
* Billing is not connected: `users/{uid}/billing/status` is read-only for the
  client and nothing writes it yet, so the real plan stays *Free* until a
  checkout webhook (Cloudflare Worker / Admin SDK) sets it. The Cloud AI Worker
  already *reads* that document for quota, so pointing a webhook at it is the
  last step.
* The UI is translated into 7 languages; the demo phrasebook covers 6.

## 9. License

MIT — the bundled Inter font subset is licensed under the SIL Open Font License 1.1.
