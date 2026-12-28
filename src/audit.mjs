/* The monthly audit. Checks the files the website is really using, from the outside:
   against NHTSA's live lookup, against vehicles whose year is known, and against the website's own copies of the decoder
   and of the vehicle names.
   node src/audit.mjs <report.md>   exits 1 if anything needs a look */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { decode, wmiOf } from './decode.mjs';
import { check, percent } from './check.mjs';

const REPORT = process.argv[2] || 'report.md';
const SITE = 'https://wille-truck-service.github.io/vin-data/v1/';
const LIVE = 'https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVINValuesBatch/';
const PAGES = ['https://willetruck.com/pages/isuzu', 'https://willetruck.com/pages/fleet-commercial'];
const RESEARCH = 'https://willetruck.com/pages/research';
const LEAST = 98; // % of VINs that must match on what customers see
// Makers a truck shop sees most: pickups, medium and heavy trucks, trailers
const SHOP = '1FT 1FD 1FC 1FV 3AK 3AL 1XK 1NK 2NK 3BK 1XP 1NP 2NP 3BP 3HS 3HA 1HT 1HS 4V4 4VZ 1M1 1M2 JAL 54D 4KL J8D 5PV JHB JLS 3C6 3C7 3D7 3D6 1D7 1D3 1GB 1GC 1GD 1GT 2GC 3GC 5SX 4UZ 1BA 4DR 1GR 1JJ 1UY 16V 4P5 1DW 13N 1TT 5HA 53N 7M5 4YM'.split(' ');
// NHTSA's live lookup names its facts; these are their numbers
const FIELDS = { BodyCabType: 4, BodyClass: 5, EngineCylinders: 9, DisplacementCC: 11, DisplacementL: 13, DriveType: 15, EngineModel: 18, FuelTypePrimary: 24, GVWR: 25, GVWR_to: 190, Make: 26, Manufacturer: 27, Model: 28, ModelYear: 29, PlantCity: 31, Series: 34, TransmissionStyle: 37, Trim: 38, VehicleType: 39, Axles: 41, BrakeSystemType: 42, EngineConfiguration: 64, PlantCountry: 75, PlantState: 77, Note: 114, TrailerType: 116, TrailerBodyType: 117, TrailerLength: 118, OtherEngineInfo: 129, EngineManufacturer: 146, OtherTrailerInfo: 155 };

const results = []; // [good, needs a look or just a note, what was checked, what was found]
const good = (what, found) => results.push(['good', what, found]);
const look = (what, found) => results.push(['look', what, found]);
const aside = (what, found) => results.push(['aside', what, found]);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function get(url, options = {}) {
  let last;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    if (attempt > 0) await wait(5000 * attempt);
    try {
      const response = await fetch(url, { ...options, signal: AbortSignal.timeout(90000) });
      if (response.ok) return response;
      last = new Error(`${new URL(url).host} answered ${response.status}`);
      if (response.status === 404) break;
    } catch (error) {
      last = new Error(`${new URL(url).host} didn't answer (${error.message})`);
    }
  }
  throw last;
}
const run = (command, ...args) => execFileSync(command, args, { encoding: 'utf8' }).trim();
/* One check failing to run mustn't hide the others */
async function step(what, work) {
  try {
    await work();
  } catch (error) {
    look(what, `Couldn't check: ${error.message.split('\n')[0]}`);
  }
}

let about = {};
await step('Data is current', async () => {
  about = await (await get(`${SITE}about.json`)).json();
  const month = run('bash', 'scripts/nhtsa.sh', 'month');
  const stamp = run('bash', 'scripts/nhtsa.sh', 'stamp', month);
  if (about.month === month && about.stamp === stamp) good('Data is current', `We have NHTSA's newest database, ${month.replace('_', '-')}`);
  else look('Data is current', `NHTSA has ${month.replace('_', '-')}, but the site is still on ${about.month.replace('_', '-')}`);
  const age = (Date.now() - new Date(`${month.replace('_', '-')}-15`)) / 86400000;
  if (age > 75) look('NHTSA still posts', `Nothing new since ${month.replace('_', '-')}. They may have moved the download.`);
});

