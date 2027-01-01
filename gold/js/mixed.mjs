import { build, groups } from './silver.mjs';
import { score, count, price, owns, MIN_SCORE, silverBase, goldBase, sameSilver, silverCounts } from './rules.mjs';
import { additionalTeams } from './candidates.mjs';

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
  const counts = silverCounts(ctx.data, silver);
  const silverPoints = counts.reduce((sum, n) => sum + sameSilver[n], silverBase * silver.size);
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
    const flat = silverPoints + goldBase * extra;
    results.push({ ids, mask, flat, fee, loan, upgrades, score: flat + score(mask) });
  }
  return results;
}

// All subsets of the same size are counted, including different traits of the
// same color. The largest failing subset determines the "any N" guarantee.
function difficulty(mask, fresh, need) {
  let min = Infinity, any = 1, wins = 0;
  for (let bits = fresh; bits; bits = (bits - 1) & fresh) {
    const size = count(bits);
    if (size > min && size < any) continue;
    if (score(mask | bits) < need) {
      any = Math.max(any, size + 1);
    } else if (size < min) {
      min = size;
      wins = 1;
    } else if (size === min) wins++;
  }
  const n = count(fresh);
  let ways = 1;
  for (let i = 1; i <= min; i++) ways = ways * (n - i + 1) / i;
  return { any, min, wins, ways };
}

export function compareDifficulty(a, b) {
  return a.any - b.any || a.min - b.min || b.wins * a.ways - a.wins * b.ways;
}

export function routeEvaluator(ctx) {
  const cache = new Map(), profiles = new Map();
  // Swapping two colors in both the deck and its rewards preserves every
  // bonus. Reuse subset counts even when searching across all maps.
  const digits = new Uint8Array(5);
  function profileKey(mask, fresh, need) {
    for (let i = 0; i < 5; i++, mask >>>= 5, fresh >>>= 5) {
      const pair = count(mask & 31) * 6 + count(fresh & 31);
      let j = i;
      while (j && digits[j - 1] > pair) {
        digits[j] = digits[j - 1];
        j--;
      }
      digits[j] = pair;
    }
    let key = Math.ceil(need / 500);
    for (let i = 0; i < 5; i++) key = key * 36 + digits[i];
    return key;
  }
  const paths = [...new Map(ctx.masks.map((mask, i) => [mask, i]).reverse())]
    .map(([mask, index]) => ({ mask, index }))
    .sort((a, b) => a.index - b.index);
  const { min = 0, any = 0 } = ctx.traitLimits || {};
  return function evaluate({ mask, flat }) {
    // The whole silver score and pink gold fit in 12 bits in units of 100.
    const key = mask * 4096 + flat / 100;
    if (cache.has(key)) return cache.get(key);
    const need = ctx.target - flat;
    if (score(mask) >= need) return null;
    let top = null;
    for (const path of paths) {
      const potential = score(mask | path.mask);
      if (potential < need) continue;
      const fresh = path.mask & ~mask;
      // Only reachable scores are cached, in multiples of 500 points.
      const profile = profileKey(mask, fresh, need);
      let rank = profiles.get(profile);
      if (!rank) {
        rank = difficulty(mask, fresh, need);
        if (profiles.size < 200000) profiles.set(profile, rank);
      }
      if ((min || any) && rank.min > min && rank.any > any) continue;
      if (top && (compareDifficulty(rank, top) || top.potential - potential) >= 0) continue;
      top = { ...rank, potential, index: path.index };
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
  let min = Infinity, any = 1, example = [];
  for (let k = 1; k < 1 << fresh.length; k++) {
    const size = count(k);
    if (size > 2 && size >= min && size < any) continue;
    let m = mask;
    for (let j = 0; j < fresh.length; j++) if (k & (1 << j)) m |= ctx.bits[fresh[j]];
    if (flat + score(m) < ctx.target) {
      any = Math.max(any, size + 1);
      continue;
    }
    if (size < min) {
      min = size;
      example = size > 2 ? fresh.filter((_, i) => k & (1 << i)).map(label) : [];
    }
    if (size <= 2) {
      const tags = fresh.filter((_, i) => k & (1 << i));
      if (size === 1) singles.push(label(tags[0]));
      else if (tags.every((t) => flat + score(mask | ctx.bits[t]) < ctx.target)) pairs.push(tags.map(label));
    }
  }
  return { fresh: fresh.map(label), min, any, singles, pairs, example };
}

export function compareMixed(sort, external = false) {
  return (a, b) => {
    const coverage = external ? compareDifficulty(a, b) : 0;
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
  if (ctx.minScore < MIN_SCORE) throw new RangeError('Unsupported card score floor');
  function consider(ids) {
    if (must.length && !must.every(id => ids.includes(id))) return;
    const value = weight(ids);
    if (value === null) return;
    let best = null, alternative = null, eligible = false;
    const options = plans(ctx, ids);
    for (const p of options) {
      if (p.score < ctx.minScore) continue;
      if (p.score >= ctx.target) minimum = Math.min(minimum, p.fee);
      if (p.fee > limit) continue;
      eligible = true;
      p.weight = value;
      if (p.score >= ctx.target) {
        if (!best || normalOrder(p, best) < 0) best = p;
      } else if (!closest || p.score > closest.score ||
        (p.score === closest.score && normalOrder(p, closest) < 0)) closest = p;
    }
    if (!eligible) return;
    matched++;
    if (best) direct.push(best);
    for (const p of options) {
      if (p.score < ctx.minScore || p.fee > limit || p.score >= ctx.target || (best && p.fee >= best.fee)) continue;
      const route = evaluate(p);
      if (!route) continue;
      Object.assign(p, route);
      if (!alternative || externalOrder(p, alternative) < 0) alternative = p;
    }
    if (alternative) external.push(alternative);
  }
  for (let n = 0; n < rows.length; n++) {
    if (n % 64 === 0) progress(n, rows.length + 1, direct.length);
    const { q, a } = rows[n];
    for (const id of a) consider([...q, id]);
  }
  progress(rows.length, rows.length + 1, direct.length);
  additionalTeams(ctx, owned, consider);
  direct.sort(normalOrder);
  external.sort(externalOrder);
  const meta = {
    total: direct.length,
    external: external.length,
    minimum,
    matched,
    closest: direct.length ? null : closest,
  };
  let shown = { direct, external };
  return {
    meta,
    // Reuse the sorted plans when narrowing results, without rerunning the search.
    filter(floor, needed) {
      shown = {
        direct: direct.filter(p => p.score >= floor),
        external: external.filter(p => p.score >= floor &&
          (!needed || Math.min(p.min, 3) === needed)),
      };
      meta.total = shown.direct.length;
      meta.external = shown.external.length;
    },
    page(start, size, section = 'direct') {
      return shown[section].slice(start, start + size);
    },
  };
}
