// AI step: market one-liner, themes, and a per-stock reason — written only from
// the numbers and DART disclosures the batch collected. Fills report.summary,
// report.themes and issues[].reason in place.
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import { log } from './util.js';

const MODEL = 'claude-opus-5-5';

const OutputSchema = z.object({
  summary: z.string().describe('오늘의 한 줄: 시장 전체 흐름 2~3문장'),
  themes: z
    .array(
      z.object({
        name: z.string().describe('테마 이름, 15자 이내'),
        reason: z.string().describe('함께 움직인 이유 한 문장, 자료에 근거'),
        codes: z.array(z.string()).describe('이 테마에 속한 종목 코드'),
      }),
    )
    .describe('자료로 공통 원인이 확인되는 묶음만, 없으면 빈 배열'),
  stocks: z.array(
    z.object({
      code: z.string(),
      reason: z.string().nullable().describe('등락 원인 1~2문장, 근거 자료가 없으면 null'),
    }),
  ),
});

const SYSTEM = `당신은 한국 주식시장 일일 브리핑의 편집자입니다. 장 마감 뒤 이슈 종목 데이터를 받아 세 가지를 씁니다.

1. summary: 오늘 코스피·코스닥 흐름을 2~3문장으로. 지수 등락, 투자자별 순매수, krxThemeIndices(KRX 섹터·테마 지수 등락률), 눈에 띄는 공시를 엮습니다. 테마 지수는 등락률 숫자만 쓰고 원인은 덧붙이지 않습니다.
2. themes: 공시로 같은 원인이 확인되는 종목 2개 이상의 묶음. 최대 5개. 회사 이름이나 업종에 대한 추측만으로 묶지 마세요. 확인되는 묶음이 없으면 빈 배열.
3. stocks: 입력된 모든 종목에 대해 code와 reason. reason은 왜 움직였는지 1~2문장.

근거 규칙 (가장 중요):
- 원인은 입력의 disclosures(공시 제목)에 있는 내용만 씁니다. 입력에 없는 사실, 수치, 사건을 더하지 마세요. 당신이 알고 있는 회사 정보도 원인으로 쓰지 마세요.
- 해당 종목에 disclosures가 없으면 reason은 null입니다. 거래량이나 수급 숫자만으로 원인을 지어내지 마세요.
- 자료가 있어도 등락과의 관계가 불분명하면 "~로 보입니다"처럼 단정하지 않습니다.
- 매수·매도 권유, 목표가, 전망, "주목할 만하다" 같은 평가는 쓰지 않습니다.

문체: 한국어, 존댓말 평서문("~했습니다"), 기사체로 짧게. 숫자는 입력 그대로 씁니다. 금액 단위는 억 원입니다.`;

const eok = (v) => (v === null || v === undefined ? null : Math.round(v / 1e8));

/** Compact, numbers-in-억 view of the report for the prompt. */
export function buildInput(report) {
  const m = report.market ?? {};
  const mk = (x) =>
    x && {
      index: x.index,
      breadth: x.breadth,
      netBuy억: x.investors && {
        foreign: eok(x.investors.foreign),
        institution: eok(x.investors.institution),
        individual: eok(x.investors.individual),
      },
    };
  return {
    date: report.date,
    sources: report.sources,
    market: { kospi: mk(m.kospi), kosdaq: mk(m.kosdaq) },
    krxThemeIndices: report.sectorThemes && {
      up: report.sectorThemes.up.map((t) => ({ name: t.name, rate: t.rate })),
      down: report.sectorThemes.down.map((t) => ({ name: t.name, rate: t.rate })),
    },
    issues: report.issues.map((i) => ({
      code: i.code,
      name: i.name,
      market: i.market,
      changeRate: i.changeRate,
      tradingValue억: eok(i.tradingValue),
      volumeVs20dAvg: i.volumeRatio,
      return5d: i.return5d,
      tags: [...new Set([...i.categories, ...i.labels])],
      netBuy억: Object.keys(i.flows ?? {}).length
        ? Object.fromEntries(Object.entries(i.flows).map(([k, v]) => [k, eok(v)]))
        : undefined,
      disclosures: i.disclosures.map((d) => d.title),
    })),
  };
}

/**
 * Calls Claude and writes the results into `report`.
 * Returns true on success; on any failure logs and leaves the report unchanged,
 * so the price data is still published.
 */
export async function summarize(report) {
  const input = buildInput(report);
  let response;
  try {
    // Credentials: ANTHROPIC_API_KEY, or an `ant auth login` profile on a dev machine.
    const client = new Anthropic();
    response = await client.beta.messages.parse({
      model: MODEL,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium', format: betaZodOutputFormat(OutputSchema) },
      system: SYSTEM,
      messages: [
        {
          role: 'user',
          content: `다음은 ${report.date} 장 마감 데이터입니다.\n\n<data>\n${JSON.stringify(input)}\n</data>`,
        },
      ],
    });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError || /authentication method/i.test(e.message)) {
      log('  AI summary skipped: no valid Claude API credentials (ANTHROPIC_API_KEY)');
    } else if (e instanceof Anthropic.RateLimitError) {
      log('  AI summary skipped: rate limited');
    } else if (e instanceof Anthropic.APIError) {
      log(`  AI summary failed: API ${e.status} ${e.message}`);
    } else {
      log(`  AI summary failed: ${e.message}`);
    }
    return false;
  }

  if (response.stop_reason === 'refusal') {
    log(`  AI summary declined (${response.stop_details?.category ?? 'unknown'})`);
    return false;
  }
  const out = response.parsed_output;
  if (!out) {
    log(`  AI summary: no parsable output (stop_reason ${response.stop_reason})`);
    return false;
  }

  applyOutput(report, out);
  report.ai = {
    model: response.model,
    generatedAt: new Date().toISOString(),
    inputTokens: response.usage.input_tokens,
    outputTokens: response.usage.output_tokens,
  };
  log(
    `  AI summary: ${report.issues.filter((i) => i.reason).length}/${report.issues.length} reasons, ` +
      `${report.themes.length} themes (${response.usage.input_tokens} in / ${response.usage.output_tokens} out tokens)`,
  );
  return true;
}

/** Merge model output into the report, trusting only codes we sent. */
export function applyOutput(report, out) {
  const byCode = new Map(report.issues.map((i) => [i.code, i]));

  for (const s of out.stocks) {
    const it = byCode.get(s.code);
    if (!it) continue;
    // Enforce the evidence rule in code too: no material → no reason.
    const hasMaterial = it.disclosures.length > 0;
    it.reason = hasMaterial && s.reason?.trim() ? s.reason.trim() : null;
  }

  report.summary = out.summary?.trim() || null;
  report.themes = out.themes
    .map((t) => {
      const stocks = [...new Set(t.codes)]
        .map((c) => byCode.get(c))
        .filter(Boolean)
        .map((i) => ({ code: i.code, name: i.name, changeRate: i.changeRate }));
      const avg = stocks.reduce((a, s) => a + (s.changeRate ?? 0), 0) / (stocks.length || 1);
      return { name: t.name, reason: t.reason, avgRate: +avg.toFixed(1), stocks };
    })
    .filter((t) => t.stocks.length >= 2);
}
