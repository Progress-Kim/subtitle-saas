# CueLingo AI 번역 프록시 (Cloudflare Worker)

CueLingo의 **Cloud AI** 엔진이 쓰는 서버입니다. 브라우저는 Firebase 로그인 토큰만 보내고,
OpenAI/Gemini 키와 Firebase 서비스 계정 키는 Worker 안에만 있습니다.

```
브라우저 ──(Firebase ID token)──▶ Worker ──▶ Firestore users/{uid}/billing/status
                                    │           (플랜·크레딧·이번 달 사용량)
                                    └────────▶ Gemini / OpenAI
```

| 경로 | 메서드 | 하는 일 |
| --- | --- | --- |
| `/translate` | POST | 토큰 검증 → 사용량/크레딧 확인·차감 → AI 번역 → `{ translations, billing }` |
| `/health` | GET | `{ ok, provider, project, limits }` — 비밀값은 절대 포함하지 않음 |
| 그 외 | OPTIONS | CORS 프리플라이트 (`https://progress-kim.github.io`, `http://localhost:*`, `http://127.0.0.1:*`) |

의존성 없음(npm 패키지 0개). Web Crypto(`crypto.subtle`)와 `fetch`만 씁니다.
그래서 Cloudflare 대시보드의 **Quick Edit**에 파일 하나를 붙여 넣어도 되고, Wrangler로 배포해도 됩니다.

---

## 1. 준비물

1. **Firebase 서비스 계정 키** — Firebase 콘솔 → 프로젝트 `subtitle-saas-a91e8` →
   ⚙️ 프로젝트 설정 → **서비스 계정** → **새 비공개 키 생성** → JSON 파일 다운로드.
   이 JSON은 Firestore를 서버 권한으로 읽고 쓰는 열쇠입니다. 저장소에 절대 커밋하지 마세요.
2. **AI 키 하나 이상**
   - Gemini: <https://aistudio.google.com/apikey> 에서 발급 (`GEMINI_API_KEY`)
   - OpenAI: <https://platform.openai.com/api-keys> 에서 발급 (`OPENAI_API_KEY`)
3. Firestore에 `firestore.rules`가 배포되어 있어야 합니다(저장소 루트 파일, 청구서는 클라이언트 쓰기 금지).

## 2. 배포 — Cloudflare 대시보드 (Wrangler 없이)

1. <https://dash.cloudflare.com> 로그인 → 왼쪽 **Workers & Pages** → **Create** → **Start with Hello World!** → **Deploy**.
2. 배포된 Worker에서 **Edit code** (Quick Edit)를 엽니다.
3. 왼쪽 파일 목록의 `worker.js` 내용을 모두 지우고 이 저장소의 `worker/src/index.js` 전체를 붙여넣습니다.
   - `Export default`가 아니라 **ES module** 형식입니다. Quick Edit가 자동으로 모듈로 인식합니다.
   - 만약 `Add variable`/`Settings`에서 **Module** 형식을 물으면 `ES module`을 고릅니다.
4. **Deploy** → 오른쪽 위 **Settings** → **Variables and Secrets**에서 아래를 추가합니다.

   | 이름 | 종류 | 값 |
   | --- | --- | --- |
   | `FIREBASE_SERVICE_ACCOUNT_JSON` | **Secret** | 서비스 계정 JSON **전체를 한 줄로** (줄바꿈은 `\n` 그대로 두어도 됨) |
   | `GEMINI_API_KEY` | **Secret** | Gemini 키 (Gemini를 쓸 때) |
   | `OPENAI_API_KEY` | **Secret** | OpenAI 키 (OpenAI를 쓸 때) |
   | `FIREBASE_PROJECT_ID` | Text | `subtitle-saas-a91e8` |
   | `AI_PROVIDER` | Text | `gemini` 또는 `openai` (비우면 키가 있는 쪽 자동 선택) |
   | `GEMINI_MODEL` | Text | `gemini-2.5-flash` (기본값) |
   | `OPENAI_MODEL` | Text | `gpt-4o-mini` (기본값) |
   | `FREE_MONTHLY_CUES` | Text | `20` |
   | `PRO_MONTHLY_CUES` | Text | `5000` |
   | `RATE_LIMIT_PER_MINUTE` | Text | `30` |
   | `ALLOWED_ORIGINS` | Text | 추가로 허용할 출처(쉼표 구분, 보통 비움) |

5. Worker 주소(`https://<name>.<account>.workers.dev`)를 확인하고 `/health`를 엽니다.

   ```bash
   curl -s https://cuelingo-ai-proxy.<account>.workers.dev/health
   # {"ok":true,"service":"cuelingo-ai-proxy","provider":"gemini","model":"gemini-2.5-flash",
   #  "configured":true,"project":"subtitle-saas-a91e8","limits":{...}}
   ```

   `configured:false`면 키가 저장되지 않은 것입니다. **Secrets는 Deploy 후에 다시 Deploy해야 반영**됩니다.

## 3. 배포 — Wrangler (같은 결과, 명령줄)

```bash
cd worker
npx wrangler login
npx wrangler secret put FIREBASE_SERVICE_ACCOUNT_JSON   # JSON 전체 붙여넣기
npx wrangler secret put GEMINI_API_KEY
npx wrangler deploy
```

`wrangler.toml`에 일반 변수(모델·한도)가 들어 있습니다. 커스텀 도메인을 붙이면
`wrangler.toml`의 `routes`를 추가하세요.

## 4. 프런트엔드 연결

