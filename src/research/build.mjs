/* Turns NHTSA's recall, bulletin, complaint, investigation and star rating files into small files per vehicle.
   node --max-old-space-size=12000 src/research/build.mjs <folder with NHTSA's files> <output folder> [MAKE,MAKE]
   With makes named, only theirs are written; everything is still counted.

   research/v1/about.json            when it was built and how much is in it
   research/v1/<MAKE>/index.json     the vehicles we have, with their first and last year
   research/v1/<MAKE>/<MODEL>.json   recalls, investigations, ratings, and complaints counted by year
   research/v1/<MAKE>/<MODEL>/b.json.gz bulletins
   research/v1/<MAKE>/<MODEL>/c2017.json.gz  what owners wrote, newest first
   The big ones are stored compressed, or they'd be over GitHub's 1 GB for a site; the page unpacks them.

   Never published: VINs, cities, dealers. NHTSA leaves out names; phone numbers and VINs in the text are blanked here. */
import { createReadStream, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { nameOf, slug } from './names.mjs';
import { SYMPTOMS, symptomsIn } from './symptoms.mjs';

const [, , IN, OUT, ONLY = ''] = process.argv;
const STORIES = 1000; // complaints kept per model year, newest first; every one is counted
const only = new Set(ONLY.split(',').filter(Boolean));
const files = readdirSync(IN, { recursive: true }).map(String).filter((name) => /\.(txt|csv)$/i.test(name));
const pick = (words) => files.filter((name) => words.test(name.split('/').pop())).sort().map((name) => join(IN, name));

async function* rows(paths) {
  for (const path of paths) for await (const line of createInterface({ input: createReadStream(path, 'utf8'), crlfDelay: Infinity })) if (line) yield line.split('\t');
}
const strings = new Map();
const keep = (text) => {
  const tidy = Buffer.from((text || '').replace(/\s+/g, ' ').trim()).toString(); // a copy, so the whole line can be let go
  const had = strings.get(tidy);
  if (had !== undefined) return had;
  strings.set(tidy, tidy);
  return tidy;
};
const day = (text) => (/^(19|20)\d{6}$/.test(text || '') ? text : '');
const yearOf = (text) => (/^(19[4-9]\d|20[0-4]\d)$/.test(text) ? Number(text) : 0);
const yes = (text) => (/^y/i.test(text || '') ? 1 : 0);
// "ENGINE AND ENGINE COOLING:ENGINE:DIESEL" is about the engine and its cooling
const system = (text) => keep((text || '').split(':')[0].replace(/,.*$/, ''));
const scrub = (text) => text.replace(/\b(?=[A-HJ-NPR-Z0-9]*\d)(?=[A-HJ-NPR-Z0-9]*[A-Z])[A-HJ-NPR-Z0-9]{11,17}\b/gi, '[number removed]').replace(/\(?\b\d{3}\)?[-. ]\d{3}[-. ]\d{4}\b/g, '[phone removed]').replace(/\S+@\S+\.\w+/g, '[email removed]');

const vehicles = new Map();
const at = (rawMake, rawModel) => {
  const { make, model } = nameOf(rawMake, rawModel);
  if (!make || !model) return null;
  const id = `${slug(make)}/${slug(model)}`; // "7-SERIES" and "7 SERIES" are one
  if (!vehicles.has(id)) vehicles.set(id, { make, model, names: new Set(), years: new Set(), recalls: new Map(), bulletins: new Map(), inv: new Map(), cars: new Map(), ratings: new Map() });
  const vehicle = vehicles.get(id);
  vehicle.names.add(keep(rawModel).toUpperCase());
  return vehicle;
};
const seen = (vehicle, year) => { if (year) vehicle.years.add(year); };
const real = new Set(); // makes with a vehicle recall or complaint, so tires and car seats stay out
const counts = { recalls: new Set(), bulletins: new Set(), complaints: new Set(), investigations: new Set() };
const newest = { recalls: '', bulletins: '', complaints: '', investigations: '' };
const later = (kind, date) => { if (date > newest[kind] && date <= new Date().toISOString().slice(0, 10).replaceAll('-', '')) newest[kind] = date; };

// How many of each recall's vehicles have been fixed, from the maker's latest report
const fixed = new Map();
for await (const r of rows(pick(/RCL_Qrtly/i))) {
  const quarter = (r[7] || '').trim();
  if (quarter > (fixed.get(r[1])?.[2] || '') && Number(r[8]) > 0) fixed.set(keep(r[1]), [Number(r[8]), Number(r[9]) || 0, keep(quarter)]);
}

const recallRows = async () => {
  for await (const r of rows(pick(/RCL_(PRE|POST)/i))) {
    const kind = (r[10] || '').trim();
    if (!['V', 'E'].includes(kind)) continue;
    if (kind === 'V') real.add(nameOf(r[2], '').make);
    const vehicle = at(r[2], r[3]);
    if (!vehicle) continue;
    const id = keep(r[1]);
    const year = yearOf(r[4]);
    if (!vehicle.recalls.has(id)) {
      const filed = day(r[15]);
      const more = {
        id, date: filed, part: keep(r[6]), what: keep(r[19]), risk: keep(r[20]), fix: keep(r[21]), units: Number(r[11]) || 0, by: keep(r[7]),
        ours: keep(r[5]), dont: yes(r[27]), park: yes(r[28]), gear: kind === 'E' ? 1 : 0, y: new Set(), parts: new Set(),
      };
      vehicle.recalls.set(id, more);
      later('recalls', filed);
    }
    const one = vehicle.recalls.get(id);
    one.y.add(year);
    one.parts.add(keep(r[6]));
    if (yes(r[27])) one.dont = 1;
    if (yes(r[28])) one.park = 1;
    seen(vehicle, year);
    if (kind === 'V') counts.recalls.add(id);
  }
};
await recallRows();
console.log('recalls read');

for await (const r of rows(pick(/FLAT_INV/i))) {
  const vehicle = at(r[1], r[2]);
  if (!vehicle) continue;
  const id = keep(r[0]);
  const year = yearOf(r[3]);
  if (!vehicle.inv.has(id)) vehicle.inv.set(id, { id, open: day(r[6]), close: day(r[7]), title: keep(r[9]), what: keep(r[10]), part: keep(r[4]), recall: new Set(), y: new Set() });
  const one = vehicle.inv.get(id);
  one.y.add(year);
  if (r[8]?.trim()) one.recall.add(keep(r[8]));
  seen(vehicle, year);
  counts.investigations.add(id);
  later('investigations', day(r[6]));
}
console.log('investigations read');

const signs = new Map(); // symptoms by text, since many bulletins share theirs
const signsOf = (text) => {
  if (!signs.has(text)) signs.set(text, symptomsIn(text));
  return signs.get(text);
};
for await (const r of rows(pick(/^TSBS_RECEIVED/i))) {
  if (r.length < 14) continue;
  const vehicle = at(r[7], r[8]);
  if (!vehicle) continue;
  const id = Number(r[0]);
  const year = yearOf(r[9]);
  if (!vehicle.bulletins.has(id)) {
    const text = keep(r[13].replace(/^"|"$/g, '').replace(/""/g, '"').replace(/\s*\*[A-Z]{2,3}$/, ''));
    vehicle.bulletins.set(id, { id, no: keep(r[3]), date: day(r[4]) || day(r[2]), kind: keep(r[6]), text, y: new Set(), parts: new Set() });
    later('bulletins', day(r[2]));
  }
  const one = vehicle.bulletins.get(id);
  one.y.add(year);
  one.parts.add(system(r[10]));
  seen(vehicle, year);
  counts.bulletins.add(id);
}
console.log('bulletins read');

for await (const r of rows(pick(/FLAT_CMPL|COMPLAINTS_RECEIVED/i))) {
  const type = (r[45] || '').trim();
  if (type && type !== 'V') continue;
  real.add(nameOf(r[3], '').make);
  const year = yearOf(r[5]);
  const vehicle = at(r[3], r[4]);
  if (!vehicle || !year) continue;
  seen(vehicle, year);
  const id = Number(r[1]);
  const { cars } = vehicle;
  if (!cars.has(year)) cars.set(year, new Map());
  const list = cars.get(year);
  if (!list.has(id)) {
    const miles = Number(r[17]);
    list.set(id, {
      id, date: day(r[7]) || day(r[16]) || day(r[15]), got: day(r[15]), miles: miles > 0 && miles < 1500000 ? miles : 0, state: keep(r[13]),
      crash: yes(r[6]), fire: yes(r[8]), hurt: Number(r[9]) || 0, dead: Number(r[10]) || 0, parts: new Set(), text: '',
    });
  }
  const one = list.get(id);
  one.parts.add(system(r[11]));
  const text = r[19] || '';
  if (text.length > one.text.length) one.text = Buffer.from(scrub(text.replace(/\s+/g, ' ').trim()).replace(/\s*\*[A-Z]{2,3}$/, '')).toString();
  counts.complaints.add(id);
  later('complaints', day(r[15]));
}
console.log('complaints read');

/* Star ratings: [body and drive, overall, front, side, rollover], only where NHTSA rated one */
const cells = (line) => [...line.matchAll(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g)].map(([, cell]) => cell.replace(/^"|"$/g, '').trim());
let head = null;
for (const path of pick(/safercar/i)) {
  for await (const line of createInterface({ input: createReadStream(path, 'utf8'), crlfDelay: Infinity })) {
    const row = cells(line);
    if (!head) {
      head = Object.fromEntries(row.map((name, i) => [name.replace(/^\uFEFF/, ''), i]));
      continue;
    }
    const cell = (name) => row[head[name]] || '';
    const year = yearOf(cell('MODEL_YR'));
    const stars = ['OVERALL_STARS', 'OVERALL_FRNT_STARS', 'OVERALL_SIDE_STARS', 'ROLLOVER_STARS'].map((name) => (/^[1-5]$/.test(cell(name)) ? Number(cell(name)) : 0));
    if (!year || !stars.some(Boolean)) continue;
    // Some rows keep a truck's size with its body: SIERRA, "2500 EXTENDED CAB"
    const size = /^(SIERRA|SILVERADO|RAM)$/i.test(cell('MODEL')) && cell('BODY_STYLE').match(/^([1-3]500)\b/);
    const vehicle = at(cell('MAKE'), size ? `${cell('MODEL')} ${size[1]}` : cell('MODEL'));
    if (!vehicle) continue;
    if (!vehicle.ratings.has(year)) vehicle.ratings.set(year, []);
    const row2 = [keep([cell('BODY_STYLE'), cell('DRIVE_TRAIN')].filter(Boolean).join(', ')), ...stars];
    if (!vehicle.ratings.get(year).some((had) => had.join() === row2.join())) vehicle.ratings.get(year).push(row2);
    seen(vehicle, year);
  }
}

const sorted = (set) => [...set].sort((a, b) => a - b);
const listed = (set) => [...set].filter(Boolean).sort();
const middle = (list) => (list.length < 5 ? 0 : [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]);
const newestFirst = (a, b) => (b.date || '').localeCompare(a.date || '');
const slim = (one) => Object.fromEntries(Object.entries(one).filter(([, value]) => value !== '' && value !== 0 && !(Array.isArray(value) && value.length === 0)));

rmSync(join(OUT, 'research'), { recursive: true, force: true });
const root = join(OUT, 'research/v1');
mkdirSync(root, { recursive: true });
const size = { files: 0, bytes: 0, main: 0, bulletins: 0, stories: 0 };
const biggest = [];
const write = (kind, path, value) => {
  const json = JSON.stringify(value);
  size.files += 1;
  const packed = path.endsWith('.gz') ? gzipSync(json, { level: 9 }) : json;
  size.bytes += packed.length;
  size[kind] += packed.length;
  if (packed.length > 1e5 && packed !== json) biggest.push([packed.length, json.length, path]);
  const make = path.split('/')[0];
  if (only.size && path.includes('/') && !only.has(make)) return;
  mkdirSync(join(root, path, '..'), { recursive: true });
  writeFileSync(join(root, path), packed);
};

const makes = new Map();
for (const v of vehicles.values()) {
  if (!real.has(v.make) || !v.years.size) continue;
  const folder = slug(v.make);
  const file = slug(v.model);
  const years = sorted(v.years);
  if (!makes.has(folder)) makes.set(folder, { make: v.make, models: {} });
  const { models } = makes.get(folder);
  if (models[file]) throw new Error(`Two vehicles want ${folder}/${file}: ${models[file][0]} and ${v.model}`);
  models[file] = [v.model, years[0], years.at(-1)];

  const recalls = [...v.recalls.values()].sort(newestFirst).map(({ y, parts, part, ...one }) => {
    const [of, done, quarter] = fixed.get(one.id) || [];
    return slim({ ...one, part, more: listed(parts).filter((name) => name !== part), y: sorted(y), fixed: of ? [of, done, quarter] : [] });
  });
  const inv = [...v.inv.values()].sort((a, b) => b.open.localeCompare(a.open)).map(({ y, recall, ...one }) => slim({ ...one, recall: listed(recall), y: sorted(y) }));
  const complaints = {};
  for (const [year, list] of v.cars) {
    const total = { n: list.size, crash: 0, fire: 0, hurt: 0, dead: 0, parts: {}, signs: {} };
    const miles = {};
    const stories = [];
    for (const one of list.values()) {
      const found = symptomsIn(one.text);
      for (const what of ['crash', 'fire', 'hurt', 'dead']) total[what] += one[what];
      for (const name of listed(one.parts)) total.parts[name] = (total.parts[name] || 0) + 1;
      for (const name of found) {
        total.signs[name] = total.signs[name] || [0, 0];
        total.signs[name][0] += 1;
        if (one.miles) (miles[name] ||= []).push(one.miles);
      }
      stories.push(slim({ ...one, got: '', parts: listed(one.parts), signs: found }));
    }
    for (const name of Object.keys(total.signs)) total.signs[name][1] = middle(miles[name] || []);
    complaints[year] = total;
    stories.sort(newestFirst);
    write('stories', `${folder}/${file}/c${year}.json.gz`, stories.slice(0, STORIES));
  }
  // Each text once; many bulletins are the same notice sent again
  const texts = new Map();
  const words = (text) => {
    if (!texts.has(text)) texts.set(text, texts.size);
    return texts.get(text);
  };
  const bulletins = [...v.bulletins.values()].sort(newestFirst).map(({ y, parts, text, ...one }) => {
    const found = signsOf(text);
    return { ...slim({ ...one, parts: listed(parts), y: sorted(y), signs: found }), t: words(text) };
  });
  const about = {};
  for (const one of bulletins) for (const year of one.y || []) about[year] = (about[year] || 0) + 1;
  if (bulletins.length) write('bulletins', `${folder}/${file}/b.json.gz`, { list: bulletins, texts: [...texts.keys()] });
  write('main', `${folder}/${file}.json`, { make: v.make, model: v.model, names: listed(v.names), years: [years[0], years.at(-1)], recalls, inv, complaints, bulletins: about, ratings: Object.fromEntries(v.ratings) });
}
for (const [folder, { make, models }] of makes) write('main', `${folder}/index.json`, { make, models });

const about = {
  built: new Date().toISOString(), newest,
  counts: Object.fromEntries(Object.entries(counts).map(([name, set]) => [name, set.size])),
  makes: makes.size, vehicles: [...makes.values()].reduce((sum, { models }) => sum + Object.keys(models).length, 0), symptoms: SYMPTOMS.map(([id, name]) => [id, name]),
};
write('main', 'about.json', about);
write('main', 'makes.json', Object.fromEntries([...makes].sort(([a], [b]) => (a < b ? -1 : 1)).map(([folder, { make, models }]) => {
  const years = Object.values(models);
  return [folder, [make, Math.min(...years.map(([, first]) => first)), Math.max(...years.map(([, , last]) => last))]];
})));
console.log(JSON.stringify(about, null, 1));
console.log(Object.fromEntries(Object.entries(size).map(([name, n]) => [name, name === 'files' ? n : `${(n / 1e6).toFixed(0)} MB`])));
console.log('largest:', biggest.sort((a, b) => b[0] - a[0]).slice(0, 15).map(([z, n, path]) => `${path} ${(z / 1e3).toFixed(0)}k of ${(n / 1e6).toFixed(1)}M`).join('\n'));
