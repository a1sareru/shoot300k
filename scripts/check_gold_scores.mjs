// Compare the browser scorer with the exported game tables, without shipping the TSVs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  score,
  goldBase,
  silverBase,
  sameSilver,
  sameGold,
  silverGroups,
  goldGroups,
  crossBonus,
} from '../gold/js/rules.mjs';

const folder = process.argv[2];
if (!folder) throw new Error('Usage: node scripts/check_gold_scores.mjs TABLES');
const rows = (name) =>
  readFileSync(join(folder, name), 'utf8')
    .trim()
    .split(/\r?\n/)
    .map((l) => l.split('\t'))
    .filter((r) => r[1] === '1');
for (const [, , name, , color, rarity, points] of rows('table_003.tsv')) {
  if (rarity === '3' || rarity === '4') {
    assert.ok(+color >= 1 && +color <= 6, name);
    assert.equal(+points, rarity === '3' ? silverBase : goldBase, name);
  }
}
const entries = rows('table_250.tsv').map(([, , ranks, colors, points]) => {
  const levels = ranks.split('#').map(Number);
  const group = colors.split('#').map(Number);
  assert.equal(levels.length, group.length);
  assert.ok(levels.every((r) => r === levels[0]));
  assert.ok(group.every((c) => c >= 1 && c <= 5));
  const rank = levels[0];
  assert.ok(rank === 3 || rank === 4);
  const same = new Set(group).size === 1;
  if (!same) {
    assert.equal(rank, 4);
    assert.equal(new Set(group).size, 3);
    assert.equal(group.length, 3);
  }
  assert.equal(+points, same ? (rank === 3 ? silverGroups : goldGroups)[group.length] : crossBonus);
  return { rank, group, points: +points };
});
assert.equal(entries.length, 50);
assert.equal(new Set(entries.map(({ rank, group }) => rank + '/' + [...group].sort().join(','))).size, 50);

// Enumerate actual subsets, independently of the binomial recurrence in rules.mjs.
function sameColor(rank, color, n) {
  const awards = new Map(
    entries
      .filter((e) => e.rank === rank && e.group.every((c) => c === color))
      .map((e) => [e.group.length, e.points]),
  );
  let sum = 0;
  for (let mask = 1; mask < 1 << n; mask++) {
    const size = mask.toString(2).replaceAll('0', '').length;
    sum += awards.get(size) ?? 0;
  }
  return sum;
}
for (let color = 1; color <= 5; color++) {
  sameSilver.forEach((points, n) => assert.equal(points, sameColor(3, color, n)));
  sameGold.forEach((points, n) => assert.equal(points, sameColor(4, color, n)));
}
const triples = entries.filter((e) => new Set(e.group).size === 3);
for (let code = 0; code < 6 ** 5; code++) {
  const amounts = Array.from({ length: 5 }, (_, i) => Math.floor(code / 6 ** i) % 6);
  const mask = amounts.reduce((m, n, i) => m | (((1 << n) - 1) << (5 * i)), 0);
  const base = amounts.reduce((sum, n) => sum + n * goldBase, 0);
  const same = amounts.reduce((sum, n, i) => sum + sameColor(4, i + 1, n), 0);
  const cross = triples.reduce((sum, e) => sum + e.group.reduce((v, c) => v * amounts[c - 1], e.points), 0);
  assert.deepEqual(score(mask, true), { base, same, cross, total: base + cross + same });
}
console.log('All 50 TSV rules and 7,776 gold color distributions matched.');
