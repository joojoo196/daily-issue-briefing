// Daily issue-stock batch.
//   node src/index.js                 → catch up: every trading day since the newest
//                                       one in data/index.json, up to the latest closed
//                                       session (today after 15:40 KST, else yesterday)
//   node src/index.js --date 20261224 → a specific trading day
//   node src/index.js --lookback 250  → longer history (enables "52주 신고가")
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIG, MARKETS } from './config.js';
import { fetchStocks, getHistory, fetchIndex, fetchInvestorTotals, fetchNetBuyByStock, fetchIndustries } from './krx.js';
import { fetchDisclosures } from './dart.js';
import { buildSummary } from './brief.js';
import { collectThemes } from './themes.js';
import { selectIssues, pickTop, CATEGORY } from './select.js';
import { todayKST, nowKSTIso, dashed, readJson, writeJson, log, shiftDate } from './util.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function parseArgs(argv) {
  const args = { date: null, lookback: CONFIG.lookbackDays, out: path.join(ROOT, 'data') };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--date') args.date = argv[++i]?.replace(/-/g, '');
    else if (argv[i] === '--lookback') args.lookback = Number(argv[++i]);
    else if (argv[i] === '--out') args.out = path.resolve(argv[++i]);
  }
  if (args.date && !/^\d{8}$/.test(args.date)) throw new Error('--date must be YYYYMMDD');
  return args;
}

const MAX_CATCH_UP_DAYS = 14;

/** Latest day whose session has closed: today after 15:40 KST, otherwise yesterday. */
function latestClosedDay() {
  const kst = new Date(Date.now() + 9 * 3600 * 1000);
  const minutes = kst.getUTCHours() * 60 + kst.getUTCMinutes();
  return minutes >= 15 * 60 + 40 ? todayKST() : shiftDate(todayKST(), -1);
}

/**
 * Days to run without --date. GitHub's scheduler can start a run many hours
 * late, and a day can fail (KRX throttling), so instead of trusting the clock we
 * run every weekday of the last MAX_CATCH_UP_DAYS days that is not published yet
 * (holidays cost one request each and are skipped), and always redo the latest
 * closed day (late disclosures).
 */
async function daysToRun(out) {
  const end = latestClosedDay();
  const idx = (await readJson(path.join(out, 'index.json'))) ?? { dates: [] };
  const have = new Set(idx.dates.map((d) => d.replace(/-/g, '')));
  const days = [];
  for (let d = shiftDate(end, -(MAX_CATCH_UP_DAYS - 1)); d <= end; d = shiftDate(d, 1)) {
    const wd = new Date(Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8))).getUTCDay();
    if (wd !== 0 && wd !== 6 && (!have.has(d) || d === end)) days.push(d);
  }
  return days;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const days = args.date ? [args.date] : await daysToRun(args.out);
  if (!days.length) return log('Nothing to do (weekend).');
  log(`Days to run: ${days.map(dashed).join(', ')}`);
  const failed = [];
  for (const d of days) {
    try {
      await runDay(d, args);
    } catch (e) {
      // One bad day (KRX maintenance page, etc.) must not block the others.
      log(`  FAILED ${dashed(d)}: ${e.message}`);
      failed.push(d);
    }
  }
  if (failed.length) throw new Error(`Failed: ${failed.map(dashed).join(', ')}`);
}

