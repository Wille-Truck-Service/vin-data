/* Checks our answers against NHTSA's own procedure. node src/compare.mjs <folder> <answers.jsonl> <most misses allowed, %> */
import { existsSync, readFileSync } from 'node:fs';
import { decode, wmiOf } from './decode.mjs';

const [, , OUT, KEY, ALLOWED = '100'] = process.argv;
const NAMES = { 4: 'cab', 5: 'body', 9: 'cylinders', 11: 'cc', 13: 'litres', 15: 'drive', 18: 'engine', 24: 'fuel', 25: 'weight', 190: 'weight to', 26: 'make', 27: 'maker', 28: 'model', 29: 'year', 31: 'city', 34: 'series', 37: 'transmission', 38: 'trim', 39: 'type', 41: 'axles', 42: 'brakes', 64: 'layout', 75: 'country', 77: 'state', 114: 'note', 116: 'trailer type', 117: 'trailer body', 118: 'trailer length', 129: 'engine info', 146: 'engine maker', 155: 'trailer info' };
const norm = (text) => (text === undefined || text === null || text === '' || text === 'Not Applicable' ? '' : /^-?[\d.]+$/.test(text) && !Number.isNaN(Number(text)) ? String(Math.round(Number(text) * 1000) / 1000) : String(text).trim().replace(/\s+/g, ' ').replace(/ ;/g, ';'));

let total = 0;
let clean = 0;
let years = 0;
let both = 0;
let secondHelps = 0;
const misses = {};
const examples = {};
for (const line of readFileSync(KEY, 'utf8').split('\n')) {
  if (!line.startsWith('[')) continue;
  const [vin, rows] = JSON.parse(line);
  const theirs = {};
  (rows || []).forEach(([element, value]) => {
    if (norm(value)) (theirs[element] = theirs[element] || []).push(norm(value));
  });
  const name = `${OUT}/v1/${wmiOf(vin)}.json`;
  const file = existsSync(name) ? JSON.parse(readFileSync(name, 'utf8')) : null;
  const result = decode(vin, file);
  total += 1;
  if (!result.found || !result.best) {
    if (result.found ? theirs[28] : theirs[28] || theirs[39]) (misses['not found'] = (misses['not found'] || 0) + 1), (examples['not found'] = [vin]);
    else clean += 1;
    continue;
  }
  if (!result.sure) both += 1;
  const compare = (read) =>
    Object.keys(NAMES).filter((element) => {
      const ours = norm(read.answer[element]);
      const them = (theirs[element] || []);
      if ([114, 129, 155].includes(Number(element))) return [...new Set(them)].sort().join('; ') !== (ours ? [...new Set(ours.split('; '))].sort().join('; ') : '') && [...new Set(them.join('; ').split('; '))].sort().join('; ') !== [...new Set(ours.split('; '))].sort().join('; ');
      return ours !== (them[0] || '');
    });
  const wrong = compare(result.best);
  if (wrong.length === 0) clean += 1;
  else {
    if (wrong.includes('29')) years += 1;
    if (!result.sure && result.years.some((read) => compare(read).length === 0)) secondHelps += 1;
    wrong.forEach((element) => {
      const label = wrong.includes('29') ? 'year choice' : NAMES[element];
      misses[label] = (misses[label] || 0) + (label === 'year choice' ? 1 / wrong.length : 1);
      examples[label] = examples[label] || [];
      if (examples[label].length < 12) examples[label].push(`${vin} ours "${result.best.answer[element] ?? ''}" theirs "${(theirs[element] || []).join(' | ')}"`);
    });
  }
}
const percent = ((total - clean) / total) * 100;
console.log(`${total} VINs checked, ${clean} the same as NHTSA (${(100 - percent).toFixed(2)}%)`);
console.log(`${both} could be two years; ${years} where we rank the years differently, ${secondHelps} of the misses match on the other year we show`);
Object.entries(misses).sort((a, b) => b[1] - a[1]).forEach(([label, n]) => console.log(`${String(Math.round(n)).padStart(6)}  ${label}\n        ${(examples[label] || []).slice(0, 12).join('\n        ')}`));
if (percent > Number(ALLOWED)) {
  console.error(`Too many differences (${percent.toFixed(2)}%, allowed ${ALLOWED}%). Nothing gets published.`);
  process.exit(1);
}
