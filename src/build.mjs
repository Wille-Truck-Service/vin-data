/* Turns NHTSA's database (already loaded into Postgres) into one small file per manufacturer code.
   node src/build.mjs <output folder> <month> <stamp> */
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { charactersIn } from './decode.mjs';

const [, , OUT, MONTH, STAMP = ''] = process.argv;
const MULTI = new Set([114, 121, 129, 150, 154, 155]);
// What the site shows, what NHTSA weighs when two years fit, and what its by-model facts are matched on
const KEEP = new Set([1, 3, 4, 5, 9, 11, 12, 13, 14, 15, 18, 21, 24, 25, 28, 31, 33, 34, 36, 37, 38, 39, 41, 42, 60, 63, 64, 65, 66, 71, 72, 75, 77, 79, 86, 109, 110, 111, 112, 114, 116, 117, 118, 126, 129, 135, 145, 146, 155, 190]);
const EXTRA = new Set([15, 25, 41, 37, 42, 63, 135, 145, 146, 190, 18, 13, 9, 24, 5, 64, 34, 110, 114, 126, 129]);

async function* rows(select) {
  const psql = spawn('docker', ['exec', process.env.DB_CONTAINER, 'psql', '-X', '-U', 'postgres', '-d', 'vpic', '-v', 'ON_ERROR_STOP=1', '-v', 'FETCH_COUNT=20000', '-tA', '-c', select], { stdio: ['ignore', 'pipe', 'inherit'] });
  const ended = new Promise((resolve) => psql.on('close', resolve));
  for await (const line of createInterface({ input: psql.stdout, crlfDelay: Infinity })) if (line) yield JSON.parse(line);
  const code = await ended;
  if (code !== 0) throw new Error(`psql stopped with ${code} on: ${select.slice(0, 120)}`);
}
const all = async (select) => {
  const list = [];
  for await (const row of rows(select)) list.push(row);
  return list;
};
const tidy = (text) => (text === null || text === undefined ? '' : String(text).replace(/[\t\r\n]/g, ' '));

// Lookup tables: which list each element's codes point to
const elements = new Map((await all(`select json_build_array(id, lower(lookuptable), decode, coalesce(isprivate,false), datatype) from vpic.element`)).map(([id, table, decode, secret, type]) => [id, { table, decode, secret, type }]));
const tables = new Set(await all(`select to_json(tablename) from pg_tables where schemaname='vpic'`));
const lookups = new Map();
for (const { table } of elements.values()) {
  if (table && tables.has(table) && !lookups.has(table)) lookups.set(table, new Map(await all(`select json_build_array(id::text, name) from vpic.${table}`)));
}
const named = (element, code) => {
  const { table } = elements.get(element);
  return tidy(lookups.has(table) ? lookups.get(table).get(code) : code);
};

const makes = lookups.get('make');
const makeOf = new Map(await all(`select json_build_array(modelid::text, makeid::text) from vpic.make_model`));
const wmis = await all(`select json_build_array(w.id, w.wmi, w.vehicletypeid, w.trucktypeid, to_char(w.publicavailabilitydate,'YYYY-MM-DD'), m.name, t.name,
  (select json_agg(wm.makeid::text) from vpic.wmi_make wm where wm.wmiid=w.id)) from vpic.wmi w left join vpic.manufacturer m on m.id=w.manufacturerid left join vpic.vehicletype t on t.id=w.vehicletypeid`);
const links = new Map();
for (const [wmi, schema, from, to] of await all(`select json_build_array(wmiid, vinschemaid, yearfrom, coalesce(yearto,2999)) from vpic.wmi_vinschema`)) {
  if (!links.has(wmi)) links.set(wmi, new Map());
  const list = links.get(wmi);
  if (!list.has(schema)) list.set(schema, []);
  list.get(schema).push([from, to]);
}
const held = new Set(await all(`select to_json(id) from vpic.vinschema where tobeqced`));

// Every pattern, grouped by schema
const schemas = new Map();
let count = 0;
for await (const [id, schema, key, element, code, date] of rows(`select json_build_array(id, vinschemaid, keys, elementid, attributeid, extract(epoch from coalesce(updatedon, createdon))) from vpic.pattern order by id`)) {
  count += 1;
  if (!schemas.has(schema)) schemas.set(schema, { keys: new Map(), counted: new Map(), others: new Set(), valid: [] });
  const entry = schemas.get(schema);
  const { decode, secret } = elements.get(element);
  if (!entry.others.has(`v${key}`)) {
    entry.others.add(`v${key}`);
    charactersIn(key.toUpperCase()).forEach((characters, place) => {
      entry.valid[place] = entry.valid[place] || new Set();
      for (const c of characters) entry.valid[place].add(c);
    });
  }
  if (!decode || secret || [26, 27, 29, 39].includes(element)) continue;
  if (!entry.keys.has(key)) entry.keys.set(key, []);
  if (KEEP.has(element)) entry.keys.get(key).push([element, code, date, id]);
  else if (!['', 'Not Applicable'].includes(named(element, code))) {
    if (!entry.counted.has(key)) entry.counted.set(key, new Set());
    entry.counted.get(key).add(element);
  }
}

