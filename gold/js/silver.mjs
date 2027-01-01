// Full two-color silver search. Each pair projects to at most 3 tags per card.
'use strict';

// In a pair of colors there are 14 silver traits. With at most three
// per card, five cards leave room for just one repeated or off-color
// trait. Set its card aside and the other four are disjoint triples.
const full = (1 << 14) - 1;
const ascending = (a, b) => a - b;

// Match calc.py's choice of the fifth slot when either of two cards
// could supply the one repeated trait. Compare the required pair of
// bits in the original order: AB, AA, BB, then increasing tag IDs.
const rank = new Uint8Array(1 << 14);
let order = 0;
for (const [lo, hi] of [
  [0, 7],
  [0, 0],
  [7, 7],
]) {
  for (let i = lo; i < lo + 7; i++) {
    for (let j = Math.max(hi, i + 1); j < hi + 7; j++) {
      rank[(1 << i) | (1 << j)] = ++order;
    }
  }
}

export function build(cards, traits) {
  const colors = Array.from({ length: 6 }, () => []);
  for (const [id, [color]] of Object.entries(traits)) {
    colors[color].push(Number(id));
  }
  if (colors.slice(1).some((tags) => tags.length !== 7)) throw new Error('Incomplete silver traits');
  const entries = cards.map((c) => [c.id, c]);
  const index = [];
  for (let a = 1; a < 5; a++)
    for (let b = a + 1; b <= 5; b++) {
      const tags = colors[a].concat(colors[b]);
      const bits = [];
      tags.forEach((tag, i) => (bits[tag] = 1 << i));
      const triples = [],
        fifth = new Map();
      for (const [key, card] of entries) {
        let mask = 0;
        for (const tag of card.tags) mask |= bits[tag] || 0;
        const rest = mask & (mask - 1);
        if (!rest) continue;
        const entry = { id: Number(key), mask };
        function add(pair) {
          if (!fifth.has(pair)) fifth.set(pair, []);
          fifth.get(pair).push(entry);
        }
        const third = rest & (rest - 1);
        if (!third) add(mask);
        else {
          if (third & (third - 1)) throw new Error('Unsupported silver traits for #' + key);
          triples.push(entry);
          // Any two of this triple may be the missing pair.
          for (let m = mask; m; m &= m - 1) add(mask ^ (m & -m));
        }
      }
      index.push({ c: [a, b], tags, triples, fifth });
    }
  return index;
}

// Keep all valid fifths, including unowned alternatives. Results use
// display IDs and the same group structure as Solver.prepare().
export function groups(index, owned, minOwned = 4) {
  if (![2, 3, 4, 5].includes(minOwned)) throw new RangeError('Invalid inventory requirement');
  const result = [];
  for (const { c, tags, triples, fifth } of index) {
    const own = [],
      guests = [];
    for (const card of triples) (owned.has(card.id) ? own : guests).push(card);
    const all = minOwned === 5 ? own : own.concat(guests);
    // At least minOwned - 1 of the disjoint triples must be ours.
    // Owned cards come first so we can enforce this in the loop bounds.
    const n = all.length,
      m = own.length;
    for (let i = 0; i < m; i++) {
      const x = all[i];
      for (let j = i + 1; j < (minOwned >= 3 ? m : n); j++) {
        const y = all[j];
        if (x.mask & y.mask) continue;
        const xy = x.mask | y.mask;
        for (let k = j + 1; k < (minOwned >= 4 ? m : n); k++) {
          const z = all[k];
          if (xy & z.mask) continue;
          const xyz = xy | z.mask;
          for (let l = k + 1; l < n; l++) {
            const w = all[l];
            if (xyz & w.mask) continue;
            const need = full ^ (xyz | w.mask);
            const options = fifth.get(need);
            if (!options) continue;
            const fixed = l < m ? 4 : k < m ? 3 : j < m ? 2 : 1;
            const a = [];
            for (const { id, mask } of options) {
              if (fixed < minOwned && !owned.has(id)) continue;
              const repeat = mask ^ need;
              if (repeat) {
                const other = repeat & x.mask ? x : repeat & y.mask ? y : repeat & z.mask ? z : w;
                if (rank[need] > rank[other.mask ^ repeat]) continue;
              }
              a.push(id);
            }
            if (!a.length) continue;
            const q = [x.id, y.id, z.id, w.id].sort(ascending);
            const t = [tags[31 - Math.clz32(need & -need)], tags[31 - Math.clz32(need)]];
            result.push({ q, a, c, t });
          }
        }
      }
    }
  }
  return result;
}
