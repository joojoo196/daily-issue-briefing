# 데일리 이슈 종목 브리핑

코스피·코스닥 장 마감 뒤 이슈 종목을 골라 `data/daily/YYYY-MM-DD.json`으로 저장하고(배치),
그 JSON을 읽어 보여 주는 정적 웹페이지(`index.html`, `assets/`)입니다.
Node.js 22 이상만 있으면 되고, 설치할 패키지도 빌드 단계도 없습니다.

## 웹페이지

```powershell
npm run serve      # http://localhost:8080
```

- `data/index.json`의 날짜 목록과 `data/daily/<날짜>.json`을 읽습니다. `?date=2026-12-23`으로 지난 날짜를 엽니다.
- 시장·분류 필터, 종목 검색, 20개씩 더 보기, 시장별 순매수 상위를 지원합니다.
- 좁은 화면(640px 이하)에서는 표가 종목별 카드로 바뀝니다.
- `summary`, `themes`, `issues[].reason`이 채워지면 "오늘의 한 줄", "오늘 움직인 테마", 종목별 원인 문장이 자동으로 나타납니다. 비어 있으면 해당 영역을 숨깁니다.
- 공시를 수집한 날, 공시가 없는 종목에는 "재료 미확인" 표시가 붙습니다.

### 배포 (GitHub Pages)

저장소 Settings → Pages → "Deploy from a branch", 브랜치 `main`, 폴더 `/ (root)`를 고르면 됩니다.
GitHub Actions가 매일 `data/`를 커밋하므로 페이지도 따라서 갱신됩니다. 다른 정적 호스팅(Vercel, Netlify 등)도 저장소 루트를 그대로 올리면 됩니다.

## 실행

```powershell
npm install                                    # 처음 한 번 (Claude SDK)
npm run batch                                  # 오늘 (KST)
node --env-file-if-exists=.env src/index.js --date 20261224   # 특정 거래일
node --env-file-if-exists=.env src/index.js --no-ai           # AI 요약 없이
npm run batch:backfill                         # 250거래일 이력 → "52주 신고가" 판정 가능
npm run summarize                              # 이미 수집한 최신 날짜에 AI 요약만 다시
npm run summarize -- --dry-run                 # 보낼 내용만 확인 (호출 안 함)
```

- 휴장일·주말이면 아무것도 쓰지 않고 종료합니다.
- 장 마감(15:30) 직후에는 데이터가 덜 들어왔을 수 있어 15:40 이후 실행을 권장합니다.
- 과거 시세는 `data/cache/krx/`에 저장해 두므로, 처음 한 번만 오래 걸립니다 (20거래일 약 30초).

## API 키 (선택)

`.env.example`을 `.env`로 복사해 채웁니다. 키가 없으면 해당 단계만 건너뜁니다.

| 변수 | 용도 | 발급 |
|---|---|---|
| `DART_API_KEY` | 공시 수집 | https://opendart.fss.or.kr |
| `ANTHROPIC_API_KEY` | AI 요약 | 내 컴퓨터에서는 `ant auth login`으로 대신 가능. GitHub Actions에는 키를 Secret으로 등록 |

## 주요 상승·하락 테마 (`src/themes.js`)

KRX가 공식 발표하는 섹터 지수(자동차, 반도체, 헬스케어 등 16개)와 테마 지수(2차전지, 바이오, 조선, AI 반도체, 방산 등 11개)의 그날 등락률로 순위를 매깁니다.

- 많이 오른 5개, 많이 내린 5개를 보여 주고, 각각 구성종목 상승·하락 수와 가장 많이 오르거나 내린 종목 3개를 붙입니다.
- 전체 27개 지수 등락률은 막대 그래프로 펼쳐 볼 수 있습니다.
- 쓰는 지수 목록은 `src/config.js`의 `THEME_INDICES`에서 고칩니다. 고배당·ESG·리츠 같은 전략 지수와, 반도체처럼 비슷한 지수가 겹치는 경우는 일부러 뺐습니다.
- 한계: KRX 테마 지수는 대부분 대형주 위주(TOP 10 등)라서, 소형주끼리 움직이는 테마는 잡히지 않습니다.
- AI 요약은 이 등락률 숫자를 시장 총평에 쓸 수 있지만, 테마가 움직인 원인은 덧붙이지 않습니다.

## AI 요약 (`src/summarize.js`)

수집이 끝나면 Claude(`claude-opus-5-5`)에 하루치 데이터를 한 번 보내 세 가지를 받습니다.

