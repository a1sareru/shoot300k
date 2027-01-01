import { build, groups } from './silver.mjs';
import { score, count, price, owns, TARGET, silverBase, goldBase, sameSilver } from './rules.mjs';
const fullSilverBonus = 2 * sameSilver[7];

// Every distinct Lv.100 trait needs at most one upgrade. For five owned
// cards, borrowing the most expensive selected upgrade is always optimal.
export function plans(ctx, ids, fixedLoan = undefined) {
  const { box, byId, loanLevel, allowLoan } = ctx;
  const missing = ids.filter((i) => !owns(box, i));
  if (missing.length > 1 || (!allowLoan && missing.length)) return [];
  const forced = fixedLoan === undefined ? missing[0] : fixedLoan;
  const silver = new Set(),
    pink = new Set(),
    options = new Map();
  let base = 0;
  function include(bit, tag) {
    if (bit) base |= bit;
    else pink.add(tag);
  }
  for (const id of ids) {
    const c = byId[id];
    for (const t of c.tags) silver.add(t);
    if (c.pinkSilver) for (const t of c.pinkSilver) silver.add(t);
    include(c.first, c.a);
    if ((id === forced ? loanLevel : box[id]) === 100) include(c.last, c.b);
  }
  for (const id of ids) {
    const c = byId[id];
    if (id === forced || base & c.last || pink.has(c.b)) continue;
    const prev = options.get(c.b);
    if (!prev || box[id] > box[prev]) options.set(c.b, id);
  }
  const choices = [...options.values()].sort((a, b) => box[a] - box[b]);
  const results = [],
    canSwap = allowLoan && loanLevel === 100 && !forced && fixedLoan === undefined;
  for (let subset = 0; subset < 1 << choices.length; subset++) {
    let mask = base,
      fee = 0,
      loan = forced || null,
      extra = pink.size;
    const upgrades = [];
    for (let k = 0; k < choices.length; k++)
      if (subset & (1 << k)) {
        const id = choices[k],
          bit = byId[id].last;
        if (bit) mask |= bit;
        else extra++;
        if (canSwap && !loan) loan = id;
        else {
          upgrades.push(id);
          fee += price(box, id);
        }
      }
    const flat = fullSilverBonus + silverBase * silver.size + goldBase * extra;
    results.push({ ids, mask, flat, fee, loan, upgrades, score: flat + score(mask) });
  }
  return results;
}

// Only new traits count. For one or two traits we can reuse the route
// ranking counts, which include pairs of a winning single and a duplicate.
function accepts(ctx, plan, path, singles, pairs) {
  const limits = ctx.traitLimits;
  if (!limits || (!limits.min && !limits.any)) return true;
  if (limits.min && (singles || (limits.min >= 2 && pairs))) return true;
  const remaining = path.mask & ~plan.mask;
  const fresh = count(remaining);
  const freshPairs = pairs - singles * (path.bits.length - fresh);
  if (limits.any && singles === fresh) return true;
  if (limits.any >= 2 && freshPairs === (fresh * (fresh - 1)) / 2) return true;
  // Scores only increase with new traits. At each larger cap, test just
  // that subset size and stop at the first win (min) or failure (any).
  if (limits.min >= fresh || limits.any >= fresh) return true;
  function hasSubset(size, winning) {
    for (let bits = remaining; bits; bits = (bits - 1) & remaining) {
      if (count(bits) !== size) continue;
      if ((plan.flat + score(plan.mask | bits) >= TARGET) === winning) return true;
    }
    return false;
  }
  return (limits.min > 2 && hasSubset(limits.min, true)) ||
    (limits.any > 2 && !hasSubset(limits.any, false));
}

export function routeEvaluator(ctx) {
  const cache = new Map();
  const distinct = [...new Map(ctx.masks.map((mask, i) => [mask, i]).reverse())]
    .map(([mask, i]) => ({
      mask,
      i,
      bits: ctx.paths[i].tags.map((tag) => ctx.bits[tag]),
    }))
    .sort((a, b) => a.i - b.i);
  const union = distinct.reduce((m, p) => m | p.mask, 0);
  const bitList = Object.values(ctx.bits).filter((b) => union & b);
  // Cache against the distinct normal gold and base score, independent
  // of the order of cards, which pink traits they have, and upgrade costs.
  return function evaluate(plan) {
    const { mask, flat } = plan;
    const key = mask * 1024 + (flat - fullSilverBonus) / 100;
    if (cache.has(key)) return cache.get(key);
    const need = TARGET - flat;
    let singlesMask = 0,
      top = null;
    const partners = new Int32Array(25).fill(-1);
    for (const bit of bitList) if (score(mask | bit) >= need) singlesMask |= bit;
    for (const path of distinct) {
      const singles = count(singlesMask & path.mask);
      if (top && singles < top.singles) continue;
      const potential = score(mask | path.mask);
      if (potential < need) continue;
      let pairs = 0;
      for (const bit of path.bits) {
        const i = 31 - Math.clz32(bit);
        if (partners[i] === -1) {
          let m = 0;
          for (const b of bitList) if (b > bit && score(mask | bit | b) >= need) m |= b;
          partners[i] = m;
        }
        pairs += count(partners[i] & path.mask);
      }
      if (
        !top ||
        singles > top.singles ||
        pairs > top.pairs ||
        (pairs === top.pairs && potential > top.potential)
      ) {
        if (!accepts(ctx, plan, path, singles, pairs)) continue;
        top = { singles, pairs, potential, index: path.i, count: path.bits.length };
      }
    }
    if (cache.size < 200000) cache.set(key, top);
    return top;
  };
}

