// Renders data/daily/<date>.json (written by src/index.js). No build step, no dependencies.

const PAGE_SIZE = 20;
const CATEGORY_ORDER = ['상한가', '하한가', '급등', '급락', '거래량 폭발', '신고가', '신저가', '공시', '수급', '신규상장', '거래대금 상위'];
const UP_CATS = new Set(['상한가', '급등', '신고가']);
const DOWN_CATS = new Set(['하한가', '급락', '신저가']);
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

const $ = (id) => document.getElementById(id);
const state = { report: null, dates: [], market: '', category: '', query: '', shown: PAGE_SIZE, flowMarket: 'kospi' };

// ---------- formatting ----------
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const safeUrl = (u) => (/^https?:\/\//i.test(u ?? '') ? esc(u) : '#');
const nf = new Intl.NumberFormat('ko-KR');
const nf2 = new Intl.NumberFormat('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dirClass = (v) => (v > 0 ? 'up' : v < 0 ? 'down' : '');
const signed = (v, digits = 2) => {
  if (v === null || v === undefined) return '–';
  const s = Math.abs(v).toFixed(digits);
  return v > 0 ? `+${s}` : v < 0 ? `−${s}` : s;
};
/** 원 → "1,234억" / "1.2조", optional sign */
function won(v, withSign = false) {
  if (v === null || v === undefined) return '–';
  const a = Math.abs(v);
  const body = a >= 1e12 ? `${(a / 1e12).toFixed(a >= 1e13 ? 1 : 2)}조` : `${nf.format(Math.round(a / 1e8))}억`;
  if (!withSign) return body;
  return v > 0 ? `+${body}` : v < 0 ? `−${body}` : body;
}
function dateLabel(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const wd = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${y}년 ${m}월 ${d}일 (${wd})`;
}

// ---------- data ----------
async function getJson(url) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
  return res.json();
}

async function load() {
  const wanted = new URLSearchParams(location.search).get('date');
  try {
    const index = await getJson('data/index.json').catch(() => ({ dates: [] }));
    state.dates = index.dates ?? [];
    const date = wanted && state.dates.includes(wanted) ? wanted : state.dates[0];
    if (!date) throw new Error('아직 수집된 데이터가 없습니다. 배치를 먼저 실행하세요 (npm run batch).');
    if (wanted && wanted !== date) showError(`${wanted} 데이터가 없어 가장 최근 거래일을 보여 드립니다.`);
    state.report = await getJson(`data/daily/${date}.json`);
    renderAll();
  } catch (e) {
    showError(e.message);
    $('asof').textContent = '데이터를 불러오지 못했습니다.';
  } finally {
    $('app').setAttribute('aria-busy', 'false');
  }
}

function showError(msg) {
  const el = $('error');
  el.textContent = msg;
  el.hidden = false;
}

// ---------- render ----------
function renderAll() {
  const r = state.report;
  // Show the day too when the batch ran on a later day (re-runs, backfills).
  const gen = r.generatedAt ?? '';
  const time = gen.slice(11, 16);
  const genDay = gen.slice(0, 10);
  const updated = !time ? '' : genDay === r.date ? `${time} 업데이트` : `${+genDay.slice(5, 7)}/${+genDay.slice(8, 10)} ${time} 업데이트`;
  $('asof').textContent = `${dateLabel(r.date)} · 장 마감 기준${updated ? ` · ${updated}` : ''} · 이슈 종목 ${r.issues.length}개`;
  document.title = `${r.date} 이슈 종목 브리핑`;

  renderDateNav();
  renderMarket();
  renderSummary();
  renderSectorThemes();
  renderFilters();
  renderRows();
  renderDisclosures();
  renderFlows();

  const s = r.sources ?? {};
  $('sources').textContent = `출처: 시세 ${s.prices ?? 'KRX'}${s.disclosures ? ` · 공시 ${s.disclosures} (원문 링크)` : ''}`;
}

function renderDateNav() {
  const { dates, report } = state;
  const i = dates.indexOf(report.date);
  $('cal-label').textContent = report.date.replaceAll('-', '.');
  setupCalendar();
  const prev = dates[i + 1];
  const next = dates[i - 1];
  $('prev').hidden = !prev;
  $('next').hidden = !next;
  if (prev) $('prev').href = `?date=${prev}`;
  if (next) $('next').href = `?date=${next}`;
}

// ---------- calendar ----------
const cal = { month: null, bound: false }; // month: "YYYY-MM"

const monthOf = (iso) => iso.slice(0, 7);
function shiftMonth(ym, delta) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function renderCalendar() {
  const have = new Set(state.dates);
  const first = monthOf(state.dates[state.dates.length - 1]);
  const last = monthOf(state.dates[0]);
  const [y, m] = cal.month.split('-').map(Number);
  $('cal-title').textContent = `${y}년 ${m}월`;
  $('cal-prev').disabled = cal.month <= first;
  $('cal-next').disabled = cal.month >= last;

  const lead = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells = Array.from({ length: lead }, () => '<span></span>');
  for (let d = 1; d <= days; d++) {
    const iso = `${cal.month}-${String(d).padStart(2, '0')}`;
    const wd = (lead + d - 1) % 7;
    const cls = wd === 0 ? ' sun' : wd === 6 ? ' sat' : '';
    if (have.has(iso)) {
      const cur = iso === state.report.date;
      cells.push(`<a class="cal-day on${cur ? ' cur' : ''}${cls}" href="?date=${iso}" aria-label="${esc(dateLabel(iso))}${cur ? ', 보고 있는 날짜' : ''}"${cur ? ' aria-current="date"' : ''}>${d}</a>`);
    } else {
      cells.push(`<span class="cal-day${cls}" aria-hidden="true">${d}</span>`);
    }
  }
  $('cal-days').innerHTML = cells.join('');
}

function openCalendar(open) {
  $('cal').hidden = !open;
  $('cal-btn').setAttribute('aria-expanded', String(open));
  if (open) {
    cal.month = monthOf(state.report.date);
    renderCalendar();
    // Open toward whichever side has room (button sits left on phones, right on desktop).
    const el = $('cal');
    el.classList.remove('left');
    if (el.getBoundingClientRect().left < 8) el.classList.add('left');
    ($('cal-days').querySelector('.cur') ?? $('cal-days').querySelector('a') ?? $('cal-prev')).focus();
  }
}

function setupCalendar() {
  if (cal.bound) return;
  cal.bound = true;
  $('cal-btn').onclick = () => openCalendar($('cal').hidden);
  $('cal-prev').onclick = () => { cal.month = shiftMonth(cal.month, -1); renderCalendar(); };
  $('cal-next').onclick = () => { cal.month = shiftMonth(cal.month, 1); renderCalendar(); };
  document.addEventListener('click', (e) => {
    if (!$('cal').hidden && !e.target.closest('.cal-wrap')) openCalendar(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('cal').hidden) { openCalendar(false); $('cal-btn').focus(); }
  });
  // Arrow keys move between days that have a briefing.
  $('cal-days').addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 }[e.key];
    if (!step) return;
    const links = [...$('cal-days').querySelectorAll('a')];
    const i = links.indexOf(document.activeElement);
    if (i < 0) return;
    e.preventDefault();
    links[Math.min(Math.max(i + step, 0), links.length - 1)].focus();
  });
}

function indexCard(m) {
  if (!m) return '';
  const idx = m.index ?? {};
  const b = m.breadth ?? {};
  const arrow = idx.change > 0 ? '▲' : idx.change < 0 ? '▼' : '';
  return `<div class="card">
    <div class="card-label">${esc(m.name)}</div>
    <div class="card-value num">${idx.close != null ? nf2.format(idx.close) : '–'}</div>
    <div class="card-change num ${dirClass(idx.change)}">${arrow} ${nf2.format(Math.abs(idx.change ?? 0))} (${signed(idx.rate)}%)</div>
    <div class="card-foot">상승 ${nf.format(b.up ?? 0)} · 하락 ${nf.format(b.down ?? 0)} · 보합 ${nf.format(b.flat ?? 0)}</div>
  </div>`;
}

function investorCard(m) {
  if (!m?.investors) return '';
  const row = (label, v) => `<div><span>${label}</span><b class="num ${dirClass(v)}">${won(v, true)}</b></div>`;
  const inv = m.investors;
  return `<div class="card">
    <div class="card-label">투자자별 순매수 (${esc(m.name)})</div>
    <div class="kv">${row('외국인', inv.foreign)}${row('기관', inv.institution)}${row('개인', inv.individual)}</div>
  </div>`;
}

function renderMarket() {
  const { kospi, kosdaq } = state.report.market ?? {};
  $('market').innerHTML = indexCard(kospi) + indexCard(kosdaq) + investorCard(kospi) + investorCard(kosdaq);
}

function renderSummary() {
  const r = state.report;
  $('summary').hidden = !r.summary;
  if (r.summary) $('summary-text').textContent = r.summary;
}

function themeItem(t, dir) {
  const b = t.breadth;
  const meta = b ? `구성종목 ${b.total}개 중 상승 ${b.up} · 하락 ${b.down}` : '';
  const leaders = (t.leaders ?? [])
    .map((l) => `<span class="tag ${dir}">${esc(l.name)} ${signed(l.rate)}%</span>`)
    .join('');
  return `<li>
    <div class="theme-row">
      <span class="theme-name">${esc(t.name)}<span class="kind" title="${esc(t.index)}">${esc(t.kind)}</span></span>
      <span class="theme-rate ${dir}">${signed(t.rate)}%</span>
    </div>
    ${meta ? `<div class="theme-meta">${meta}</div>` : ''}
    ${leaders ? `<div class="tags" aria-label="${dir === 'up' ? '많이 오른' : '많이 내린'} 종목">${leaders}</div>` : ''}
  </li>`;
}

function renderSectorThemes() {
  const st = state.report.sectorThemes;
  $('sector-themes-section').hidden = !st;
  if (!st) return;
  const list = (items, dir, emptyText) => (items.length ? items.map((t) => themeItem(t, dir)).join('') : `<li><p class="note">${emptyText}</p></li>`);
  $('themes-up').innerHTML = list(st.up, 'up', '오늘 오른 테마가 없습니다.');
  $('themes-down').innerHTML = list(st.down, 'down', '오늘 내린 테마가 없습니다.');

  const all = st.all ?? [];
  const max = Math.max(...all.map((t) => Math.abs(t.rate)), 0.01);
  $('themes-all-label').textContent = `전체 ${all.length}개 테마 등락률 보기`;
  $('themes-all').innerHTML = all
    .map((t) => {
      const w = ((Math.abs(t.rate) / max) * 50).toFixed(1);
      const dir = dirClass(t.rate);
      return `<li>
        <span>${esc(t.name)}<span class="kind">${esc(t.kind)}</span></span>
        <span class="track" aria-hidden="true">${dir ? `<span class="fill ${dir}" style="width:${w}%"></span>` : ''}</span>
        <span class="v ${dir}">${signed(t.rate)}%</span>
      </li>`;
    })
    .join('');
}

function marketIssues() {
  return state.report.issues.filter((i) => !state.market || i.market === state.market);
}

function renderFilters() {
  const list = marketIssues();
  const counts = {};
  for (const i of list) for (const c of i.categories) counts[c] = (counts[c] ?? 0) + 1;
  const cats = CATEGORY_ORDER.filter((c) => counts[c]);
  if (state.category && !counts[state.category]) state.category = '';

  const chip = (value, label, n) =>
    `<button type="button" data-cat="${esc(value)}" aria-pressed="${state.category === value}">${esc(label)}<span class="n">${n}</span></button>`;
  $('category-filter').innerHTML = chip('', '전체', list.length) + cats.map((c) => chip(c, c, counts[c])).join('');

  for (const b of document.querySelectorAll('#market-filter button')) {
    b.setAttribute('aria-pressed', String(b.dataset.market === state.market));
  }
}

function filteredIssues() {
  const q = state.query.trim().toLowerCase();
  return marketIssues().filter(
    (i) =>
      (!state.category || i.categories.includes(state.category)) &&
      (!q || i.name.toLowerCase().includes(q) || i.code.includes(q)),
  );
}

/** Facts the numeric columns don't already show. */
function factLine(i) {
  const parts = [];
  if (i.categories.includes('신규상장')) parts.push('오늘 신규 상장 (등락률은 공모가 대비)');
  if (i.valueRank) parts.push(`${i.market} 거래대금 ${i.valueRank}위`);
  const f = i.flows ?? {};
  if (f.foreign != null) parts.push(`외국인 ${f.foreign >= 0 ? '순매수' : '순매도'} ${won(Math.abs(f.foreign))}`);
  if (f.institution != null) parts.push(`기관 ${f.institution >= 0 ? '순매수' : '순매도'} ${won(Math.abs(f.institution))}`);
  return parts.join(' · ');
}

function rowHtml(i) {
  const src = state.report.sources ?? {};
  const tags = [];
  for (const c of i.categories) {
    if (c === '거래대금 상위' || c === '수급') continue; // shown in the fact line
    const label = c === '신고가' || c === '신저가' ? i.labels.find((l) => l.includes(c)) ?? c : c;
    tags.push(`<span class="tag ${UP_CATS.has(c) ? 'up' : DOWN_CATS.has(c) ? 'down' : ''}">${esc(label)}</span>`);
  }
  // What the stock belongs to (not why it moved): KRX theme indices, then KRX 업종.
  const groups = [...new Set([...(i.themes ?? []), ...(i.industry ? [i.industry] : [])])].slice(0, 3);
  for (const g of groups) {
    const isTheme = (i.themes ?? []).includes(g);
    tags.push(`<span class="tag group" title="${isTheme ? 'KRX 테마·섹터 지수 구성종목' : 'KRX 업종 분류'}">${esc(g)}</span>`);
  }
  // Only meaningful when disclosures were actually collected that day.
  if (src.disclosures && !(i.disclosures?.length)) tags.push('<span class="tag warn">재료 미확인</span>');

  const links = (i.disclosures ?? []).map(
    (d) => `<a href="${safeUrl(d.url)}" target="_blank" rel="noopener"><span class="src">공시</span>${esc(d.title)}</a>`,
  );
  const fact = factLine(i);
  const sub = i.categories.includes('상한가') ? '상한가' : i.categories.includes('하한가') ? '하한가' : '';

  return `<tr>
    <th scope="row"><div class="stock-name">${esc(i.name)}</div><div class="stock-meta">${esc(i.market)} · ${esc(i.code)}</div></th>
    <td class="c-num c-rate"><div class="rate ${dirClass(i.changeRate)}">${signed(i.changeRate)}%</div><div class="sub">${nf.format(i.close ?? 0)}원${sub ? ` · ${sub}` : ''}</div></td>
    <td class="c-num c-metric" data-label="거래대금">${won(i.tradingValue)}</td>
    <td class="c-num c-metric" data-label="거래량">${i.volumeRatio != null ? `${i.volumeRatio}배` : '–'}</td>
    <td class="c-num c-metric ${dirClass(i.return5d)}" data-label="5일">${i.return5d != null ? `${signed(i.return5d, 1)}%` : '–'}</td>
    <td class="c-info">${[
      fact ? `<div class="why">${esc(fact)}</div>` : '',
      tags.length ? `<div class="tags">${tags.join('')}</div>` : '',
      links.length ? `<div class="links">${links.join('')}</div>` : '',
    ].join('')}</td>
  </tr>`;
}

function renderRows() {
  const list = filteredIssues();
  $('rows').innerHTML = list.slice(0, state.shown).map(rowHtml).join('');
  $('empty').hidden = list.length > 0;
  const rest = list.length - state.shown;
  $('more').hidden = rest <= 0;
  $('more').textContent = `이슈 종목 ${Math.min(rest, PAGE_SIZE)}개 더 보기 (남은 ${rest}개)`;
}

function renderDisclosures() {
  const r = state.report;
  const el = $('disclosures');
  if (!r.sources?.disclosures) {
    el.innerHTML = '<p class="note">공시 수집이 꺼져 있습니다. 배치에 DART API 키를 설정하면 여기에 중요 공시가 표시됩니다.</p>';
    return;
  }
  const list = (r.topDisclosures ?? []).slice(0, 10);
  el.innerHTML = list.length
    ? `<ul class="dlist">${list
        .map(
          (d) => `<li><div class="corp">${esc(d.corp)} <span class="sub">${esc(d.market)}</span></div>
          <a href="${safeUrl(d.url)}" target="_blank" rel="noopener">${esc(d.title)}</a></li>`,
        )
        .join('')}</ul>`
    : '<p class="note">오늘은 눈에 띄는 공시가 없습니다.</p>';
}

function renderFlows() {
  const f = state.report.flowTops?.[state.flowMarket];
  for (const b of document.querySelectorAll('#flow-market button')) {
    b.setAttribute('aria-pressed', String(b.dataset.flow === state.flowMarket));
  }
  if (!f) {
    $('flows').innerHTML = '<p class="note">수급 데이터가 없습니다.</p>';
    return;
  }
  const list = (title, items) => `<h3>${title}</h3><ol class="rank">${(items ?? [])
    .slice(0, 5)
    .map((x, n) => `<li><span><span class="i">${n + 1}</span>${esc(x.name)}</span><b class="num ${dirClass(x.net)}">${won(x.net, true)}</b></li>`)
    .join('')}</ol>`;
  $('flows').innerHTML = list('외국인', f.foreign?.buy) + list('기관', f.institution?.buy);
}

// ---------- events ----------
document.addEventListener('DOMContentLoaded', () => {
  $('market-filter').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || !state.report) return;
    state.market = b.dataset.market;
    state.shown = PAGE_SIZE;
    renderFilters();
    renderRows();
  });
  $('category-filter').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    state.category = b.dataset.cat;
    state.shown = PAGE_SIZE;
    renderFilters();
    renderRows();
  });
  $('flow-market').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || !state.report) return;
    state.flowMarket = b.dataset.flow;
    renderFlows();
  });
  $('more').addEventListener('click', () => {
    state.shown += PAGE_SIZE;
    renderRows();
  });
  $('search').addEventListener('input', (e) => {
    state.query = e.target.value;
    state.shown = PAGE_SIZE;
    if (state.report) renderRows();
  });
  load();
});
