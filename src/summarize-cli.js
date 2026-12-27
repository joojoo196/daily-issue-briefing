// Re-run only the AI step on a day that was already collected.
//   node src/summarize-cli.js                    → newest day in data/index.json
//   node src/summarize-cli.js --date 2026-12-24
//   node src/summarize-cli.js --dry-run          → print what would be sent, call nothing
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { summarize, buildInput } from './summarize.js';
import { readJson, writeJson, log } from './util.js';

const DATA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');

const argv = process.argv.slice(2);
const dryRun = argv.includes('--dry-run');
const dateArg = argv[argv.indexOf('--date') + 1];
const idx = (await readJson(path.join(DATA, 'index.json'))) ?? { dates: [] };
const date = argv.includes('--date') ? dateArg.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3') : idx.dates[0];
const file = path.join(DATA, 'daily', `${date}.json`);
const report = await readJson(file);
if (!report) {
  console.error(`No data for ${date}. Run the batch first.`);
  process.exit(1);
}

if (dryRun) {
  const input = JSON.stringify(buildInput(report));
  const withMaterial = report.issues.filter((i) => i.disclosures.length).length;
  log(`${date}: ${report.issues.length} issues, ${withMaterial} with disclosures, input ${input.length} chars`);
  console.log(JSON.stringify(buildInput(report).issues.slice(0, 2), null, 2));
  process.exit(0);
}

log(`AI summary for ${date}`);
if (await summarize(report)) {
  await writeJson(file, report, true);
  if (idx.dates[0] === date) await writeJson(path.join(DATA, 'latest.json'), report, true);
  log(`Saved → data/daily/${date}.json`);
} else {
  process.exit(1);
}
