import { score, count, owns, price } from './rules.mjs';

// Exact maximum for each number of distinct gold traits. Used for safe pruning
// even when the threshold or the number of external sources changes.
const maxScores = Array(26).fill(0);
for (let i = 0; i < 6 ** 5; i++) {
  let m = 0;
  for (let x = i; x; x = Math.floor(x / 6)) m = (m << 5) | ((1 << x % 6) - 1);
  maxScores[count(m)] = Math.max(maxScores[count(m)], score(m));
}
export function cost(ctx, ids, loan, index) {
  const { box, byId, loanLevel } = ctx;
  let used = ctx.masks[index];
  for (const id of ids) {
    const c = byId[id];
    used |= c.first;
    if ((id === loan ? loanLevel : box[id]) === 100) used |= c.last;
  }
  const pay = new Map();
  for (const id of ids) {
    const tag = byId[id].last;
    if (id === loan || used & tag) continue;
    if (!pay.has(tag) || box[id] > box[pay.get(tag)]) pay.set(tag, id);
  }
  const upgrades = [...pay.values()];
  return { upgrades, fee: upgrades.reduce((v, id) => v + price(box, id), 0) };
}

function empty() {
  return { meta: { total: 0, directory: [], scoreCount: 0 }, page: () => [] };
}
export function golden(ctx, progress = () => {}) {
  const { box, cards, byId, threshold, allowLoan, loanLevel, masks, limit, rank, must } = ctx;
  const fees = ctx.fees || Number.isFinite(limit);
  const minimum = maxScores.findIndex((v) => v >= threshold);
  const maxOuter = Math.max(...masks.map(count));
  const grouped = [new Map(), new Map()];
  for (const c of cards) {
    if (!c.gold) continue;
    const guest = !owns(box, c.id);
    if (guest && !allowLoan) continue;
    const m = c.first | (!guest || loanLevel === 100 ? c.last : 0);
    const groups = grouped[+guest];
    if (!groups.has(m)) groups.set(m, { m, ids: [], guest });
    groups.get(m).ids.push(c.id);
  }
  const own = [...grouped[0].values()],
    all = own.concat([...grouped[1].values()]);
  // Two mandatory cards with the same gold pair still occupy two slots.
  for (const g of [...all]) {
    const fixed = g.ids.filter((i) => must.includes(i));
    if (g.guest && fixed.length > 1) return empty();
    if (fixed.length) {
      g.ids = [fixed[0]];
      for (const id of fixed.slice(1)) {
        const copy = { ...g, ids: [id] };
        all.splice(own.length, 0, copy);
        own.push(copy);
      }
    }
  }
  const required = must.map((id) => all.findIndex((g) => g.ids.includes(id)));
  const cheapestFirst = fees && rank === 'fees';
  const compare = (a, b) =>
    (cheapestFirst ? a.fee - b.fee : 0) || b.score - a.score || b.weight - a.weight || (fees ? a.fee - b.fee : 0);
  // With many selected maps most paths cannot reach the bound. Group only
  // identical masks and prefer the earliest original route on ties.
  const paths = [...new Set(masks)]
    .map((mask) => ({ mask, index: masks.indexOf(mask), size: count(mask) }))
    .sort((a, b) => b.size - a.size);
  const memo = new Map();
  function routesFor(mask) {
    if (memo.has(mask)) return memo.get(mask);
    let best = null;
    const n = count(mask);
    for (let j = 0; j < paths.length; j++) {
      const path = paths[j],
        i = path.index;
      if (n + path.size < minimum || (best && maxScores[n + path.size] < best.score)) break;
      const combined = mask | path.mask;
      if (count(combined) < minimum) continue;
      const value = score(combined);
      if (value < threshold) continue;
      if (!best || value > best.score) best = { score: value, indices: [i] };
      else if (value === best.score) {
        if (i < best.indices[0]) best.indices.unshift(i);
        else if (fees) best.indices.push(i);
      }
    }
    if (memo.size < 150000) memo.set(mask, best);
    return best;
  }

  // Enumerate the actual equivalent cards before applying skill or fee rules.
  // Only the highest-ranked variant represents a gold-pair lineup in the list.
  function evaluate(picked, mask, details = false) {
    const best = routesFor(mask);
    if (!best) return null;
    const variants = [],
      ids = [];
    let winner = null;
    function walk(k) {
      if (k < 5) {
        for (const id of all[picked[k]].ids) {
          ids[k] = id;
          walk(k + 1);
        }
        return;
      }
      const weight = ctx.weight(ids);
      if (weight === null) return;
      const loan = all[picked[4]].guest ? ids[4] : null;
      let index = best.indices[0],
        payment = { fee: 0 };
      if (fees || details) {
        payment = cost(ctx, ids, loan, index);
        for (let i = 1; i < best.indices.length && payment.fee; i++) {
          const other = cost(ctx, ids, loan, best.indices[i]);
          if (other.fee < payment.fee) {
            payment = other;
            index = best.indices[i];
          }
        }
      }
      if (payment.fee > limit) return;
      const row = { score: best.score, weight, index, loan, ...payment };
      if (details) {
        row.ids = ids.slice();
        row.parts = score(mask | masks[index], true);
        variants.push(row);
      }
      if (!winner || compare(row, winner) < 0) winner = row;
    }
    walk(0);
    if (details) return { ...winner, variants: variants.filter((v) => v !== winner).sort(compare) };
    return winner;
  }
  // Count the entire distribution, retaining only a bounded number of
  // compact lineup codes. An unusually large group can be paged by replay.
  const buckets = new Map(),
    picked = [],
    base = all.length + 1;
  let total = 0,
    kept = 0,
    found = 0;
  const simple =
    (!fees || own.every((g) => g.ids.every((id) => box[id] === 100))) && !ctx.weighted && !ctx.selectedSkills;
  // On a large pool cache by the 25-bit union. The score is a symmetric
  // function of five counts in 0..5 (at most 252 multisets). Route indices
  // for the visible rows are reconstructed only on demand.
  const scores = simple && own.length >= 36 ? new Uint8Array(1 << 25) : null;
  const slots = new Map(),
    values = [null, null];
  function fast(mask) {
    if (!scores) return routesFor(mask);
    const slot = scores[mask];
    if (slot) return values[slot];
    const n = count(mask);
    let high = -1;
    for (let j = 0; j < paths.length; j++) {
      const path = paths[j];
      if (n + path.size < minimum || maxScores[n + path.size] <= high) break;
      const combined = mask | path.mask;
      if (count(combined) >= minimum) high = Math.max(high, score(combined));
    }
    if (high < threshold) {
      scores[mask] = 1;
      return null;
    }
    if (!slots.has(high)) {
      slots.set(high, values.length);
      values.push({ score: high, weight: 0, fee: 0 });
    }
    scores[mask] = slots.get(high);
    return values[scores[mask]];
  }
  const onePerGroup = 1024;
  function enumerate(callback) {
    if (minimum < 0 || required.includes(-1)) return;
    function visit(k, start, mask, code) {
      if (count(mask) + 2 * (5 - k) + maxOuter < minimum) return;
      if (k === 5) {
        if (required.length && required.some((i) => !picked.includes(i))) return;
        const row = simple ? fast(mask) : evaluate(picked, mask);
        if (row) return callback(row, code);
        return;
      }
      const end = k === 4 ? all.length : own.length - (3 - k);
      for (let i = start; i < end; i++) {
        if (!k) progress(i, end, found);
        if (required.length && required.some((n) => n < i && !picked.slice(0, k).includes(n))) break;
        picked[k] = i;
        if (visit(k + 1, i + 1, mask | all[i].m, code * base + i)) return true;
      }
    }
    visit(0, 0, 0, 0);
  }
  const key = (r) => (simple ? r.score : [r.score, fees ? r.fee : 0, r.weight].join('/'));
  enumerate((r, code) => {
    const id = key(r);
    let b = buckets.get(id);
    if (!b) {
      b = { score: r.score, weight: r.weight || 0, fee: r.fee || 0, count: 0, codes: [] };
      buckets.set(id, b);
    }
    b.count++;
    found++;
    if (kept < 750000 || (b.codes.length < onePerGroup && kept < 1000000)) {
      b.codes.push(code);
      kept++;
    }
  });
  function expand(code) {
    const picks = [];
    let mask = 0;
    for (let i = 4; i >= 0; i--) {
      picks[i] = code % base;
      mask |= all[picks[i]].m;
      code = Math.floor(code / base);
    }
    return evaluate(picks, mask, true);
  }
  const directory = [];
  for (const b of [...buckets.values()].sort(compare)) {
    b.offset = total;
    const value = cheapestFirst ? b.fee : b.score;
    if (directory.at(-1)?.value !== value) directory.push({ value, start: total, count: 0 });
    directory.at(-1).count += b.count;
    total += b.count;
  }
  function page(start, size) {
    const end = Math.min(total, start + size),
      codes = [];
    let missing = 0;
    for (const b of buckets.values()) {
      for (let i = Math.max(start, b.offset); i < Math.min(end, b.offset + b.count); i++) {
        const code = b.codes[i - b.offset];
        if (code == null) missing++;
        else codes[i - start] = code;
      }
      b.seen = 0;
    }
    if (missing)
      enumerate((r, code) => {
        const b = buckets.get(key(r)),
          i = b.offset + b.seen++;
        if (i >= start && i < end && codes[i - start] == null) {
          codes[i - start] = code;
          return --missing === 0;
        }
      });
    return codes.map(expand);
  }
  return { meta: { total, directory, scoreCount: new Set([...buckets.values()].map((b) => b.score)).size }, page };
}
