// 금융감독원 DART OpenAPI — 공시검색 (https://opendart.fss.or.kr/guide/detail.do?apiGrpCd=DS001&apiId=2019001)
import { sleep, log } from './util.js';

// Report-name keywords → importance. Anything not listed is ignored.
// 0 means "routine, skip" and is checked first.
const RULES = [
  { w: 0, k: ['임원ㆍ주요주주특정증권등소유상황보고서', '주식등의대량보유상황보고서', '기업설명회', '증권발행실적보고서', '투자설명서', '일괄신고'] },
  {
    w: 15,
    k: [
      '단일판매ㆍ공급계약', '공급계약', '유상증자', '무상증자', '감자', '최대주주변경', '최대주주 변경',
      '합병', '분할', '영업양수', '영업양도', '매매거래정지', '거래정지', '상장폐지', '관리종목',
      '임상', '품목허가', '횡령', '배임', '회생', '부도', '불성실공시',
    ],
  },
  {
    w: 8,
    k: [
      '영업(잠정)실적', '매출액또는손익구조', '자기주식취득', '자기주식처분', '자기주식소각', '전환사채',
      '신주인수권부사채', '교환사채', '타법인주식및출자증권취득', '신규시설투자', '소송', '현금ㆍ현물배당',
      '특허', '기술이전',
    ],
  },
];

export function disclosureWeight(title) {
  const t = title.replace(/\s/g, '');
  for (const rule of RULES) {
    if (rule.k.some((k) => t.includes(k.replace(/\s/g, '')))) return rule.w;
  }
  return 0;
}

/**
 * All disclosures filed on `date` by KOSPI/KOSDAQ companies that matter (weight > 0).
 * Returns [] (with a warning) when no API key is set.
 */
export async function fetchDisclosures(date, apiKey) {
  if (!apiKey) {
    log('  DART_API_KEY not set — skipping disclosures');
    return [];
  }
  const out = [];
  let page = 1;
  let totalPage = 1;
  do {
    const params = new URLSearchParams({
      crtfc_key: apiKey,
      bgn_de: date,
      end_de: date,
      page_no: String(page),
      page_count: '100',
    });
    const res = await fetch(`https://opendart.fss.or.kr/api/list.json?${params}`);
    const json = await res.json();
    if (json.status === '013') break; // 조회된 데이터 없음
    if (json.status !== '000') throw new Error(`DART ${json.status}: ${json.message}`);
    totalPage = json.total_page;
    for (const r of json.list) {
      if (!r.stock_code || !['Y', 'K'].includes(r.corp_cls)) continue;
      const weight = disclosureWeight(r.report_nm);
      if (weight === 0) continue;
      out.push({
        code: r.stock_code,
        corp: r.corp_name,
        market: r.corp_cls === 'Y' ? '코스피' : '코스닥',
        title: r.report_nm.trim(),
        weight,
        receiptNo: r.rcept_no,
        url: `https://dart.fss.or.kr/dsaf001/main.do?rcpNo=${r.rcept_no}`,
      });
    }
    page++;
    await sleep(200);
  } while (page <= totalPage);
  return out;
}
