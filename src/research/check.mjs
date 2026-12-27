/* Stops a bad day at NHTSA from reaching the website: compares a new build with the one that's live.
   node src/research/check.mjs <folder with the build> <the live about.json>   exits 1 if something went missing */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const [, , SITE, BEFORE] = process.argv;
const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
const root = join(SITE, 'research/v1');
const now = read(join(root, 'about.json'));
const before = read(BEFORE);
// About nine tenths of what NHTSA had in December 2026; these only ever grow
const LEAST = { recalls: 24000, bulletins: 235000, complaints: 1450000, investigations: 3600, vehicles: 19000 };
const wrong = [];

for (const [name, least] of Object.entries(LEAST)) {
  const count = now.counts[name] ?? now[name];
  const had = before.counts?.[name] ?? before[name] ?? 0;
  console.log(`- ${name}: ${count.toLocaleString('en-US')}${had ? ` (was ${had.toLocaleString('en-US')})` : ''}`);
  if (!(count >= least && count >= had * 0.98)) wrong.push(`too few ${name}`);
}
// NHTSA sometimes takes one back, so the newest may move back a little
const days = (date) => Date.parse(`${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6)}`) / 864e5;
for (const [name, date] of Object.entries(now.newest)) if (!(days(date) >= days(before.newest?.[name] || '20261215') - 14)) wrong.push(`the newest of the ${name} is older than before`);

// Trucks that will always have records
for (const [path, year] of [['FORD/F-250', 2017], ['RAM/2500', 2014], ['CHEVROLET/SILVERADO-2500', 2011], ['ISUZU/NPR', 2008]]) {
  const file = join(root, `${path}.json`);
  if (!existsSync(file)) wrong.push(`${path} is missing`);
  else {
    const truck = read(file);
    if (!truck.recalls.length || !truck.complaints[year]?.n) wrong.push(`${path} has no recalls or complaints for ${year}`);
    if (!existsSync(join(root, path, `c${year}.json.gz`)) || !existsSync(join(root, path, 'b.json.gz'))) wrong.push(`${path} is missing a file`);
  }
}

if (wrong.length) {
  console.log(`\n**Not published:** ${wrong.join(', ')}`);
  process.exit(1);
}
console.log('\nNothing went missing.');
