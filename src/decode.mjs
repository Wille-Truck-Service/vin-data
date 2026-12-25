/* Reads a VIN from the small per-manufacturer files this repo publishes.
   A port of NHTSA's own decode procedure (reference/nhtsa-decode.sql): same matching, same order of
   preference, same choice of model year. The build checks it against NHTSA's procedure every month.

   One difference on purpose: when the year letter could mean two years 30 years apart, both are returned
   in `years`, so the page can ask instead of guessing. `best` is the one NHTSA would pick. A VIN with no
   year in it, as on a glider, comes back with year null.

   Runs in browsers and Node, with nothing to install. */

const YEAR_LETTERS = 'ABCDEFGHJKLMNPRSTVWXY123456789';
const MULTI = new Set([114, 121, 129, 150, 154, 155, 169, 186]); // elements that may hold several notes
const WEIGHTS = { 5: 99, 9: 88, 11: 98, 18: 55, 24: 91, 25: 70, 26: 99, 28: 99, 29: 99, 31: 98, 34: 61, 38: 61, 39: 99, 41: 15, 65: 64, 75: 99, 77: 98, 79: 65 };
const ERROR_WEIGHTS = { 1: -5, 2: -100, 3: -100, 4: -200, 5: -300, 6: -10, 7: -10000, 8: -1000, 11: -20, 12: -20, 14: -30, 400: -40 };
// Sizes given in one unit are worked out in the others
const SIZES = [
  [11, 12, (x) => x / 16.387064],
  [12, 11, (x) => x * 16.387064],
  [11, 13, (x) => x / 1000],
  [13, 11, (x) => x * 1000],
  [12, 13, (x) => x * 0.016387064],
  [13, 12, (x) => x / 0.016387064],
];
const CHECK_WEIGHTS = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2];
const CHECK_VALUES = { A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8, J: 1, K: 2, L: 3, M: 4, N: 5, P: 7, R: 9, S: 2, T: 3, U: 4, V: 5, W: 6, X: 7, Y: 8, Z: 9 };

export function wmiOf(vin) {
  const wmi = vin.slice(0, 3);
  return wmi[2] === '9' && vin.length >= 14 ? wmi + vin.slice(11, 14) : wmi;
}

export function checkDigit(vin) {
  let sum = 0;
  for (let i = 0; i < 17; i += 1) sum += (CHECK_VALUES[vin[i]] || Number(vin[i]) || 0) * CHECK_WEIGHTS[i];
  return sum % 11 === 10 ? 'X' : String(sum % 11);
}

/* The model years a VIN can stand for. Cars, pickups and vans settle it with their 7th character;
   heavier trucks and trailers don't, so theirs can be either of two. */
export function yearsOf(vin, file, today = new Date()) {
  const place = YEAR_LETTERS.indexOf(vin[9]);
  if (vin.length < 10 || place < 0) return { years: [null], sure: true }; // no year in it, as on gliders
  const limit = new Date(Date.UTC(today.getUTCFullYear() + 2, today.getUTCMonth(), today.getUTCDate())).getUTCFullYear();
  let year = 2010 + place;
  let sure = false;
  if (file.l) {
    if (/\d/.test(vin[6])) {
      year -= 30;
      sure = true;
    }
    if (/[A-Z]/.test(vin[6])) sure = true;
  }
  if (year > limit) {
    year -= 30;
    sure = true;
  }
  if (!sure) return { years: [year, year - 30], sure };
  const other = year <= limit - 30 ? year + 30 : year - 30;
  const covers = (y) => file.s.some((schema) => schema.y.some(([from, to]) => y >= from && y <= to));
  if (other >= 1980 && other <= limit && !covers(year) && covers(other)) year = other;
  return { years: [year], sure };
}

const matchers = new Map();
/* NHTSA's keys: * is any character, [..] is a choice, | sits between places 8 and 10 */
function matches(key, text) {
  let test = matchers.get(key);
  if (!test) {
    if (key.includes('[')) {
      const source = [...key].map((c) => (c === '*' ? '.' : c === '|' ? '\\|' : /[\\.^$+?{}()]/.test(c) ? `\\${c}` : c)).join('');
      try {
        const expression = new RegExp(`^${source.replaceAll('1-A', '1A')}`);
        test = (value) => expression.test(value);
      } catch {
        test = () => false;
      }
    } else {
      test = (value) => {
        if (value.length < key.length) return false;
        for (let i = 0; i < key.length; i += 1) {
          if (key[i] !== '*' && key[i] !== '_' && key[i] !== value[i]) return false;
        }
        return true;
      };
    }
    matchers.set(key, test);
  }
  return test(text);
}

