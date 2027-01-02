// KRX 정보데이터시스템 (data.krx.co.kr) — the same JSON endpoint the website uses.
import path from 'node:path';
import { CONFIG } from './config.js';
import { num, sleep, readJson, writeJson, shiftDate, log } from './util.js';

const URL = 'https://data.krx.co.kr/comm/bldAttendant/getJsonData.cmd';
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (compatible; daily-issue-batch)',
  Referer: 'https://data.krx.co.kr/contents/MDC/MDI/mdiLoader/index.cmd',
  'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
};

async function krx(params, attempt = 1) {
  await sleep(CONFIG.krxDelayMs);
  try {
    const res = await fetch(URL, { method: 'POST', headers: HEADERS, body: new URLSearchParams(params) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    return json.OutBlock_1 ?? json.output ?? json.block1 ?? [];
  } catch (e) {
    if (attempt >= 4) throw new Error(`KRX ${params.bld} failed: ${e.message}`);
    // KRX throttles bursts (HTTP 403); back off longer each time: 5s, 15s, 30s.
    await sleep([5000, 15000, 30000][attempt - 1]);
    return krx(params, attempt + 1);
  }
}

/**
 * All listed stocks of one market for one day.
 * Returns null when the day is not a trading day (KRX returns "-" for every close).
 */
export async function fetchStocks(marketId, date) {
  const rows = await krx({
    bld: 'dbms/MDC/STAT/standard/MDCSTAT01501',
    mktId: marketId,
    trdDd: date,
    share: '1',
    money: '1',
    csvxls_isNo: 'false',
  });
  const stocks = rows
    .map((r) => ({
      code: r.ISU_SRT_CD,
      name: r.ISU_ABBRV,
      division: r.SECT_TP_NM || '', // 소속부 (KOSDAQ only), not an industry
      close: num(r.TDD_CLSPRC),
      change: num(r.CMPPREVDD_PRC),
      rate: num(r.FLUC_RT),
      dir: r.FLUC_TP_CD, // 1 up, 2 down, 3 flat (0 = no trade)
      high: num(r.TDD_HGPRC),
      volume: num(r.ACC_TRDVOL),
      value: num(r.ACC_TRDVAL),
      marketCap: num(r.MKTCAP),
    }))
    .filter((s) => s.close !== null);
  return stocks.length ? stocks : null;
}

/** Same as fetchStocks, cached on disk (past days never change). */
export async function getStocksCached(cacheDir, marketId, date) {
  const file = path.join(cacheDir, `${date}_${marketId}.json`);
  const cached = await readJson(file);
  if (cached) return cached.holiday ? null : cached.stocks;
  const stocks = await fetchStocks(marketId, date);
  await writeJson(file, stocks ? { stocks } : { holiday: true });
  return stocks;
}

/**
 * Walk back from the day before `date` and collect `count` trading days of snapshots.
 * Returns [{ date, stocks }] newest first.
 */
export async function getHistory(cacheDir, marketId, date, count) {
  const out = [];
  let d = date;
  let guard = 0;
  while (out.length < count && guard < count * 2 + 15) {
    d = shiftDate(d, -1);
    guard++;
    const dow = new Date(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}T00:00:00Z`).getUTCDay();
    if (dow === 0 || dow === 6) continue;
    const stocks = await getStocksCached(cacheDir, marketId, d);
    if (stocks) out.push({ date: d, stocks });
  }
  if (out.length < count) log(`  ${marketId}: history has ${out.length}/${count} trading days`);
  return out;
}

/** Index close for the market (코스피 / 코스닥). */
export async function fetchIndex(market, date) {
  const rows = await krx({
    bld: 'dbms/MDC/STAT/standard/MDCSTAT00101',
    idxIndMidclssCd: market.indexGroup,
    trdDd: date,
    share: '2',
    money: '3',
    csvxls_isNo: 'false',
  });
  const r = rows.find((x) => x.IDX_NM === market.indexName);
  if (!r) return null;
  const sign = r.FLUC_TP_CD === '2' ? -1 : 1;
  return {
    close: num(r.CLSPRC_IDX),
    change: sign * Math.abs(num(r.CMPPREVDD_IDX) ?? 0),
    rate: sign * Math.abs(num(r.FLUC_RT) ?? 0),
  };
}

/** KRX 업종 (industry) of every stock in one market → Map(code → 업종명). */
export async function fetchIndustries(marketId, date) {
  const rows = await krx({
    bld: 'dbms/MDC/STAT/standard/MDCSTAT03901',
    mktId: marketId,
    trdDd: date,
    money: '1',
    csvxls_isNo: 'false',
  });
  return new Map(rows.map((r) => [r.ISU_SRT_CD, r.IDX_IND_NM?.trim()]).filter(([, v]) => v));
}

/** Every index in one KRX index list (e.g. '01' KRX, '04' 테마) for one day. */
export async function fetchIndexGroup(group, date) {
  const rows = await krx({
    bld: 'dbms/MDC/STAT/standard/MDCSTAT00101',
    idxIndMidclssCd: group,
    trdDd: date,
    share: '2',
    money: '3',
    csvxls_isNo: 'false',
  });
  return rows.map((r) => {
    const sign = r.FLUC_TP_CD === '2' ? -1 : 1;
    return { name: r.IDX_NM.trim(), close: num(r.CLSPRC_IDX), rate: num(r.FLUC_RT) === null ? null : sign * Math.abs(num(r.FLUC_RT)) };
  });
}

/** Constituents of one index with their change that day. */
export async function fetchIndexConstituents([fullCode, shortCode], date) {
  const rows = await krx({
    bld: 'dbms/MDC/STAT/standard/MDCSTAT00601',
    indIdx: fullCode,
    indIdx2: shortCode,
    trdDd: date,
    money: '3',
    csvxls_isNo: 'false',
  });
  return rows.map((r) => {
    const sign = r.FLUC_TP_CD === '2' ? -1 : 1;
    return { code: r.ISU_SRT_CD, name: r.ISU_ABBRV, rate: num(r.FLUC_RT) === null ? null : sign * Math.abs(num(r.FLUC_RT)) };
  });
}

/** Market-wide net buying by investor type (원). */
export async function fetchInvestorTotals(marketId, date) {
  const rows = await krx({
    bld: 'dbms/MDC/STAT/standard/MDCSTAT02201',
    locale: 'ko_KR',
    inqTpCd: '1',
    trdVolVal: '2',
    askBid: '3',
    mktId: marketId,
    strtDd: date,
    endDd: date,
    share: '1',
    money: '1',
    csvxls_isNo: 'false',
  });
  const pick = (name) => num(rows.find((r) => r.INVST_TP_NM === name)?.NETBID_TRDVAL);
  return {
    foreign: pick('외국인'),
    institution: pick('기관합계'),
    individual: pick('개인'),
    otherCorp: pick('기타법인'),
  };
}

const INVESTOR_CODES = { foreign: '9000', institution: '7050' };

/** Per-stock net buying for one investor type, all stocks of the market (원). */
export async function fetchNetBuyByStock(marketId, date, investor) {
  const rows = await krx({
    bld: 'dbms/MDC/STAT/standard/MDCSTAT02401',
    locale: 'ko_KR',
    mktId: marketId,
    invstTpCd: INVESTOR_CODES[investor],
    strtDd: date,
    endDd: date,
    share: '1',
    money: '1',
    csvxls_isNo: 'false',
  });
  return rows.map((r) => ({ code: r.ISU_SRT_CD, name: r.ISU_NM, net: num(r.NETBID_TRDVAL) ?? 0 }));
}
