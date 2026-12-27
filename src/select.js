// Picks "issue stocks" from one market's data and scores them.
import { CONFIG } from './config.js';

export const CATEGORY = {
  LIMIT_UP: '상한가',
  LIMIT_DOWN: '하한가',
  SURGE: '급등',
  PLUNGE: '급락',
  VOLUME_SPIKE: '거래량 폭발',
  TOP_VALUE: '거래대금 상위',
  NEW_HIGH: '신고가',
  NEW_LOW: '신저가',
  DISCLOSURE: '공시',
  FLOW: '수급',
  NEW_LISTING: '신규상장',
};

const isSpac = (name) => /스팩|SPAC/i.test(name);

/** Per-stock stats from the history snapshots (newest first). */
function buildHistoryStats(history) {
  const stats = new Map();
  history.forEach(({ stocks }, idx) => {
    for (const s of stocks) {
      let st = stats.get(s.code);
      if (!st) stats.set(s.code, (st = { volumes: [], highs: [], closes: [], close5: null }));
      if (idx < CONFIG.lookbackDays && s.volume !== null) st.volumes.push(s.volume);
      if (s.high !== null) st.highs.push(s.high);
      if (s.close !== null) st.closes.push(s.close);
      if (idx === 4) st.close5 = s.close; // close 5 trading days ago
    }
  });
  return stats;
}

/**
 * @param market   { id, name }
 * @param stocks   today's snapshot
 * @param history  [{ date, stocks }] newest first
 * @param flows    { foreign: [{code, net}], institution: [...] }
 * @param disclosures  DART items for this market
 */
export function selectIssues({ market, stocks, history, flows, disclosures }) {
  const stats = buildHistoryStats(history);
  const days = history.length;
  const highWindow = days >= CONFIG.minHighDays ? days : 0;
  const highLabel = days >= CONFIG.yearHighDays ? '52주 신고가' : `${days}일 신고가`;
  const lowLabel = days >= CONFIG.yearHighDays ? '52주 신저가' : `${days}일 신저가`;

  const byCode = new Map();
  const get = (s) => {
    let it = byCode.get(s.code);
    if (!it) {
      const st = stats.get(s.code);
      const avgVol = st?.volumes.length ? st.volumes.reduce((a, b) => a + b, 0) / st.volumes.length : null;
      it = {
        code: s.code,
        name: s.name,
        market: market.name,
        division: s.division,
        close: s.close,
        change: s.change,
        changeRate: s.rate,
        volume: s.volume,
        tradingValue: s.value,
        marketCap: s.marketCap,
        volumeRatio: avgVol ? +(s.volume / avgVol).toFixed(1) : null,
        return5d: st?.close5 ? +(((s.close - st.close5) / st.close5) * 100).toFixed(1) : null,
        categories: [],
        labels: [],
        flows: {},
        disclosures: [],
        reason: null, // filled later by the AI summary step
        score: 0,
      };
      byCode.set(s.code, it);
    }
    return it;
  };
  const tag = (s, cat, label) => {
    const it = get(s);
    if (!it.categories.includes(cat)) it.categories.push(cat);
    if (label && !it.labels.includes(label)) it.labels.push(label);
    return it;
  };

  const universe = stocks.filter((s) => !(CONFIG.excludeSpac && isSpac(s.name)) && s.volume > 0);
  const stockByCode = new Map(universe.map((s) => [s.code, s]));

  // Listed today = absent from the previous trading day. Its price limit differs
  // (60~400% on day one), so it is never "상한가" / "급등".
  const prevCodes = history.length ? new Set(history[0].stocks.map((s) => s.code)) : null;

  for (const s of universe) {
    const r = s.rate ?? 0;
    if (prevCodes && !prevCodes.has(s.code)) {
      if (s.value >= CONFIG.surgeMinValue) tag(s, CATEGORY.NEW_LISTING, '신규상장');
      continue;
    }
    if (r >= CONFIG.limitRate) tag(s, CATEGORY.LIMIT_UP, '상한가');
    else if (r <= -CONFIG.limitRate) tag(s, CATEGORY.LIMIT_DOWN, '하한가');
    else if (r >= CONFIG.surgeRate && s.value >= CONFIG.surgeMinValue) tag(s, CATEGORY.SURGE);
    else if (r <= -CONFIG.surgeRate && s.value >= CONFIG.surgeMinValue) tag(s, CATEGORY.PLUNGE);

    const st = stats.get(s.code);
    if (st?.volumes.length >= 5 && s.value >= CONFIG.volumeSpikeMinValue) {
      const avg = st.volumes.reduce((a, b) => a + b, 0) / st.volumes.length;
      if (s.volume >= avg * CONFIG.volumeSpikeRatio) tag(s, CATEGORY.VOLUME_SPIKE);
    }

    if (highWindow && st?.highs.length >= CONFIG.minHighDays && s.high !== null) {
      if (s.high > Math.max(...st.highs) && r > 0) tag(s, CATEGORY.NEW_HIGH, highLabel);
      else if (s.close < Math.min(...st.closes) && r < 0) tag(s, CATEGORY.NEW_LOW, lowLabel);
    }
  }

  [...universe]
    .sort((a, b) => b.value - a.value)
    .slice(0, CONFIG.topValueCount)
    .forEach((s, i) => (tag(s, CATEGORY.TOP_VALUE).valueRank = i + 1));

  const flowTops = {};
  for (const [key, label] of [['foreign', '외국인'], ['institution', '기관']]) {
    const list = (flows[key] ?? []).filter((f) => stockByCode.has(f.code));
    const buys = [...list].sort((a, b) => b.net - a.net).slice(0, CONFIG.flowTopCount);
    const sells = [...list].sort((a, b) => a.net - b.net).slice(0, CONFIG.flowTopCount);
    flowTops[key] = { buy: buys, sell: sells };
    buys.forEach((f, i) => {
      const it = tag(stockByCode.get(f.code), CATEGORY.FLOW, `${label} 순매수 ${i + 1}위`);
      it.flows[key] = f.net;
    });
    sells.forEach((f, i) => {
      const it = tag(stockByCode.get(f.code), CATEGORY.FLOW, `${label} 순매도 ${i + 1}위`);
      it.flows[key] = f.net;
    });
  }

  for (const d of disclosures) {
    const s = stockByCode.get(d.code);
    if (!s) continue;
    const it = tag(s, CATEGORY.DISCLOSURE);
    it.disclosures.push({ title: d.title, weight: d.weight, url: d.url });
  }

  for (const it of byCode.values()) it.score = scoreIssue(it);

  return { issues: [...byCode.values()], flowTops };
}

