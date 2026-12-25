/* Makes a list of VINs to check ourselves on: the real ones in test/vins.txt, plus made-up ones that cover
   every kind of vehicle in the published files. node src/sample.mjs <folder> <how many> <seed> */
import { readdirSync, readFileSync } from 'node:fs';
import { charactersIn, checkDigit, wmiOf } from './decode.mjs';

const [, , OUT, COUNT, SEED = '1'] = process.argv;
let state = [...SEED].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);
const random = (n) => {
  state = (state + 0x6d2b79f5) >>> 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) % n;
};
const pick = (list) => list[random(list.length)];
const LETTERS = 'ABCDEFGHJKLMNPRSTVWXY123456789';
const CHARS = 'ABCDEFGHJKLMNPRSTUVWXYZ0123456789';

const vins = new Set(readFileSync(new URL('../test/vins.txt', import.meta.url), 'utf8').split('\n').map((line) => line.split('#')[0].trim()).filter(Boolean));
const names = readdirSync(`${OUT}/v1`).filter((name) => !['about.json', 'makers.json'].includes(name)).map((name) => name.slice(0, -5));
for (const vin of vins) if (!names.includes(wmiOf(vin))) vins.delete(vin);
const cache = new Map();
// Trucks, trailers, cars and vans get most of the checks; motorcycles are a large share of the files
while (vins.size < Number(COUNT)) {
  const wmi = pick(names);
  if (!cache.has(wmi)) cache.set(wmi, JSON.parse(readFileSync(`${OUT}/v1/${wmi}.json`, 'utf8')));
  const file = cache.get(wmi);
  if (file.s.length === 0 || (file.t === 'MOTORCYCLE' && random(4) > 0)) continue;
  const tries = Math.min(4, file.s.length);
  for (let n = 0; n < tries; n += 1) {
    const schema = pick(file.s);
    const [from, to] = pick(schema.y);
    const year = Math.max(1980, from) + random(Math.max(1, Math.min(to, 2028) - Math.max(1980, from) + 1));
    const vin = Array(17).fill('');
    [...wmi.slice(0, 3)].forEach((c, i) => (vin[i] = c));
    if (wmi.length === 6) [...wmi.slice(3)].forEach((c, i) => (vin[11 + i] = c));
    vin[9] = LETTERS[(((year - 2010) % 30) + 30) % 30];
    for (let k = 0; k < 40 && schema.p.length > 0; k += 1) {
      const places = charactersIn(file.k[pick(schema.p)[0]]);
      const fits = places.every((set, i) => i === 5 || !set || !vin[i + 3] || set.includes(vin[i + 3]));
      if (fits) places.forEach((set, i) => {
        if (i !== 5 && i < 14 && set && !vin[i + 3]) vin[i + 3] = pick([...set]);
      });
    }
    for (let i = 3; i < 17; i += 1) if (!vin[i]) vin[i] = i > 12 ? String(random(10)) : pick([...CHARS]);
    vin[8] = '0';
    vin[8] = checkDigit(vin.join(''));
    if (random(25) === 0) vin[3 + random(5)] = pick([...CHARS]); // some with a mistake
    if (/^[A-HJ-NPR-Z0-9]{17}$/.test(vin.join(''))) vins.add(vin.join(''));
  }
}
console.log([...vins].join('\n'));