await step('Daily check is running', async () => {
  const [last, state] = run('gh', 'api', `repos/${process.env.GITHUB_REPOSITORY}/actions/workflows/update.yml/runs?event=schedule&per_page=1`, '--jq', '(.workflow_runs[0].created_at // "") + " " + (.workflow_runs[0].conclusion // "")').split(' ');
  if (!last) aside('Daily check is running', "It hasn't had its first scheduled run yet");
  else if (Date.now() - new Date(last) > 3 * 86400000) look('Daily check is running', `It last ran ${last.slice(0, 10)}`);
  else if (state === 'failure') look('Daily check is running', `The last run (${last.slice(0, 10)}) failed`);
  else good('Daily check is running', `Last ran ${last.slice(0, 10)}`);
});

await step('Research files are fresh', async () => {
  const answer = await fetch(new URL('../research/v1/about.json', SITE), { signal: AbortSignal.timeout(90000) });
  if (answer.status === 404) return aside('Research files are fresh', 'Not published yet');
  const { built, counts } = await answer.json();
  if (Date.now() - new Date(built) > 3 * 86400000) return look('Research files are fresh', `Last made ${built.slice(0, 10)}`);
  return good('Research files are fresh', `Made ${built.slice(0, 10)}, with ${counts.recalls.toLocaleString('en-US')} recalls and ${counts.complaints.toLocaleString('en-US')} complaints`);
});

await step("NHTSA's decode rules", async () => {
  const hash = createHash('sha256').update(readFileSync('reference/nhtsa-decode.sql', 'utf8').replace(/\s/g, '')).digest('hex');
  if (!about.rules) aside("NHTSA's decode rules", 'Checked from the next rebuild on');
  else if (about.rules === hash) good("NHTSA's decode rules", 'Unchanged since ours were written');
  else look("NHTSA's decode rules", 'NHTSA changed how it decodes. Ours may need the same change.');
});