// Enumerate the failing subsets, not just the cheapest winning one.
// Every subset larger than the largest failure is guaranteed to work.
export function externalDetails(ctx, plan) {
  const { mask, flat, index } = plan;
  const path = ctx.paths[index];
  const fresh = path.tags.filter((t) => !(ctx.bits[t] & mask));
  const label = (t) => ctx.data.goldTypes[t][1];
  const singles = [],
    pairs = [];
  let min = Infinity, any = 1;
  for (let k = 1; k < 1 << fresh.length; k++) {
    const size = count(k);
    if (size > 2 && size >= min && size < any) continue;
    let m = mask;
    for (let j = 0; j < fresh.length; j++) if (k & (1 << j)) m |= ctx.bits[fresh[j]];
    if (flat + score(m) < TARGET) {
      any = Math.max(any, size + 1);
      continue;
    }
    min = Math.min(min, size);
    if (size <= 2) {
      const tags = fresh.filter((_, i) => k & (1 << i));
      if (size === 1) singles.push(label(tags[0]));
      else if (tags.every((t) => flat + score(mask | ctx.bits[t]) < TARGET)) pairs.push(tags.map(label));
    }
  }
  return { fresh: fresh.map(label), min, any, singles, pairs };
}

export function compareMixed(sort, external = false) {
  return (a, b) => {
    const coverage = external ? b.singles - a.singles || b.pairs - a.pairs : 0;
    const preference =
      sort === 'skill' ? b.weight - a.weight || a.fee - b.fee : a.fee - b.fee || b.weight - a.weight;
    return coverage || preference || Number(!!a.loan) - Number(!!b.loan);
  };
}

export function mixed(ctx, progress = () => {}) {
  const { box, cards, allowLoan, sort, limit, weight, must } = ctx;
  const owned = new Set(cards.filter((c) => owns(box, c.id)).map((c) => c.id));
  const rows = groups(build(cards, ctx.data.silver), owned, allowLoan ? 4 : 5);
  const evaluate = routeEvaluator(ctx);
  const direct = [],
    external = [];
  let minimum = Infinity,
    closest = null,
    matched = 0;
  const normalOrder = compareMixed(sort),
    externalOrder = compareMixed(sort, true);
  for (let n = 0; n < rows.length; n++) {
    if (n % 64 === 0) progress(n, rows.length, direct.length);
    const { q, a, c } = rows[n];
    for (const id of a) {
      if (must.length && !must.every((card) => card === id || q.includes(card))) continue;
      const ids = [...q, id],
        value = weight(ids);
      if (value === null) continue;
      matched++;
      let best = null,
        alternative = null;
      const options = plans(ctx, ids);
      for (const p of options) {
        if (p.score >= TARGET) minimum = Math.min(minimum, p.fee);
        if (p.fee > limit) continue;
        p.weight = value;
        p.colors = c;
        if (p.score >= TARGET) {
          if (!best || normalOrder(p, best) < 0) best = p;
        } else if (
          !closest ||
          p.score > closest.score ||
          (p.score === closest.score && normalOrder(p, closest) < 0)
        )
          closest = p;
      }
      if (best) direct.push(best);
      for (const p of options) {
        if (p.fee > limit || p.score >= TARGET || (best && p.fee >= best.fee)) continue;
        const route = evaluate(p);
        if (!route) continue;
        Object.assign(p, route);
        if (!alternative || externalOrder(p, alternative) < 0) alternative = p;
      }
      if (alternative) external.push(alternative);
    }
  }
  direct.sort(normalOrder);
  external.sort(externalOrder);
  return {
    meta: {
      total: direct.length,
      external: external.length,
      minimum,
      matched,
      closest: direct.length ? null : closest,
    },
    page(start, size, section = 'direct') {
      return (section === 'external' ? external : direct).slice(start, start + size);
    },
  };
}
