#!/usr/bin/env node
/*
 * Checks shared/pricing.js.
 *   node tools/check-pricing.js [path/to/seed.json]
 * With a seed.json (from tools/import-march.py) it also prints the March → now
 * price list for every imported work.
 */
'use strict';
const assert = require('assert');
const path = require('path');
const P = require(path.join(__dirname, '..', 'shared', 'pricing.js'));

const MILESTONES = [
  { date: '2026-12-20', title: 'Mifal HaPais exhibition grant', increase_pct: 5 },
  { date: '2026-12-20', title: 'Where The Rivers Go, Fiktive Kollektiv, Vienna', increase_pct: 5 },
];
const a4 = { category: 'paper', medium: 'Gouache on paper', height: 29.7, width: 21, base_source: 'march2026', base_date: '2026-03-31', base_price: 500 };

// March baseline is reproduced exactly when nothing happened since.
assert.strictEqual(P.computePrice(a4, {}).final, 500);
// +10% career → A4 gouache €500 → €550
assert.strictEqual(P.computePrice(a4, { milestones: MILESTONES }).final, 550);
// Milestones before the base date don't count twice
assert.strictEqual(P.computePrice(a4, { milestones: [{ date: '2026-02-01', increase_pct: 20 }] }).final, 500);
// Exhibition after base date: group +5%, solo +10%, capped at 25%
const ex = (kind, date = '2027-01-10') => ({ kind, date });
assert.strictEqual(P.computePrice(a4, { exhibitions: [ex('group')] }).final, 550);   // 525 → nearest 50
assert.strictEqual(P.computePrice(a4, { exhibitions: [ex('solo'), ex('solo'), ex('solo')] }).exhibition, 25);
assert.strictEqual(P.computePrice(a4, { exhibitions: [ex('solo', '2025-05-01')] }).final, 500);
// Never lower: an earlier published €600 stays
assert.strictEqual(P.computePrice(a4, { floor: 600 }).final, 600);
// Override wins (even below the floor — that is Daria's explicit choice)
assert.strictEqual(P.computePrice(Object.assign({}, a4, { price_override: 480 }), { floor: 600 }).final, 480);
// Formula prices
const f = (w) => P.computePrice(Object.assign({ base_source: 'formula' }, w), {}).final;
assert.strictEqual(f({ category: 'paper', medium: 'Graphite on paper', height: 29.7, width: 21 }), 450);  // 50.7 × 9 = 456
assert.strictEqual(f({ category: 'paper', medium: 'Ink and gouache on paper', height: 29.7, width: 21 }), 500); // mixed +10%
assert.strictEqual(f({ category: 'painting', medium: 'Oil on canvas', height: 50, width: 40 }), 900);     // CAI-style 90 × 10
assert.strictEqual(f({ category: 'textile', medium: 'Ink on textile', height: 7.5, width: 5 }), 200);      // minimum
assert.strictEqual(f({ category: 'sculpture', medium: 'Plaster', height: 50, width: 40, depth: 30, production_cost: 50 }), 1150); // 120 × 9 + 50
assert.strictEqual(f({ category: 'paper', medium: 'Graphite on paper' }), null);                         // no size → TBD
// A formula work made today still gets the milestones since March (rates are March-level)
assert.strictEqual(P.computePrice({ base_source: 'formula', base_date: '2026-12-28', category: 'paper', medium: 'Graphite on paper', height: 29.7, width: 21 }, { milestones: MILESTONES }).final, 500);
// Rounding
assert.strictEqual(P.roundPrice(1540, P.mergeSettings()), 1550);
assert.strictEqual(P.roundPrice(385, P.mergeSettings()), 400);
assert.strictEqual(P.roundPrice(220, P.mergeSettings()), 220);
console.log('pricing checks passed');

const seedPath = process.argv[2];
if (seedPath) {
  const seed = require(path.resolve(seedPath));
  let changed = 0, sum0 = 0, sum1 = 0;
  for (const w of seed.works) {
    const before = P.computePrice(w, {});
    const now = P.computePrice(w, { milestones: MILESTONES, floor: w.base_price });
    assert.strictEqual(before.final, w.base_price, `${w.title}: March price not reproduced`);
    if (now.final !== before.final) changed++;
    sum0 += before.final || 0; sum1 += now.final || 0;
    console.log(`${String(P.fmtPrice(before.final) || 'TBD').padStart(7)} → ${String(P.fmtPrice(now.final) || 'TBD').padStart(7)}  ${w.title} (${w.year})`);
  }
  console.log(`\n${seed.works.length} works, ${changed} raised; catalogue total ${P.fmtPrice(sum0)} → ${P.fmtPrice(sum1)}`);
}
