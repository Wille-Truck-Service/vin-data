/* Checks for the research data: names NHTSA spells many ways, and the symptom words. node test/research.mjs */
import assert from 'node:assert/strict';
import { nameOf, slug } from '../src/research/names.mjs';
import { symptomsIn } from '../src/research/symptoms.mjs';

const same = (names, want) => names.forEach(([make, model]) => {
  const got = nameOf(make, model);
  assert.equal(`${slug(got.make)}/${slug(got.model)}`, want, `${make} ${model}`);
});
same([['FORD', 'F-250'], ['Ford', 'F250'], ['FORD', 'F-250 SD'], ['Ford', 'F-250 Super Duty'], ['FORD', 'F250 HD']], 'FORD/F-250');
same([['FORD', 'F-150'], ['FORD', 'F150']], 'FORD/F-150');
same([['FORD', 'F-150 HYBRID']], 'FORD/F-150-HYBRID');
same([['DODGE', 'RAM 2500'], ['Dodge', 'Ram 2500'], ['RAM', '2500'], ['DODGE', 'BR2500'], ['DODGE', 'REDUNDANT RAM 2500']], 'RAM/2500');
same([['DODGE', 'RAM VAN 2500']], 'DODGE/RAM-VAN-2500');
same([['CHEVROLET', 'SILVERADO 2500 HD'], ['Chevrolet', 'Silverado 2500'], ['CHEVROLET', 'SILVERADO 2500HD']], 'CHEVROLET/SILVERADO-2500');
same([['CHEVROLET', 'SILVERADO LT'], ['CHEVROLET', 'SILVERADO']], 'CHEVROLET/SILVERADO');
same([['CHEVROLET', 'CITY EXPRESS']], 'CHEVROLET/CITY-EXPRESS');
same([['GMC', 'C7500'], ['GMC', 'TOPKICK C7500']], 'GMC/C7500');
same([['ISUZU', 'NPR HD'], ['ISUZU', 'NPR-HD']], 'ISUZU/NPR-HD');
same([['FREIGHTLINER', 'BUSINESS CLASS M2'], ['FREIGHTLINER', 'M2']], 'FREIGHTLINER/M2');
assert.deepEqual(nameOf('GMC', 'Sierra 3500 HD').wider, ['SIERRA']);
assert.deepEqual(nameOf('FORD', 'F-150').wider, []);

const has = (text, sign) => assert.ok(symptomsIn(text).includes(sign), `${sign}: ${text}`);
const not = (text, sign) => assert.ok(!symptomsIn(text).includes(sign), `not ${sign}: ${text}`);
has('THE FRONT END STARTED TO VIOLENTLY SHAKE', 'wobble');
has('Truck went into limp mode', 'power');
not('Lost power steering in a turn', 'power');
has('Lost power steering in a turn', 'hardsteer');
has('Engine cranks but no start', 'nostart');
has('Diagnostic trouble codes (DTCs) P2002', 'light');
not('6.7L turbo diesel pickup', 'turbo');
has('metal shavings throughout the fuel system from the CP4', 'injector');
has('Brake pedal went to the floor', 'brakes');
console.log('Names and symptoms: all good');
