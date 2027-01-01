// Additional teams beyond the two full silver colors handled by silver.mjs.
import { count, score, sameSilver, silverBase, goldBase } from './rules.mjs';

// Five cards supply at most 16 silver traits. Without a full color the upper
// bound is 6+6+4 silver and 10 different standard gold (299,100 points).
// Outside 7+7 even 7 standard gold plus 3 pink cannot reach 300,000.
// With 8 standard gold we need 7+6, with 9 at least 7+5, with 10 at least 7.
// These bounds are independent of the target and the selected training route.
export function additionalTeams(ctx, owned, visit) {
  const { allowLoan, minScore } = ctx;
  const keys = Object.keys(ctx.data.silver).sort((a, b) => ctx.data.silver[a][0] - ctx.data.silver[b][0]);
  const positions = new Map(keys.map((key, i) => [key, i]));
  const dual = [], other = [];
  const loans = Number(allowLoan);
  const pool = ctx.cards.filter(c => owned.has(c.id) || allowLoan);
  for (const c of pool) {
    const bits = [0, 0, 0, 0, 0];
    for (const tag of c.tags) {
      const i = positions.get(tag);
      bits[Math.floor(i / 7)] |= 1 << (i % 7);
    }
    const card = { id: c.id, bits, gold: c.first | c.last, loan: Number(!owned.has(c.id)) };
    (c.gold ? dual : other).push(card);
  }
  if (dual.length < 3) return;
  const maxSilver = pool.map(c => c.tags.length + (c.pinkSilver?.length || 0))
    .sort((a, b) => b - a).slice(0, 5).reduce((a, b) => a + b, 0);
  if (maxSilver > 16) throw new Error('Silver trait bounds need updating');
  dual.sort((a, b) => a.loan - b.loan);
  other.sort((a, b) => a.loan - b.loan);
  const slots = Array(5);

  // Five dual cards. Project onto each possible full color. A second full
  // color belongs to the existing 7+7 search, so no team is emitted twice.
  for (let color = 0; color < 5; color++) {
    const max = Math.max(...dual.map(c => count(c.bits[color])));
    if (max * 5 < 7) continue;
    const list = dual.slice().sort((a, b) => Number(!a.bits[color]) - Number(!b.bits[color]));
    function extend(start, left, mask, gold, borrowed) {
      if (!left) {
        let bonus = sameSilver[7];
        for (let k = 0; k < 5; k++) {
          if (k === color) continue;
          let bits = 0;
          for (const c of slots) bits |= c.bits[k];
          if (bits === 127) return;
          bonus += sameSilver[count(bits)];
        }
        if (bonus + maxSilver * silverBase + score(gold) >= minScore) visit(slots.map(c => c.id));
        return;
      }
      for (let j = start; j <= list.length - left; j++) {
        const c = list[j];
        if (!c.bits[color] && mask !== 127) break;
        if (borrowed + c.loan > loans) continue;
        const next = mask | c.bits[color];
        if (count(next) + max * (left - 1) < 7) continue;
        slots[5 - left] = c;
        extend(j + 1, left - 1, next, gold | c.gold, borrowed + c.loan);
      }
    }
    extend(0, 5, 0, 0, 0);
  }

  // Three or four dual cards. Each card adds at most three traits to a
  // color pair. Only one pair can contain 7+5 or 7+6 in a 16-trait team.
  for (let u = 0; u < 5; u++) for (let v = u + 1; v < 5; v++) {
    const project = c => ({ ...c, pair: c.bits[u] | (c.bits[v] << 7) });
    const first = dual.map(project), last = other.map(project);
    const buckets = [[], [], [], []];
    for (const c of last) buckets[count(c.pair)].push(c);
    function complete(mask, gold, borrowed, pink) {
      const need = pink === 2 ? 13 : 12;
      for (let n = need - count(mask); n <= 3; n++) for (const c of buckets[n]) {
        if (borrowed + c.loan > loans) break;
        if (pink === 2 && c.id <= slots[3].id) continue;
        const pair = mask | c.pair, size = count(pair);
        if (size < need || size === 14 || ((pair & 127) !== 127 && (pair >> 7) !== 127)) continue;
        const merged = gold | c.gold;
        if (count(merged) < (size === 13 ? 8 : 9)) continue;
        // Optimistic bound. plans() deduplicates pink and off-color traits.
        const upper = sameSilver[7] + sameSilver[size - 7] + sameSilver[maxSilver - size]
          + maxSilver * silverBase + score(merged) + pink * goldBase;
        if (upper < minScore) continue;
        slots[4] = c;
        visit(slots.map(card => card.id));
      }
    }
    function extend(start, left, mask, gold, borrowed) {
      if (left === 1) return complete(mask, gold, borrowed, 1);
      if (left === 2 && count(mask) >= 7 && count(gold) === 6) {
        for (const c of last) {
          if (borrowed + c.loan > loans) break;
          const next = mask | c.pair;
          if (count(next) < 10 || (gold & c.gold)) continue;
          slots[3] = c;
          complete(next, gold | c.gold, borrowed + c.loan, 2);
        }
      }
      for (let j = start; j < first.length; j++) {
        const c = first[j];
        if (borrowed + c.loan > loans) break;
        if (count(mask | c.pair) + 3 * (left - 1) < 12 || count(gold | c.gold) + 2 * (left - 1) - 1 < 8) continue;
        slots[5 - left] = c;
        extend(j + 1, left - 1, mask | c.pair, gold | c.gold, borrowed + c.loan);
      }
    }
    extend(0, 5, 0, 0, 0);
  }
}
