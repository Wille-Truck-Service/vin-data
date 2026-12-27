/* What to call a vehicle, so NHTSA's files, its VIN records and the website all land on the same page.
   NHTSA's files spell one truck many ways: "F-250", "F250", "F-250 SD" and "F-250 SUPER DUTY" are one truck here.
   The website has its own copy (wts-research-names.js); change it here first. */

const SAME_MAKE = {
  'MERCEDES BENZ': 'MERCEDES-BENZ', CHEVY: 'CHEVROLET', 'WESTERN STAR TRUCKS': 'WESTERN STAR', 'VOLVO TRUCK': 'VOLVO TRUCKS',
  'MITSUBISHI FUSO TRUCK OF AMERICA': 'MITSUBISHI FUSO', FUSO: 'MITSUBISHI FUSO', 'INTERNATIONAL TRUCK AND ENGINE': 'INTERNATIONAL',
  'ISUZU TRUCK': 'ISUZU', 'HINO TRUCK': 'HINO', 'MACK TRUCKS': 'MACK', 'KENWORTH TRUCK': 'KENWORTH', 'LAND-ROVER': 'LAND ROVER',
};
const clean = (text) => String(text || '').toUpperCase().replace(/[’']/g, '').replace(/\s+/g, ' ').trim();

/* { make, model, wider }: the make and model to file it under, and the names NHTSA also uses for it without saying
   which size it is, such as "Silverado" for a Silverado 2500 */
export function nameOf(rawMake, rawModel) {
  let make = clean(rawMake);
  make = SAME_MAKE[make] || make;
  let model = clean(rawModel).replace(/^REDUNDANT /, '').replace(/\s*\((MEDIUM|LIGHT|GMC|VO)\)$/, '');
  const wider = [];
  const done = () => ({ make, model, wider: wider.filter((one) => one !== model) });

  if (make === 'DODGE') {
    const size = model.match(/^(?:RAM |BR|RAM BR)?([1-5]500)(?!\d)(?!.*VAN|.*WAGON)/);
    if (size) {
      make = 'RAM';
      model = size[1];
      wider.push('RAM');
    } else if (/^RAM(?: (?:QUAD CAB|PICKUP|CLUB CAB|TRUCK|CHASSIS CAB))?$/.test(model)) {
      make = 'RAM';
      model = 'RAM';
    }
    return done();
  }
  if (make === 'RAM') {
    const size = model.match(/^(?:RAM )?([1-5]500)(?: (?:HD|CLASSIC|CAB CHASSIS|CHASSIS CAB|PICKUP|MEGA CAB|CREW CAB))*$/);
    if (size) {
      [, model] = size;
      wider.push('RAM');
    }
    const van = model.match(/^PROMASTER ([1-3]500)/);
    if (van) wider.push('PROMASTER');
    return done();
  }
  if (make === 'FORD') {
    const f = model.match(/^F-? ?(\d{2,3})(?!\d)(.*)$/);
    if (f) {
      if (/HYBRID|LIGHTNING|BEV/.test(f[2])) model = `F-${f[1]} ${/HYBRID/.test(f[2]) ? 'HYBRID' : 'LIGHTNING'}`;
      else {
        model = `F-${f[1]}`;
        if (/^[2-6]\d0$/.test(f[1])) wider.push('SUPER DUTY');
      }
    } else if (/^(SUPER DUTY( F( SERIES)?)?|F SUPER DUTY( CHASSIS)?|SUPER DUTY F-SERIES)$/.test(model)) model = 'SUPER DUTY';
    const e = model.match(/^E-? ?(\d{3})(?!\d)/);
    if (e) {
      model = `E-${e[1]}`;
      wider.push('ECONOLINE');
    } else if (/^(E SERIES|E-SERIES|E-SUPER DUTY|ECONOLINE)/.test(model)) model = 'ECONOLINE';
    if (/^E-TRANSIT|^TRANSIT BEV/.test(model)) model = 'E-TRANSIT';
    else if (/^TRANSIT(-?\d+)?( .*)?$/.test(model) && !/CONNECT/.test(model)) model = 'TRANSIT';
    return done();
  }
  if (make === 'CHEVROLET' || make === 'GMC') {
    const pickup = make === 'GMC' ? 'SIERRA' : 'SILVERADO';
    const van = make === 'GMC' ? 'SAVANA' : 'EXPRESS';
    if (model.startsWith(pickup)) {
      const size = model.match(/ ([1-6]500)/);
      if (/ EV\b/.test(model)) model = `${pickup} EV`;
      else if (size) {
        model = `${pickup} ${size[1]}`;
        wider.push(pickup);
      } else model = pickup;
    } else if (model.startsWith(van) && !/CITY/.test(model)) {
      const size = model.match(/ ([1-4]500)/);
      model = size ? `${van} ${size[1]}` : van;
      if (size) wider.push(van);
    } else {
      const half = model.match(/^([CK])(?:\/K)?[ -]?([1-3]500)(?: PICKUP)?$/);
      if (half) model = `${half[1]}${half[2]}`;
      // Kodiak and TopKick are the names on the C4500 to C8500
      const medium = model.match(/^(?:(?:KODIAK|TOPKICK) )?C?([4-8]500)$/);
      if (medium && (model.startsWith('C') || /KODIAK|TOPKICK/.test(model))) {
        model = `C${medium[1]}`;
        wider.push(make === 'GMC' ? 'TOPKICK' : 'KODIAK', 'C SERIES');
      }
    }
    return done();
  }
  if (make === 'ISUZU') {
    const truck = model.match(/^([NFHE][A-Z]R)[ -]?(HD|XD|EV)?/);
    if (truck) {
      model = [truck[1], truck[2]].filter(Boolean).join(' ');
      if (truck[2] && truck[2] !== 'EV') wider.push(truck[1]);
      wider.push(`${model[0]}-SERIES`);
    } else if (/^[NFHTW][- ]SERIES$/.test(model)) model = `${model[0]}-SERIES`;
    return done();
  }
  if (make === 'FREIGHTLINER') {
    if (/\bM2\b/.test(model) && !/^EM2/.test(model)) model = 'M2';
    else if (/^(?:(?:NEW|CLASSIC) )?CASCADIA/.test(model)) model = 'CASCADIA';
    else model = model.replace(/^FL-?(\d\d)\b.*$/, 'FL$1');
    return done();
  }
  if (make === 'INTERNATIONAL') {
    const number = model.match(/^(?:4000 SERIES )?(4\d00|[3789]\d00)/);
    if (number) [, model] = number;
    if (/^4[1-4]00$/.test(model)) wider.push('DURASTAR');
    return done();
  }
  return done();
}

/* The part of an address for a make or a model: letters, numbers and dashes */
export const slug = (text) => text.replace(/&/g, 'AND').replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '') || '-';