const engines = new Map();
for (const [name, element, code, date] of await all(`select json_build_array(lower(trim(em.name)), p.elementid, p.attributeid, extract(epoch from coalesce(p.updatedon,p.createdon))) from vpic.enginemodel em join vpic.enginemodelpattern p on p.enginemodelid=em.id order by coalesce(p.updatedon,p.createdon) desc, p.id`)) {
  if (!KEEP.has(element)) continue;
  if (!engines.has(name)) engines.set(name, []);
  engines.get(name).push([element, named(element, code), date]);
}

// Facts kept by model, year and body rather than by VIN
const extras = new Map();
const byPattern = new Map();
for (const [pattern, key, element, code, date] of await all(`select json_build_array(vspecschemapatternid, iskey, elementid, attributeid, extract(epoch from coalesce(updatedon,createdon))) from vpic.vehiclespecpattern`)) {
  if (!byPattern.has(pattern)) byPattern.set(pattern, { needs: [], gives: [] });
  if (key) byPattern.get(pattern).needs.push([element, code]);
  else if (EXTRA.has(element)) byPattern.get(pattern).gives.push([element, code, date]);
}
for (const [pattern, make, type, model, years] of await all(`select json_build_array(sp.id, s.makeid::text, s.vehicletypeid, vm.modelid::text, (select json_agg(y.year) from vpic.vehiclespecschema_year y where y.vehiclespecschemaid=s.id))
  from vpic.vehiclespecschema s join vpic.vspecschemapattern sp on sp.schemaid=s.id join vpic.vehiclespecschema_model vm on vm.vehiclespecschemaid=s.id where not coalesce(s.tobeqced,false)`)) {
  const { needs, gives } = byPattern.get(pattern) || { needs: [], gives: [] };
  if (gives.length === 0 || needs.length === 0 || needs.some(([element]) => !KEEP.has(element))) continue;
  const at = `${type}|${model}`;
  if (!extras.has(at)) extras.set(at, []);
  extras.get(at).push({ make, years, needs, gives });
}

// What NHTSA assumes for a type of vehicle when its maker says nothing
const defaults = new Map();
for (const [type, element, code] of await all(`select json_build_array(d.vehicletypeid, d.elementid, d.defaultvalue) from vpic.defaultvalue d join vpic.element e on e.id=d.elementid where e.weight is not null and d.defaultvalue is not null`)) {
  if (!defaults.has(type)) defaults.set(type, []);
  defaults.get(type).push([element, code === '0' && elements.get(element).type === 'lookup' ? 'Not Applicable' : named(element, code)]);
}

const descriptors = await all(`select json_build_array(descriptor, modelyear) from vpic.vindescriptor`);
const exceptions = await all(`select to_json(vin) from vpic.vinexception where checkdigit`);
const odd = new Map();
for (const vin of exceptions) {
  const wmi = vin[2] === '9' ? vin.slice(0, 3) + vin.slice(11, 14) : vin.slice(0, 3);
  if (!odd.has(wmi)) odd.set(wmi, []);
  odd.get(wmi).push(vin);
}