const ALL_CHARACTERS = 'ABCDEFGHJKLMNPRSTUVWXYZ0123456789';
/* Which characters a key accepts at each place. A bare * says nothing, so that place is left out. */
export function charactersIn(key) {
  const places = [];
  let place = 0;
  for (let i = 0; i < key.length; i += 1) {
    if (key[i] === '[') {
      const end = key.indexOf(']', i);
      if (end < 0) break;
      const group = key.slice(i, end + 1);
      if (/[-^]/.test(group)) {
        try {
          const expression = new RegExp(`^${group}$`);
          places[place] = [...ALL_CHARACTERS].filter((c) => expression.test(c)).join('');
        } catch {
          places[place] = '';
        }
      } else {
        places[place] = group.slice(1, -1).replace(/[*|]/g, '');
      }
      i = end;
    } else if (key[i] === '#') places[place] = '0123456789';
    else if (key[i] !== '*') places[place] = key[i];
    place += 1;
  }
  return places;
}

/* One model year's answer, as { elementId: value } plus what went wrong */
function readYear(file, vin, year) {
  const text = vin.slice(3, 8) + (vin.length > 9 ? `|${vin.slice(9, 17)}` : '');
  const digits = text.replace(/\d/g, '#');
  const items = []; // [element, value index, priority, date, key, order]
  const keys = new Set();
  const more = new Set(); // facts we don't publish, which NHTSA still counts when it ranks two years
  let matched = false;
  const valid = [];

  file.s.forEach((schema, order) => {
    const from = schema.y.filter(([a, b]) => year === null || (year >= a && year <= b)).map(([a]) => a);
    if (from.length === 0) return;
    const priority = Math.max(...from);
    (schema.c || []).forEach((characters, place) => {
      if (characters) valid[place] = (valid[place] || '') + characters;
    });
    if (schema.q) return; // still being checked by NHTSA: counts for the error check only
    schema.p.forEach(([k, rows, others = []]) => {
      const key = file.k[k];
      const direct = matches(key, text);
      const formula = !direct && key.includes('#') && !key.includes('[') && matches(key, digits);
      if (!direct && !formula) return;
      if (rows.length === 0 || others.length > 0) keys.add(key);
      if (others.length > 0) matched = true;
      others.forEach((element) => more.add(element));
      for (let i = 0; i < rows.length; i += 3) {
        const value = formula ? { text: text.slice(key.indexOf('#'), key.lastIndexOf('#') + 1) } : rows[i + 1];
        items.push([rows[i], value, formula ? 100 : priority, rows[i + 2], key, order]);
      }
    });
  });

  // NHTSA's order of preference: newest range, newest entry, shortest key, then A to Z
  const bare = (key) => key.replace(/[[\]]/g, '');
  items.sort((a, b) => b[2] - a[2] || b[3] - a[3] || a[4].replaceAll('*', '').length - b[4].replaceAll('*', '').length || (bare(a[4]) < bare(b[4]) ? -1 : bare(a[4]) > bare(b[4]) ? 1 : 0));
  const answer = {};
  const notes = {};
  const source = {}; // how strongly each size is held, to pick which one the others are worked out from
  const text4 = (value) => (typeof value === 'object' ? value.text : file.v[value]);
  let model = null;
  let patterns = more.size;
  items.forEach(([element, value, priority, date, key]) => {
    if (MULTI.has(element)) {
      notes[element] = notes[element] || new Set();
      notes[element].add(text4(value));
      keys.add(key);
      patterns += 1;
      return;
    }
    if (element in answer) return;
    answer[element] = text4(value);
    source[element] = [priority, date];
    if (element === 28) model = value;
    keys.add(key);
    if (answer[element] && answer[element] !== 'Not Applicable') patterns += 1;
  });

  const engine = file.e && answer[18] !== undefined && file.e[answer[18].trim().toLowerCase()];
  if (engine) {
    engine.forEach(([element, value, date]) => {
      if (MULTI.has(element)) (notes[element] = notes[element] || new Set()).add(file.v[value]);
      else if (!(element in answer)) {
        answer[element] = file.v[value];
        source[element] = [50, date];
        patterns += 1;
      }
    });
  }

  if (model !== null) answer[26] = file.v[file.m[model]];
  else if (file.k1 !== undefined) answer[26] = file.v[file.k1];
  answer[39] = file.t;
  answer[27] = file.n;
  if (year !== null) answer[29] = String(year);

  SIZES.filter(([from]) => Number(answer[from]))
    .sort(([a], [b]) => source[b][0] - source[a][0] || source[b][1] - source[a][1])
    .map(([from, to, work]) => [to, String(work(Number(answer[from])))])
    .forEach(([to, size]) => {
      if (answer[to] === undefined) answer[to] = size;
    });

  // Extra facts NHTSA keeps by model rather than by VIN
  if (model !== null && file.x && file.x[model]) {
    const same = (a, b) => (a || '').toLowerCase() === (b || '').toLowerCase();
    const extra = {};
    file.x[model].forEach(([years, needs, gives]) => {
      if (years && year !== null && !years.includes(year)) return;
      if (!needs.every(([element, value]) => answer[element] !== undefined && same(answer[element], file.v[value]))) return;
      gives.forEach(([element, value, date]) => {
        if (element in answer && !MULTI.has(element)) return;
        if (!extra[element] || date > extra[element][1]) extra[element] = [file.v[value], date];
      });
    });
    Object.entries(extra).forEach(([element, [value]]) => {
      if (MULTI.has(Number(element))) (notes[element] = notes[element] || new Set()).add(value);
      else answer[element] = value;
    });
  }

  Object.entries(notes).forEach(([element, list]) => {
    answer[element] = [...list].join('; ');
  });
  (file.g || []).forEach(([element, value]) => {
    if (!(element in answer)) answer[element] = file.v[value];
  });

  const errors = [];
  if (items.length === 0 && !matched) errors.push(8);
  else {
    const last = vin.length < 14 ? vin.length : wmiOf(vin).length === 6 ? 11 : 14;
    const wrong = [];
    for (let i = 4; i <= last; i += 1) {
      const allowed = valid[i - 4];
      if (i !== 9 && i !== 10 && allowed && !allowed.includes(vin[i - 1])) wrong.push([i, allowed]);
    }
    if (wrong.length > 1) errors.push(5);
    if (wrong.length === 1) {
      const [place, allowed] = wrong[0];
      const options = [...new Set(allowed)];
      const ending = vin[2] === '9' ? /^.{14}\d{3}$/ : /^.{12}\d{5}$/; // the last places have to be numbers
      const works = options.filter((c) => {
        const fixed = vin.slice(0, place - 1) + c + vin.slice(place);
        return fixed[8] === checkDigit(fixed) && ending.test(fixed);
      });
      errors.push(options.length === 1 ? 2 : works.length === 1 ? 3 : 4);
    }
    const used = [];
    keys.forEach((key) => {
      charactersIn(key).forEach((characters, place) => {
        if (characters) used[place] = (used[place] || '') + characters;
      });
    });
    // A key starts at place 4, and its | stands where place 9 is
    const unread = [4, 5, 6, 7, 8, 11].filter((place) => place <= vin.length && !(used[place - 4] || '').includes(vin[place - 1]));
    if (unread.length > 0) errors.push(14);
  }

  if (year === null) errors.push(11);

  let weight = 0;
  Object.keys(answer).forEach((element) => {
    if (answer[element]) weight += WEIGHTS[element] || 0;
  });
  return { year, answer, errors, weight, patterns };
}

/* file is the published file for this VIN's maker; null when NHTSA has no such maker.
   Pass 17 clean characters. */
export function decode(vin, file, today = new Date()) {
  if (!file || (file.a && new Date(file.a) > today)) return { found: false, years: [], sure: false };
  const known = file.d && file.d[`${vin.slice(0, 8)}*${vin.slice(9, wmiOf(vin).length === 6 ? 14 : 11)}`];
  const { years, sure } = known ? { years: [known], sure: true } : yearsOf(vin, file, today);
  const passes = vin.length === 17 && (vin[8] === checkDigit(vin) || Boolean(file.o && file.o.includes(vin)));
  const read = years.map((year) => {
    const result = readYear(file, vin, year);
    if (!passes) result.errors.push(1);
    result.score = result.errors.reduce((sum, code) => sum + (ERROR_WEIGHTS[code] || 0), 0);
    return result;
  });
  read.sort((a, b) => b.score - a.score || b.weight - a.weight || b.patterns - a.patterns || b.year - a.year);
  return { found: true, sure, passes, best: read[0], years: read };
}
