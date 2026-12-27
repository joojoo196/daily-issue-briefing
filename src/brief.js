// "오늘의 한 줄" — a fixed-template market summary built only from the collected
// numbers (no AI, no external calls). Returns null when there is nothing to say.

/** 원 → "1.56조 원" / "3,862억 원" */
function money(won) {
  const abs = Math.abs(won);
  if (abs >= 1e12) return `${(abs / 1e12).toFixed(2)}조 원`;
  return `${Math.round(abs / 1e8).toLocaleString('ko-KR')}억 원`;
}

const pct = (r) => `${Math.abs(r).toFixed(2)}%`;
const signedPct = (r) => `${r > 0 ? '+' : r < 0 ? '−' : ''}${Math.abs(r).toFixed(2)}%`;

function indexSentence(m) {
  if (!m?.index) return null;
  const { close, rate } = m.index;
  const level = close.toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const move = rate > 0 ? `${pct(rate)} 올라` : rate < 0 ? `${pct(rate)} 내려` : '보합으로';
  return `${m.name}${hasBatchim(m.name) ? '은' : '는'} ${move} ${level}`;
}

/** "기관이 1.56조 원 순매수했고, 외국인(3,862억 원)과 개인(1.20조 원)은 순매도했습니다." */
function investorSentence(m) {
  const inv = m?.investors;
  if (!inv) return null;
  const who = [
    ['외국인', inv.foreign],
    ['기관', inv.institution],
    ['개인', inv.individual],
  ].filter(([, v]) => typeof v === 'number' && Math.round(v / 1e8) !== 0);
  if (!who.length) return null;
  const buy = who.filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const sell = who.filter(([, v]) => v < 0).sort((a, b) => a[1] - b[1]);
  const list = (xs) => xs.map(([n, v]) => `${n}(${money(v)})`).join('과 ');
  const parts = [];
  if (buy.length) parts.push(`${list(buy)}이 순매수`);
  if (sell.length) parts.push(`${list(sell)}은 순매도`);
  return `${m.name}에서는 ${parts.join('하고, ')}했습니다.`;
}

/** Does the last Hangul syllable have a final consonant (은/는 choice)? */
function hasBatchim(word) {
  const c = word.charCodeAt(word.length - 1);
  return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 !== 0;
}

function themeSentence(st) {
  if (!st) return null;
  const fmt = (xs) => xs.slice(0, 3).map((t) => `${t.name}(${signedPct(t.rate)})`).join('·');
  const up = st.up ?? [];
  const down = st.down ?? [];
  if (up.length && down.length) return `업종·테마는 ${fmt(up)}가 강했고, ${fmt(down)}가 약했습니다.`;
  if (up.length) return `업종·테마는 ${fmt(up)}가 강했고, 내린 테마는 없었습니다.`;
  if (down.length) return `업종·테마는 ${fmt(down)}가 약했고, 오른 테마는 없었습니다.`;
  return null;
}

function countSentence(counts) {
  if (!counts) return null;
  const items = [
    ['상한가', counts['상한가']],
    ['하한가', counts['하한가']],
    ['신고가', counts['신고가']],
    ['공시', counts['공시']],
  ].filter(([, n]) => n > 0);
  if (!items.length) return null;
  return `이슈 종목 가운데 ${items.map(([k, n]) => `${k} ${n}개`).join(', ')}입니다.`;
}

export function buildSummary(report) {
  const { kospi, kosdaq } = report.market ?? {};
  const idx = [indexSentence(kospi), indexSentence(kosdaq)].filter(Boolean);
  const sentences = [];
  if (idx.length === 2) sentences.push(`${idx[0]}, ${idx[1]}에 마감했습니다.`);
  else if (idx.length === 1) sentences.push(`${idx[0]}에 마감했습니다.`);
  sentences.push(investorSentence(kospi), themeSentence(report.sectorThemes), countSentence(report.categoryCounts));
  const text = sentences.filter(Boolean).join(' ');
  return text || null;
}