/** Higher = more noteworthy. Rough by design; tune by looking at real days. */
export function scoreIssue(it) {
  const c = new Set(it.categories);
  // A new listing's first-day change is against the offer price, so cap its weight.
  const rate = c.has(CATEGORY.NEW_LISTING) ? 15 : Math.abs(it.changeRate ?? 0);
  let score = Math.min(rate, 30); // up to 30
  if (it.volumeRatio) score += Math.min(Math.log2(Math.max(it.volumeRatio, 1)) * 4, 20); // ×32 → 20
  if (c.has(CATEGORY.LIMIT_UP) || c.has(CATEGORY.LIMIT_DOWN)) score += 10;
  if (c.has(CATEGORY.NEW_HIGH) || c.has(CATEGORY.NEW_LOW)) score += 5;
  if (it.valueRank) score += Math.max(0, 11 - it.valueRank / 2); // 1위 → 10.5
  if (c.has(CATEGORY.FLOW)) score += 4;
  score += Math.min(it.disclosures.reduce((a, d) => a + d.weight, 0), 20);
  return +score.toFixed(1);
}

/**
 * Final list: everything at the price limit or with a heavy disclosure is always kept,
 * the rest fill up to maxIssues by score.
 */
export function pickTop(issues, max = CONFIG.maxIssues) {
  const must = (it) =>
    it.categories.includes(CATEGORY.LIMIT_UP) ||
    it.categories.includes(CATEGORY.LIMIT_DOWN) ||
    it.disclosures.some((d) => d.weight >= 15);
  const sorted = [...issues].sort((a, b) => b.score - a.score);
  const required = sorted.filter(must);
  const rest = sorted.filter((it) => !must(it)).slice(0, Math.max(0, max - required.length));
  return [...required, ...rest].sort((a, b) => b.score - a.score);
}