async function runDay(date, args) {
  const cacheDir = path.join(args.out, 'cache', 'krx');
  log(`Batch for ${dashed(date)} (lookback ${args.lookback} trading days)`);

  // 1. Today's prices. No data → holiday: stop quietly.
  const today = {};
  for (const m of MARKETS) {
    today[m.id] = await fetchStocks(m.id, date);
    if (!today[m.id]) {
      log(`No trading data for ${dashed(date)} — holiday or weekend. Nothing written.`);
      return;
    }
    log(`  ${m.name}: ${today[m.id].length} stocks`);
  }

  // 2. Disclosures (one call for both markets).
  const disclosures = await fetchDisclosures(date, process.env.DART_API_KEY);
  log(`  DART: ${disclosures.length} notable disclosures`);

  // 3. Per market: history, index, flows, selection.
  const market = {};
  const allIssues = [];
  const flowTops = {};
  for (const m of MARKETS) {
    log(`  ${m.name}: history / index / flows`);
    const history = await getHistory(cacheDir, m.id, date, args.lookback);
    const [index, investors, foreign, institution] = [
      await fetchIndex(m, date),
      await fetchInvestorTotals(m.id, date),
      await fetchNetBuyByStock(m.id, date, 'foreign'),
      await fetchNetBuyByStock(m.id, date, 'institution'),
    ];

    const stocks = today[m.id];
    const breadth = { up: 0, down: 0, flat: 0 };
    for (const s of stocks) {
      if (s.dir === '1' || s.dir === '4') breadth.up++;
      else if (s.dir === '2' || s.dir === '5') breadth.down++;
      else breadth.flat++;
    }
    market[m.id === 'STK' ? 'kospi' : 'kosdaq'] = { name: m.name, index, breadth, investors };

    const res = selectIssues({
      market: m,
      stocks,
      history,
      flows: { foreign, institution },
      disclosures: disclosures.filter((d) => d.market === m.name),
    });
    allIssues.push(...res.issues);
    flowTops[m.id === 'STK' ? 'kospi' : 'kosdaq'] = res.flowTops;
  }

  // 4. Final list.
  const issues = pickTop(allIssues);
  log(`  Candidates ${allIssues.length} → ${issues.length} issues`);

  // 4b. Rising / falling themes from KRX sector & theme indices.
  let sectorThemes = null;
  let membership = new Map();
  try {
    const t = await collectThemes(date);
    if (t) {
      sectorThemes = t.report;
      membership = t.membership;
      log(`  Themes: up ${sectorThemes.up.map((x) => x.name).join(', ') || '-'} / down ${sectorThemes.down.map((x) => x.name).join(', ') || '-'}`);
    }
  } catch (e) {
    log(`  Themes failed: ${e.message}`);
  }

  // 4c. What each issue stock belongs to: KRX 업종 (every stock) and the KRX
  // theme/sector indices it is a constituent of (mostly large caps).
  for (const m of MARKETS) {
    try {
      const industries = await fetchIndustries(m.id, date);
      for (const it of issues.filter((i) => i.market === m.name)) it.industry = industries.get(it.code) ?? null;
    } catch (e) {
      log(`  Industries failed (${m.name}): ${e.message}`);
    }
  }
  for (const it of issues) it.themes = (membership.get(it.code) ?? []).map((t) => t.name);

  const categoryCounts = Object.fromEntries(
    Object.values(CATEGORY).map((c) => [c, issues.filter((i) => i.categories.includes(c)).length]),
  );

  const nameOf = new Map(allIssues.map((i) => [i.code, i.name]));
  const report = {
    date: dashed(date),
    generatedAt: nowKSTIso(),
    sources: {
      prices: 'KRX 정보데이터시스템',
      disclosures: process.env.DART_API_KEY ? '금융감독원 DART' : null,
    },
    summary: null, // "오늘의 한 줄" — fixed template, see brief.js
    sectorThemes, // KRX sector/theme indices: { up, down, all }
    market,
    categoryCounts,
    issues,
    topDisclosures: disclosures
      .filter((d) => d.weight >= 15)
      .map(({ code, corp, market: mk, title, url }) => ({ code, corp, market: mk, title, url })),
    flowTops: Object.fromEntries(
      Object.entries(flowTops).map(([mk, f]) => [
        mk,
        Object.fromEntries(
          Object.entries(f).map(([inv, sides]) => [
            inv,
            Object.fromEntries(
              Object.entries(sides).map(([side, list]) => [
                side,
                list.map((x) => ({ code: x.code, name: nameOf.get(x.code) ?? x.name, net: x.net })),
              ]),
            ),
          ]),
        ),
      ]),
    ),
  };

  // 5. "오늘의 한 줄" from the numbers above (template, no external calls).
  report.summary = buildSummary(report);

  const dailyFile = path.join(args.out, 'daily', `${report.date}.json`);
  await writeJson(dailyFile, report, true);

  const indexFile = path.join(args.out, 'index.json');
  const idx = (await readJson(indexFile)) ?? { dates: [] };
  idx.dates = [...new Set([report.date, ...idx.dates])].sort().reverse();
  await writeJson(indexFile, idx, true);
  // Re-running an older day must not replace the newest briefing.
  if (idx.dates[0] === report.date) await writeJson(path.join(args.out, 'latest.json'), report, true);

  log(`Done → ${path.relative(ROOT, dailyFile)}`);
  log(`  ${Object.entries(categoryCounts).filter(([, n]) => n).map(([c, n]) => `${c} ${n}`).join(' · ')}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