- `summary`: 오늘의 한 줄 (시장 흐름 2~3문장)
- `themes`: 공시로 같은 원인이 확인되는 종목 묶음 (최대 5개, 평균 등락률은 코드가 계산)
- `issues[].reason`: 종목별 등락 원인 1~2문장

근거 규칙:
- 프롬프트에서 입력된 공시 제목만 원인으로 쓰게 하고, 투자 권유·전망은 금지합니다.
- 코드에서도 한 번 더 거릅니다. 공시가 없는 종목의 `reason`은 모델이 무엇을 쓰든 `null`로 두고, 입력에 없는 종목 코드나 종목이 2개 미만인 테마는 버립니다.
- 따라서 **DART 키가 없으면 종목별 원인과 테마는 비어 있고, 시장 총평만 채워집니다.** 공시 없이 뉴스·테마만으로 움직인 종목도 원인이 비어 있게 됩니다 ("재료 미확인").

운영:
- JSON 스키마로 응답 형식을 고정합니다 (구조화된 출력).
- 모델이 안전 정책으로 거절하면 서버 쪽 대체 모델로 자동 재시도합니다 (`fallbacks: "default"`).
- 인증 정보가 없거나 호출이 실패해도 배치는 멈추지 않고, 요약 없이 시세 데이터를 저장합니다.
- 호출은 하루 1~2번 (16:30·18:30), 입력은 약 1만 자 수준입니다. 결과에는 사용 토큰 수가 `ai` 필드로 남습니다.

## 데이터 소스

| 데이터 | 소스 |
|---|---|
| 종목별 시세·거래대금 | KRX 정보데이터시스템 (MDCSTAT01501) |
| 지수 | KRX (MDCSTAT00101) |
| 투자자별 순매수 (시장 전체 / 종목별) | KRX (MDCSTAT02201 / MDCSTAT02401) |
| 공시 | DART 공시검색 API |

## 이슈 종목 선정 (`src/config.js`에서 조정)

| 분류 | 기준 |
|---|---|
| 상한가 / 하한가 | 등락률 ±29.5% 이상 |
| 급등 / 급락 | ±10% 이상, 거래대금 50억 원 이상 |
| 거래량 폭발 | 직전 20거래일 평균의 5배 이상, 거래대금 30억 원 이상 |
| 거래대금 상위 | 시장별 상위 20 |
| 신고가 / 신저가 | 캐시된 이력 기준 (60일 이상일 때만, 245일 이상이면 "52주") |
| 수급 | 외국인·기관 순매수/순매도 시장별 상위 10 |
| 공시 | `src/dart.js`의 키워드 규칙 (공급계약, 유상증자, 임상 등) |
| 신규상장 | 전 거래일에 없던 종목 (상한가로 분류하지 않음) |

종목마다 점수를 매겨 상위 50개를 남깁니다. 상한가·하한가와 중요 공시 종목은 항상 포함됩니다. 스팩은 제외합니다.

## 출력 형식 (요약)

```jsonc
{
  "date": "2026-12-24",
  "summary": null,        // AI 요약 단계에서 채울 자리 ("오늘의 한 줄")
  "themes": [],           // AI 요약 단계에서 채울 자리 (공시로 확인된 종목 묶음)
  "sectorThemes": { "up": [...], "down": [...], "all": [...] },  // KRX 섹터·테마 지수
  "market": { "kospi": { "index", "breadth", "investors" }, "kosdaq": { ... } },
  "categoryCounts": { "상한가": 2, "급등": 11, ... },
  "issues": [{
    "code", "name", "market", "close", "changeRate", "tradingValue",
    "volumeRatio", "return5d", "categories", "labels", "flows",
    "disclosures": [{ "title", "url" }],
    "reason": null, "score"
  }],
  "topDisclosures": [...],
  "flowTops": { "kospi": { "foreign": { "buy", "sell" }, "institution": {...} }, "kosdaq": {...} }
}
```

`data/latest.json`은 최신 결과, `data/index.json`은 저장된 날짜 목록입니다.

## 자동 실행 (GitHub Actions)

`.github/workflows/daily.yml`이 평일 16:30·18:30 (KST)에 실행하고 결과를 커밋합니다.
저장소 Settings → Secrets에 위 API 키를 등록하면 됩니다.

## 아직 없는 것

- 시장 조치 (투자경고·VI 발동) 수집
- KRX 사이트는 공식 API가 아니어서 응답 형식이 예고 없이 바뀔 수 있습니다. 장기 운영 시 KRX Open API(인증키 필요)나 증권사 API로 옮기는 것을 검토하세요.
