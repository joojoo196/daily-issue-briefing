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

export const MARKETS = [
  { id: 'STK', name: '코스피', indexGroup: '02', indexName: '코스피' },
  { id: 'KSQ', name: '코스닥', indexGroup: '03', indexName: '코스닥' },
];