이 저장소의 배포본은 Worker 주소가 이미 들어 있습니다 — `src/ui.js` 맨 위
`DEFAULT_PROXY_URL = 'https://subtitle-saas.min080704.workers.dev'`.
다른 Worker로 바꾸려면 `index.html`의 `@@UI@@` 앞(또는 `<head>`)에 한 줄을 넣고 `python3 build.py`로 다시 빌드합니다.

```html
<script>window.__CUELINGO_PROXY_URL__ = 'https://cuelingo-ai-proxy.<account>.workers.dev';</script>
```

`window.__CUELINGO_PROXY_URL__`이 있으면 그 값이 우선이고, 빈 문자열(`''`)이면
**Cloud AI 버튼은 숨겨지고** Demo / API key 엔진은 지금과 똑같이 동작합니다.
값이 있으면 엔진 선택에 **Cloud AI**가 나타나고, 로그인한 사용자만 쓸 수 있습니다.

- `PROXY_URL`이 `https://*.workers.dev`가 아닌 커스텀 도메인이면
  `src/index.template.html`의 CSP `connect-src`에 그 도메인을 추가해야 합니다.
- `401` → 로그인 창, `402` → 요금제 창, `429` → "잠시 후 다시 시도" 안내로 이어집니다.

### Firestore 청구서 모양

Worker가 읽고 쓰는 문서는 `users/{uid}/billing/status` 하나입니다.

```json
{
  "plan": "free",            // "free" | "pro"
  "credits": 0,              // 남은 크레딧 (1큐 = 1크레딧)
  "freeUsed": 7,             // 이번 달 무료 큐 사용량
  "freeMonth": "2026-12",    // 사용량을 센 달 (달이 바뀌면 자동 리셋)
  "proUsed": 0,              // Pro 공정사용 사용량
  "proMonth": "2026-12",
  "planExpiresAt": "",       // Pro 만료 시각(ISO). 비우면 무기한
  "updatedAt": "2026-12-10T05:00:00.000Z"
}
```

문서가 없으면 전부 0/free로 시작하고, 첫 요청 때 `exists:false` 조건으로 새로 만듭니다.
크레딧 차감은 Firestore `commit` + `currentDocument.updateTime` 조건으로 **낙관적 잠금**을 걸어
동시에 두 요청이 와도 한 번만 차감됩니다(충돌 시 최대 3회 재시도).

## 5. 동작 규칙

| 사용자 | 허용량 | 차감 |
| --- | --- | --- |
| `plan: "free"`, 크레딧 0 | 월 `FREE_MONTHLY_CUES`(기본 20)큐 | `freeUsed` 증가 |
| 크레딧 > 0 | 크레딧만큼 | 1큐 = 1크레딧, 응답의 `billing.credits`로 잔액 반환 |
| `plan: "pro"` (만료 전) | 월 `PRO_MONTHLY_CUES`(기본 5000)큐 | `proUsed` 증가 |
| Pro 만료 | 무료 규칙으로 복귀 | — |

- 한도 초과: 무료/크레딧 부족 → **402**, Pro 공정사용 초과 → **429**.
- AI 호출이 실패하거나 일부 줄만 번역되면 **예약한 큐 수만큼 자동 환불**합니다.
- 토큰 검증: Google `securetoken` JWK로 RS256 서명 확인 + `aud`/`iss`/`exp`/`sub` 검사.
  JWK는 1시간 캐시하고, 모르는 `kid`면 한 번 강제로 다시 받습니다.
- 요청 한도: 한 번에 200큐 / 24,000자, 본문 512 KB. 초과 시 400/413.
- 분당 요청 제한은 **Worker 인스턴스 메모리 기준**의 완만한 방어입니다(전 세계 공통 제한이 필요하면
  Durable Object나 KV로 옮기세요).

## 6. 로컬 테스트

```bash
# Worker 로직 (QuickJS, 네트워크·키 불필요)
python3 tests/run_worker.py          # [worker] 214/214 assertions passed

# 전체 (빌드·엔진·계정·규칙·정적·브라우저)
./tests/run_all.sh
```

`tests/worker.test.js`는 가짜 Web Crypto와 `fetch` 라우터로 다음을 검증합니다:
CORS, `/health` 비밀값 미노출, JWT 서명·클레임, 서비스 계정 JWT → 액세스 토큰,
무료/크레딧/Pro 한도와 월 리셋, 낙관적 잠금 재시도, 부분 번역 환불, Gemini/OpenAI 요청·응답 파싱,
429/402/401/413 경로.

## 7. 문제 해결

| 증상 | 원인 / 해결 |
| --- | --- |
| `/health`가 `provider:"none"` | 키 Secret이 없음 → Variables and Secrets 확인 후 재배포 |
| `401 unauthorized` | 로그인 만료 또는 `FIREBASE_PROJECT_ID` 불일치. 브라우저에서 다시 로그인 |
| `503 server_misconfigured` | `FIREBASE_SERVICE_ACCOUNT_JSON`이 없거나 JSON이 깨짐 |
| `502 billing_unavailable` | 서비스 계정에 Firestore 권한 없음(같은 프로젝트 키인지 확인) |
| `502 auth_upstream` | 서비스 계정 키가 폐기됨 → 새 키 발급 |
| 브라우저 콘솔 CORS 오류 | 출처가 허용 목록에 없음 → `ALLOWED_ORIGINS`에 추가 |
| `402`만 계속 | Firestore `billing/status`의 `credits`/`freeUsed` 확인 (결제/프로비저닝은 서버만 씀) |
