/* Compares our answers with NHTSA's, for a list of [vin, [[fact number, value], ...]] */
import { existsSync, readFileSync } from 'node:fs';
import { decode, wmiOf } from './decode.mjs';

const NAMES = { 4: 'cab', 5: 'body', 9: 'cylinders', 11: 'cc', 13: 'litres', 15: 'drive', 18: 'engine', 24: 'fuel', 25: 'weight', 190: 'weight to', 26: 'make', 27: 'maker', 28: 'model', 29: 'year', 31: 'city', 34: 'series', 37: 'transmission', 38: 'trim', 39: 'type', 41: 'axles', 42: 'brakes', 64: 'layout', 75: 'country', 77: 'state', 114: 'note', 116: 'trailer type', 117: 'trailer body', 118: 'trailer length', 129: 'engine info', 146: 'engine maker', 155: 'trailer info' };
export const FACTS = Object.keys(NAMES);
// What the website puts in front of customers
const SHOWN = new Set(['9', '13', '15', '18', '24', '25', '26', '28', '29', '31', '39', '41', '42', '64', '75', '77', '116', '117', '118', '146']);
const NOTES = new Set(['114', '129', '155']);

const norm = (text) => {
  if (text === undefined || text === null || text === '' || text === 'Not Applicable') return '';
  if (/^-?[\d.]+$/.test(text) && !Number.isNaN(Number(text))) return String(Math.round(Number(text) * 1000) / 1000);
  return String(text).trim().replace(/\s+/g, ' ').replace(/ ;/g, ';');
};
// NHTSA joins several notes with commas in one place and semicolons in another
const parts = (text) => [...new Set(text.split(/[;,]\s+/).filter((part) => part && part !== 'Not Applicable'))].sort().join('; ');

/* anyCase: NHTSA's live lookup sometimes has names in tidier capitals than the database it posts */
export function check(folder, answers, { anyCase = false } = {}) {
  const same = (a, b) => (anyCase ? a.toLowerCase() === b.toLowerCase() : a === b);
  const files = new Map();
  const result = { total: 0, same: 0, shown: 0, twoYears: 0, misses: {}, shownMisses: [] };
  const note = (label, example) => {
    result.misses[label] = result.misses[label] || [];
    result.misses[label].push(example);
  };
  for (const [vin, rows] of answers) {
    const theirs = {};
    (rows || []).forEach(([fact, value]) => {
      if (norm(value)) (theirs[fact] = theirs[fact] || []).push(norm(value));
    });
    const wmi = wmiOf(vin);
    if (!files.has(wmi)) {
      const name = `${folder}/v1/${wmi}.json`;
      files.set(wmi, existsSync(name) ? JSON.parse(readFileSync(name, 'utf8')) : null);
    }
    const read = decode(vin, files.get(wmi));
    result.total += 1;
    if (!read.found) {
      if (theirs[28] || theirs[39]) {
        note('maker missing', vin);
        result.shownMisses.push(`${vin}: maker missing`);
      } else {
        result.same += 1;
        result.shown += 1;
      }
      continue;
    }
    if (!read.sure) result.twoYears += 1;
    const differs = (one) =>
      FACTS.filter((fact) => {
        const ours = norm(one.answer[fact]);
        const them = theirs[fact] || [];
        return NOTES.has(fact) ? !same(parts(ours), parts(them.join('; '))) : !same(ours, them[0] || '');
      });
    const wrong = differs(read.best);
    if (wrong.length === 0) result.same += 1;
    else if (wrong.includes('29')) note('picked the other year', `${vin}: we rank ${read.best.year} first, NHTSA ${(theirs[29] || ['none'])[0]}`);
    else wrong.forEach((fact) => note(NAMES[fact], `${vin}: ours "${read.best.answer[fact] ?? ''}", NHTSA "${(theirs[fact] || []).join('; ')}"`));

    // The page shows both years when there are two, so either one may match
    const choices = read.sure ? [read.best] : read.years;
    const visible = choices.map((one) => differs(one).filter((fact) => SHOWN.has(fact)));
    if (visible.some((list) => list.length === 0)) result.shown += 1;
    else {
      const [closest] = [...visible].sort((x, y) => x.length - y.length);
      result.shownMisses.push(`${vin}: ${closest.map((fact) => `${NAMES[fact]} ours "${read.best.answer[fact] ?? ''}", NHTSA "${(theirs[fact] || []).join('; ')}"`).join(', ')}`);
    }
  }
  return result;
}

export const percent = (part, total) => (total ? Math.floor((part / total) * 10000) / 100 : 0);
