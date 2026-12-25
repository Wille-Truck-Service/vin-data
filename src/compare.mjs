/* Stops a rebuild whose answers differ from NHTSA's. node src/compare.mjs <folder> <answers.jsonl> <most misses allowed, %> */
import { readFileSync } from 'node:fs';
import { check, percent } from './check.mjs';

const [, , OUT, KEY, ALLOWED = '100'] = process.argv;
const answers = readFileSync(KEY, 'utf8').split('\n').filter((line) => line.startsWith('[')).map((line) => JSON.parse(line));
const { total, same, shown, twoYears, misses, shownMisses } = check(OUT, answers);

console.log(`${total} VINs checked, ${same} the same as NHTSA (${percent(same, total)}%)`);
console.log(`On what customers see: ${shown} the same (${percent(shown, total)}%). ${twoYears} could be two years.`);
shownMisses.slice(0, 20).forEach((line) => console.log(`  seen by customers: ${line}`));
Object.entries(misses).sort((a, b) => b[1].length - a[1].length).forEach(([label, list]) => {
  console.log(`${String(list.length).padStart(6)}  ${label}`);
  list.slice(0, 6).forEach((line) => console.log(`        ${line}`));
});
const off = ((total - same) / total) * 100;
if (total === 0 || off > Number(ALLOWED)) {
  console.error(`Too many differences (${off.toFixed(2)}%, allowed ${ALLOWED}%). Nothing gets published.`);
  process.exit(1);
}