/* Downloads published files into a folder, like a customer's browser would */
async function download(folder, makers) {
  mkdirSync(`${folder}/v1`, { recursive: true });
  const missing = [];
  const queue = [...makers];
  const worker = async () => {
    while (queue.length > 0) {
      const maker = queue.pop();
      try {
        writeFileSync(`${folder}/v1/${maker}.json`, await (await get(`${SITE}${maker}.json`)).text());
      } catch {
        missing.push(maker);
      }
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  return missing;
}

async function askNhtsa(vins) {
  const answers = [];
  for (let at = 0; at < vins.length; at += 50) {
    if (at > 0) await wait(1000);
    const body = new URLSearchParams({ format: 'json', data: vins.slice(at, at + 50).join(';') });
    const { Results } = await (await get(LIVE, { method: 'POST', body })).json();
    Results.forEach((row) => answers.push([row.VIN, Object.entries(FIELDS).map(([field, fact]) => [fact, row[field]])]));
  }
  return answers;
}

const real = readFileSync('test/vins.txt', 'utf8').split('\n').map((line) => line.split('#')[0].trim()).filter(Boolean);
async function group(what, makers, count) {
  const folder = `audit-${what.replace(/\W+/g, '-')}`;
  rmSync(folder, { recursive: true, force: true });
  const missing = await download(folder, makers);
  if (missing.length > 0) aside('Files that didn\'t load', `${missing.length} for ${what}: ${missing.slice(0, 10).join(', ')}`);
  if (missing.length > makers.length * 0.1) throw new Error(`${missing.length} of ${makers.length} files are missing from the site`);
  const seed = `${process.env.GITHUB_RUN_ID || Date.now()}`;
  const vins = run('node', 'src/sample.mjs', folder, String(count), seed).split('\n');
  const { total, same, shown, shownMisses, misses: all } = check(folder, await askNhtsa(vins), { anyCase: true });
  Object.entries(all).forEach(([label, list]) => console.log(`  ${list.length} ${label}, such as ${list.slice(0, 3).join(' / ')}`));
  const found = `${total} VINs against NHTSA's live lookup: ${percent(shown, total)}% match on what customers see, ${percent(same, total)}% on everything`;
  if (total < count * 0.9) look(what, `NHTSA only answered ${total} of ${count}`);
  else if (percent(shown, total) < LEAST) look(what, `${found}. Under ${LEAST}%.`);
  else good(what, found);
  return shownMisses.map((line) => `${what}: ${line}`);
}

const misses = [];
await step('Shop trucks and trailers', async () => {
  misses.push(...(await group('Shop trucks and trailers', [...new Set([...SHOP, ...real.map(wmiOf)])], 750)));
});
await step('Every other maker', async () => {
  if (about.month && !about.rules) {
    aside('Every other maker', 'Checked from the next rebuild on');
    return;
  }
  const all = await (await get(`${SITE}makers.json`)).json();
  const pick = all.filter((maker) => !SHOP.includes(maker)).sort(() => Math.random() - 0.5).slice(0, 300);
  misses.push(...(await group('Every other maker', pick, 750)));
});

await step('Vehicles we know', async () => {
  const known = readFileSync('test/known.txt', 'utf8').split('\n').map((line) => line.split('#')[0].trim()).filter(Boolean).map((line) => line.split(',').map((part) => part.trim()));
  const wrong = [];
  for (const [vin, year, make] of known) {
    const file = await (await get(`${SITE}${wmiOf(vin)}.json`)).json();
    const { years } = decode(vin, file);
    const match = years.find((one) => one.year === Number(year) && one.answer[28] && (one.answer[26] || '').toLowerCase().includes(make.toLowerCase()));
    if (!match) wrong.push(`${vin} should be a ${year} ${make}`);
  }
  if (wrong.length > 0) look('Vehicles we know', wrong.join('; '));
  else good('Vehicles we know', `All ${known.length} came back with the right year and make`);
});

await step("Website's decoder", async () => {
  const ours = readFileSync('src/decode.mjs', 'utf8').trim();
  for (const page of PAGES) {
    const html = await get(page).then((response) => response.text()).catch(() => '');
    const link = html.match(/data-reader="([^"]+)"/);
    if (!link) continue;
    const theirs = await (await get(new URL(link[1].replaceAll('&amp;', '&'), page).href)).text();
    // The website's copy starts with a two-line note of its own
    if (theirs.split('\n').slice(2).join('\n').trim() === ours) good("Website's decoder", 'Same as the one tested here');
    else look("Website's decoder", 'The copy on willetruck.com (wts-vin-decode.js) is different from src/decode.mjs');
    return;
  }
  aside("Website's decoder", "The VIN tool isn't on the live site yet, so there's nothing to compare");
});

await step("Website's vehicle names", async () => {
  // The names file decides which NHTSA records a truck gets. A copy that differs would show recalls for the wrong one.
  const ours = readFileSync('src/research/names.mjs', 'utf8').trim();
  const html = await get(RESEARCH).then((response) => response.text()).catch(() => '');
  const link = html.match(/src="([^"]*wts-research\.js[^"]*)"/);
  if (!link) return aside("Website's vehicle names", "The Research page isn't on the live site yet, so there's nothing to compare");
  const script = new URL(link[1].replaceAll('&amp;', '&'), RESEARCH);
  const theirs = await (await get(new URL('wts-research-names.js', script).href)).text();
  // The website's copy starts with a two-line note of its own
  if (theirs.split('\n').slice(2).join('\n').trim() === ours) return good("Website's vehicle names", 'Same as the one tested here');
  return look("Website's vehicle names", 'The copy on willetruck.com (wts-research-names.js) is different from src/research/names.mjs. The "My trucks" page has a third copy, in the Shop-assistant repo, which checks itself against this one');
});

const problems = results.filter(([kind]) => kind === 'look').length;
const words = { good: 'OK', look: '**Needs a look**', aside: 'Note' };
const report = [
  `### ${new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'America/Chicago' })}: ${problems === 0 ? 'all good' : `${problems} ${problems === 1 ? 'thing needs' : 'things need'} a look`}`,
  '',
  '| | Checked | Found |',
  '|---|---|---|',
  ...results.map(([kind, what, found]) => `| ${words[kind]} | ${what} | ${found.replaceAll('|', '/')} |`),
];
if (misses.length > 0) report.push('', `<details><summary>${misses.length} VINs where a customer would see something different from NHTSA</summary>`, '', ...misses.slice(0, 40).map((line) => `- ${line}`), '', '</details>');
writeFileSync(REPORT, `${report.join('\n')}\n`);
console.log(report.join('\n'));
process.exitCode = problems > 0 ? 1 : 0;