rmSync(OUT, { recursive: true, force: true });
mkdirSync(`${OUT}/v1`, { recursive: true });
let bytes = 0;
let packed = 0;
const sizes = [];
for (const [id, wmi, type, truck, available, maker, typeName, makeIds] of wmis) {
  const file = { t: (typeName || '').toUpperCase(), n: tidy(maker).toUpperCase() };
  if (type === 2 || type === 7 || (type === 3 && truck === 1)) file.l = 1;
  if (available && new Date(available) > new Date()) file.a = available;
  const values = new Map();
  const value = (text) => {
    if (!values.has(text)) values.set(text, values.size);
    return values.get(text);
  };
  const keys = new Map();
  const keyAt = (text) => {
    if (!keys.has(text)) keys.set(text, keys.size);
    return keys.get(text);
  };
  if (makeIds && makeIds.length === 1) file.k1 = value(tidy(makes.get(makeIds[0])).toUpperCase());
  const models = {};
  const modelIds = new Map();
  const dates = new Set();
  const list = links.get(id) || new Map();
  for (const schema of list.keys()) for (const found of schemas.get(schema)?.keys.values() || []) for (const row of found) dates.add(row[2]);
  const dateAt = new Map([...dates].sort((a, b) => a - b).map((date, index) => [date, index]));

  // Lowest pattern number first, so ties fall the way NHTSA's do
  const ordered = [...list].filter(([schema]) => schemas.has(schema)).sort(([a], [b]) => a - b);
  file.s = ordered.map(([schema, years]) => {
    const { keys: found, counted, valid } = schemas.get(schema);
    const entry = { y: years, c: Array.from(valid, (set) => (set ? [...set].join('') : '')), p: [] };
    if (held.has(schema)) entry.q = 1;
    else {
      for (const [key, rowsHere] of found) {
        const flat = [];
        for (const [element, code, date] of rowsHere) {
          let at;
          if (element === 28) {
            // Two models can share a name, so models get their own entries
            if (!modelIds.has(code)) {
              modelIds.set(code, values.size);
              values.set({ model: code }, values.size);
            }
            at = modelIds.get(code);
            models[at] = value(tidy(makes.get(makeOf.get(code))).toUpperCase());
          } else at = value(named(element, code));
          flat.push(element, at, dateAt.get(date));
        }
        entry.p.push(counted.has(key) ? [keyAt(key), flat, [...counted.get(key)]] : [keyAt(key), flat]);
      }
    }
    return entry;
  });
  file.m = models;

  const used = {};
  for (const text of [...values.keys()]) {
    const name = typeof text === 'string' ? text.trim().toLowerCase() : '';
    if (engines.has(name)) used[name] = engines.get(name).map(([element, name2, date]) => [element, value(name2), date]);
  }
  if (Object.keys(used).length > 0) file.e = used;

  const more = {};
  for (const [code, at] of modelIds) {
    const found = (extras.get(`${type}|${code}`) || []).filter(({ make }) => (makeIds || []).includes(make));
    if (found.length > 0) {
      more[at] = found.map(({ years, needs, gives }) => [years, needs.map(([element, c]) => [element, value(named(element, c))]), gives.map(([element, c, date]) => [element, value(named(element, c)), date])]);
    }
  }
  if (Object.keys(more).length > 0) file.x = more;

  const fixed = descriptors.filter(([text]) => text.slice(0, 3) + (wmi.length === 6 ? text.slice(11, 14) : '') === wmi);
  if (fixed.length > 0) file.d = Object.fromEntries(fixed);
  if (odd.has(wmi)) file.o = odd.get(wmi);
  if (defaults.has(type)) file.g = defaults.get(type).map(([element, text]) => [element, value(text)]);
  file.k = [...keys.keys()];
  file.v = [...values.keys()].map((text) => (typeof text === 'string' ? text : tidy(lookups.get('model').get(text.model))));

  const json = JSON.stringify(file);
  writeFileSync(`${OUT}/v1/${wmi.toUpperCase()}.json`, json);
  const small = gzipSync(json).length;
  bytes += json.length;
  packed += small;
  sizes.push([small, wmi, json.length]);
}
sizes.sort((a, b) => b[0] - a[0]);
// A fingerprint of NHTSA's own decode rules, so the audit notices if they change
const rules = (await all(`select to_json(pg_get_functiondef(p.oid) || ';') from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='vpic' and p.prokind in ('f','p') order by proname`)).join('');
const about = { month: MONTH, stamp: STAMP, built: new Date().toISOString(), makers: wmis.length, patterns: count, rules: createHash('sha256').update(rules.replace(/\s/g, '')).digest('hex') };
writeFileSync(`${OUT}/v1/about.json`, JSON.stringify(about));
writeFileSync(`${OUT}/v1/makers.json`, JSON.stringify(wmis.map(([, wmi]) => wmi.toUpperCase()).sort()));
writeFileSync(`${OUT}/.nojekyll`, '');
console.log(about);
console.log(`${wmis.length} files, ${(bytes / 1e6).toFixed(1)} MB, ${(packed / 1e6).toFixed(1)} MB sent compressed`);
console.log('largest (compressed):', sizes.slice(0, 12).map(([z, w, j]) => `${w} ${(z / 1e3).toFixed(0)}k/${(j / 1e3).toFixed(0)}k`).join(', '));
console.log('typical (median):', sizes[Math.floor(sizes.length / 2)]);
