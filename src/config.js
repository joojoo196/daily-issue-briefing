// Selection thresholds. Tune these as you run the service.
export const CONFIG = {
  // 상한가 / 하한가: KRX price limit is ±30%, tick rounding puts closes around 29.5~30%.
  limitRate: 29.5,

  // 급등 / 급락: |change| ≥ this AND trading value ≥ surgeMinValue (filters thin stocks)
  surgeRate: 10,
  surgeMinValue: 5_000_000_000, // 50억 원

  // 거래량 폭발: today's volume ≥ N × average of the previous lookback days
  volumeSpikeRatio: 5,
  volumeSpikeMinValue: 3_000_000_000, // 30억 원

  // 거래대금 상위 N per market
  topValueCount: 20,

  // 외국인·기관 순매수/순매도 상위 N per market
  flowTopCount: 10,

  // Trading days of history used for average volume and 5-day return
  lookbackDays: 20,

  // New-high check needs this many cached days to be labelled "52주 신고가".
  // With fewer days, a high over ≥ 60 cached days is labelled "N일 신고가".
  yearHighDays: 245,
  minHighDays: 60,

  // How many issue stocks end up in the output
  maxIssues: 50,

  // Exclude SPACs (기업인수목적회사) from issues
  excludeSpac: true,

  // Politeness delay between KRX requests (ms)
  krxDelayMs: 300,

};

// KRX indices used for "주요 상승·하락 테마". Official KRX sector and theme indices
// (data.krx.co.kr → 지수 → KRX/테마). Strategy indices (고배당, ESG, 리츠 …) and
// near-duplicates (반도체 Top 15, K-AI 반도체 …) are left out on purpose.
// group: index list it appears in (MDCSTAT00101 idxIndMidclssCd), id: [full_code, short_code].
export const THEME_INDICES = [
  // KRX 섹터 지수
  { name: '자동차', index: 'KRX 자동차', kind: '섹터', group: '01', id: ['5', '043'] },
  { name: '반도체', index: 'KRX 반도체', kind: '섹터', group: '01', id: ['5', '044'] },
  { name: '헬스케어', index: 'KRX 헬스케어', kind: '섹터', group: '01', id: ['5', '045'] },
  { name: '은행', index: 'KRX 은행', kind: '섹터', group: '01', id: ['5', '046'] },
  { name: '에너지화학', index: 'KRX 에너지화학', kind: '섹터', group: '01', id: ['5', '048'] },
  { name: '철강', index: 'KRX 철강', kind: '섹터', group: '01', id: ['5', '049'] },
  { name: '방송통신', index: 'KRX 방송통신', kind: '섹터', group: '01', id: ['5', '051'] },
  { name: '건설', index: 'KRX 건설', kind: '섹터', group: '01', id: ['5', '052'] },
  { name: '증권', index: 'KRX 증권', kind: '섹터', group: '01', id: ['5', '054'] },
  { name: '기계장비', index: 'KRX 기계장비', kind: '섹터', group: '01', id: ['5', '055'] },
  { name: '보험', index: 'KRX 보험', kind: '섹터', group: '01', id: ['5', '056'] },
  { name: '운송', index: 'KRX 운송', kind: '섹터', group: '01', id: ['5', '057'] },
  { name: '경기소비재', index: 'KRX 경기소비재', kind: '섹터', group: '01', id: ['5', '061'] },
  { name: '필수소비재', index: 'KRX 필수소비재', kind: '섹터', group: '01', id: ['5', '062'] },
  { name: 'K콘텐츠', index: 'KRX K콘텐츠', kind: '섹터', group: '01', id: ['5', '063'] },
  { name: '유틸리티', index: 'KRX 유틸리티', kind: '섹터', group: '01', id: ['5', '065'] },
  // KRX 테마 지수
  { name: '2차전지', index: 'KRX 2차전지 TOP 10 지수', kind: '테마', group: '04', id: ['5', '412'] },
  { name: '바이오', index: 'KRX 바이오 TOP 10 지수', kind: '테마', group: '04', id: ['5', '413'] },
  { name: '인터넷', index: 'KRX 인터넷 TOP 10 지수', kind: '테마', group: '04', id: ['5', '414'] },
  { name: '게임', index: 'KRX 게임 TOP 10 지수', kind: '테마', group: '04', id: ['5', '415'] },
  { name: '전기차', index: 'KRX 전기차 Top 15', kind: '테마', group: '04', id: ['5', '421'] },
  { name: 'AI 전력인프라', index: 'KRX-Akros AI 전력인프라 지수', kind: '테마', group: '04', id: ['5', '448'] },
  { name: '소버린 AI', index: 'KRX 코리아 소버린 AI 지수', kind: '테마', group: '04', id: ['5', '449'] },
  { name: 'AI 반도체', index: 'KRX AI 반도체 지수', kind: '테마', group: '04', id: ['5', '450'] },
  { name: '조선', index: 'KRX 조선 TOP10 지수', kind: '테마', group: '04', id: ['5', '451'] },
  { name: '기술이전 바이오', index: 'KRX 기술이전 바이오 지수', kind: '테마', group: '04', id: ['5', '452'] },
  { name: '방산', index: 'KRX K-AI 방산TOP5+ 지수', kind: '테마', group: '04', id: ['5', '456'] },
];

// How many rising / falling themes to feature, and leaders shown per theme
export const THEME_TOP = 5;
export const THEME_LEADERS = 3;

export const MARKETS = [
  { id: 'STK', name: '코스피', indexGroup: '02', indexName: '코스피' },
  { id: 'KSQ', name: '코스닥', indexGroup: '03', indexName: '코스닥' },
];
