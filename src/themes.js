// 주요 상승·하락 테마 — from official KRX sector/theme indices (see THEME_INDICES).
import { THEME_INDICES, THEME_TOP, THEME_LEADERS } from './config.js';
import { fetchIndexGroup, fetchIndexConstituents } from './krx.js';
import { log } from './util.js';

/**
 * Returns { report: { up, down, all }, membership: Map(code → [{name, kind, rate}]) },
 * or null when no index data.
 * `all` is every configured index sorted by change; `up`/`down` are the top
 * movers in each direction with constituent breadth and leading stocks.
 */
export async function collectThemes(date) {
  const groups = [...new Set(THEME_INDICES.map((t) => t.group))];
  const byName = new Map();
  for (const g of groups) {
    for (const row of await fetchIndexGroup(g, date)) byName.set(row.name, row);
  }

  const all = [];
  for (const t of THEME_INDICES) {
    const row = byName.get(t.index);
    if (!row || row.rate === null) {
      log(`  theme index not found: ${t.index}`);
      continue;
    }
    all.push({ name: t.name, index: t.index, kind: t.kind, id: t.id, close: row.close, rate: row.rate });
  }
  if (!all.length) return null;
  all.sort((a, b) => b.rate - a.rate);

  const up = all.filter((t) => t.rate > 0).slice(0, THEME_TOP);
  const down = all.filter((t) => t.rate < 0).reverse().slice(0, THEME_TOP);

  // Constituents of every index (≈27 requests): breadth/leaders for the featured
  // ones, and a code → [theme] map so each issue stock can show what it belongs to.
  const membership = new Map();
  for (const t of all) {
    try {
      t.members = (await fetchIndexConstituents(t.id, date)).filter((m) => m.rate !== null);
    } catch (e) {
      log(`  constituents failed for ${t.index}: ${e.message}`);
      t.members = null;
    }
    for (const m of t.members ?? []) {
      if (!membership.has(m.code)) membership.set(m.code, []);
      membership.get(m.code).push({ name: t.name, kind: t.kind, rate: t.rate });
    }
  }
  for (const [list, dir] of [[up, 1], [down, -1]]) {
    for (const t of list) {
      const members = t.members;
      t.breadth = members && {
        total: members.length,
        up: members.filter((m) => m.rate > 0).length,
        down: members.filter((m) => m.rate < 0).length,
      };
      t.leaders = (members ?? [])
        .filter((m) => m.rate * dir > 0)
        .sort((a, b) => (b.rate - a.rate) * dir)
        .slice(0, THEME_LEADERS);
    }
  }

  const strip = ({ id, members, ...rest }) => rest;
  return {
    report: { up: up.map(strip), down: down.map(strip), all: all.map(({ name, kind, rate }) => ({ name, kind, rate })) },
    membership,
  };
}
