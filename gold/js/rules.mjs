export const MIN_SCORE = 300000;
export const TARGET = 350000;
export const defaultActors = [
  'Arthur',
  'Cain',
  'Snow',
  'White',
  'Mithra',
  'Bradley',
  'Faust',
  'Heathcliff',
  'Nero',
  'Shylock',
  'Murr',
  'Chloe',
];
export const preset = {
  '体力-1': 4,
  '特性-2': 5,
  '特性-3': 3,
  '特性-4': 2,
  '事件发生率-1': 4,
  '事件发生率-2': 4,
  '事件发生率-3': 5,
  '成功率-1': 5,
};
export const isGold = (data, c) => !!(data.goldTypes[c.a] && data.goldTypes[c.b]);
export const owns = (box, id) => Object.hasOwn(box, id);
export const price = (box, id) => (100 - box[id]) / 5;
export function count(x) {
  x -= (x >>> 1) & 0x55555555;
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

// One branch per episode, not one branch per reward. Preserve the original
// position of an option even if a non-gold option is omitted from the index.
export function routes(wiki, maps = [2], people = defaultActors) {
  const result = [];
  for (const locationData of wiki.maps) {
    if (locationData.id > 21 || (maps.length && !maps.includes(locationData.id))) continue;
    for (const [person, episodes] of Object.entries(wiki.characters)) {
      if (people.length && !people.includes(person)) continue;
      let paths = [[]];
      for (const [kind, eps] of [
        ['spot', locationData.episodes],
        ['person', episodes],
      ]) {
        for (const ep of eps) {
          const choices = new Map();
          for (const g of ep.gold) {
            const index = g.choice || 0;
            if (!choices.has(index)) choices.set(index, []);
            choices.get(index).push({ ...g, title: ep.titleJa, kind });
          }
          paths = paths.flatMap((p) => Array.from(choices.values(), (items) => p.concat(items)));
        }
      }
      for (const events of paths) {
        const target = events.find((e) => e.kind === 'person' && e.choice)?.trait;
        const tags = [
          ...new Set(
            [...locationData.success, ...events.map((e) => e.trait)].map((t) => String(wiki.traitIds[t])),
          ),
        ];
        result.push({ locationData, person, target, tags, events });
      }
    }
  }
  return result;
}

export function createContext(data, opts = {}) {
  const {
    box = {},
    loanLevel = 100,
    allowLoan = true,
    filter = {},
    limit = Infinity,
    sort = 'fees',
    threshold = 850000,
    target = TARGET,
    minScore = MIN_SCORE,
    must = [],
    fees = false,
    rank = 'score',
  } = opts;
  const paths = routes(data.wiki, opts.maps, opts.people);
  const goldKeys = Object.keys(data.goldTypes).sort((a, b) => data.goldTypes[a][0] - data.goldTypes[b][0]);
  const bits = Object.fromEntries(goldKeys.map((k, i) => [k, 1 << i]));
  const masks = paths.map((p) => p.tags.reduce((m, t) => m | bits[t], 0));
  const skillKeys = [...new Set(data.cards.flatMap((c) => c.skills.map((s) => s[0])))];
  const mask = (list) => Array.from(list || []).reduce((m, k) => m | (1 << skillKeys.indexOf(k)), 0);
  const all = filter.enabled?.all === false ? 0 : mask(filter.all);
  const some = filter.enabled?.some === false ? 0 : mask(filter.some);
  const cards = data.cards.map((c) => ({
    ...c,
    gold: isGold(data, c),
    first: bits[c.a] || 0,
    last: bits[c.b] || 0,
    skillsMask: mask(c.skills.map((s) => s[0])),
    weight: filter.weighted ? c.skills.reduce((v, [key]) => v + (filter.weight?.[key] || 0), 0) : 0,
  }));
  const byId = Object.fromEntries(cards.map((c) => [c.id, c]));
  function weight(ids) {
    let combined = 0,
      value = 0;
    for (const id of ids) {
      combined |= byId[id].skillsMask;
      value += byId[id].weight;
    }
    if ((combined & all) !== all || (some && !(combined & some))) return null;
    return value;
  }
  return {
    data,
    cards,
    byId,
    box,
    traitLimits: opts.traitLimits,
    paths,
    masks,
    bits,
    goldKeys,
    weight,
    selectedSkills: all | some,
    weighted: !!filter.weighted,
    loanLevel,
    allowLoan,
    limit,
    sort,
    threshold,
    target,
    minScore,
    must,
    fees,
    rank,
  };
}

const sizes = Array.from({ length: 32 }, (_, i) => count(i));
// table_250 gives a reward per subset, not a total for the entire color.
// Precompute the cumulative score once so the solver and help use the same values.
function cumulative(rewards) {
  return rewards.map((_, n) => {
    let ways = 1,
      total = 0;
    for (let k = 1; k <= n; k++) {
      ways = (ways * (n - k + 1)) / k;
      total += ways * rewards[k];
    }
    return total;
  });
}
export const goldGroups = [0, 0, 0, 1500, 3000, 7500];
export const silverGroups = [0, 0, 0, 1000, 1500, 2000, 2500, 3000];
export const sameGold = cumulative(goldGroups),
  sameSilver = cumulative(silverGroups);
export const silverBase = 600,
  goldBase = 1000,
  crossBonus = 2000;
// Sets and Maps both supply unique trait IDs. Pink silver only adds base points.
export function silverCounts(data, silver) {
  const colors = [0, 0, 0, 0, 0];
  for (const id of silver.keys()) {
    const color = data.silver[id]?.[0];
    if (color) colors[color - 1]++;
  }
  return colors;
}

export function score(mask, detail = false) {
  let tags = 0,
    pairs = 0,
    cross = 0,
    same = 0;
  for (let i = 0; i < 5; i++) {
    const n = sizes[mask & 31];
    mask >>>= 5;
    cross += pairs * n;
    pairs += tags * n;
    tags += n;
    same += sameGold[n];
  }
  const base = tags * goldBase,
    total = base + cross * crossBonus + same;
  return detail ? { base, cross: cross * crossBonus, same, total } : total;
}
