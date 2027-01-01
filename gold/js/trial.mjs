import { score, sameSilver, silverBase, goldBase } from './rules.mjs';
import { levels } from './inventory.mjs';

export function emptyTrial() {
  return { slots: Array(5).fill(null), friend: true, map: null, person: null, taken: [], recommended: [] };
}

export function planSlots(plan, box, loanLevel) {
  // The fifth slot can also be an owned card. Keep the original order otherwise.
  const ids = plan.ids.filter(id => id !== plan.loan);
  if (plan.loan) ids.push(plan.loan);
  return ids.map(id => ({
    id,
    level: id === plan.loan ? loanLevel : plan.upgrades.includes(id) ? 100 : box[id],
    missed: [],
  }));
}

export function cardTraits(card, level) {
  return {
    gold: level === 100 ? [card.a, card.b] : [card.a],
    silver: card.tags.concat(card.pinkSilver || []),
  };
}

// Keep every source independently selectable. Only different choices in the same EP conflict.
export function rewards(wiki, trial) {
  const map = wiki.maps.find(m => m.id === trial.map);
  const list = [];
  function add(kind, title, reward) {
    const id = String(wiki.traitIds[reward.trait]);
    const choice = reward.choice || 0;
    const group = kind + ':' + title;
    list.push({ kind, title, choice, option: reward.optionJa, id, group, key: group + ':' + choice + ':' + id });
  }
  if (map) for (const trait of map.success) add('success', map.nameJa, { trait });
  for (const [kind, episodes] of [['spot', map?.episodes], ['person', wiki.characters[trial.person]]]) {
    for (const ep of episodes || []) for (const reward of ep.gold) add(kind, ep.titleJa, reward);
  }
  return list;
}

export function toggleReward(taken, list, reward) {
  if (taken.includes(reward.key)) return taken.filter(key => key !== reward.key);
  const conflicts = list.filter(r => r.group === reward.group && r.choice !== reward.choice);
  return [...taken.filter(key => !conflicts.some(r => r.key === key)), reward.key];
}

export function importTrial(plan, path, box, loanLevel, wiki) {
  const trial = emptyTrial();
  trial.friend = !!plan.loan;
  trial.slots = planSlots(plan, box, loanLevel);
  if (path) {
    trial.map = path.locationData.id;
    trial.person = path.person;
    trial.recommended = rewards(wiki, trial).filter(r => r.choice && path.events.some(e =>
      e.kind === r.kind && e.title === r.title && e.choice === r.choice,
    )).map(r => r.key);
  }
  return trial;
}

export function restoreTrial(saved, wiki, byId, box) {
  const trial = emptyTrial();
  if (!Array.isArray(saved?.slots) || saved.slots.length !== 5) return trial;
  trial.friend = saved.friend !== false;
  const owned = new Set();
  trial.slots = saved.slots.map((slot, i) => {
    if (!slot || !byId.has(slot.id) || !levels.includes(slot.level)) return null;
    if (i !== 4 || !trial.friend) {
      if (!Object.hasOwn(box, slot.id) || owned.has(slot.id)) return null;
      owned.add(slot.id);
    }
    return { id: slot.id, level: slot.level, missed: Array.isArray(slot.missed) ? slot.missed : [] };
  });
  if (wiki.maps.some(m => m.id === saved.map)) trial.map = saved.map;
  if (Object.hasOwn(wiki.characters, saved.person)) trial.person = saved.person;
  const list = rewards(wiki, trial);
  for (const r of list) {
    if (Array.isArray(saved.taken) && saved.taken.includes(r.key)) trial.taken = toggleReward(trial.taken, list, r);
    if (Array.isArray(saved.recommended) && saved.recommended.includes(r.key)) trial.recommended.push(r.key);
  }
  return trial;
}

export function makeScorer(data, byId) {
  // The shared gold scorer uses five consecutive bits per color.
  const keys = Object.keys(data.goldTypes).sort((a, b) => data.goldTypes[a][0] - data.goldTypes[b][0]);
  const bits = new Map(keys.map((id, i) => [id, 1 << i]));
  return function calculate(slots, external = []) {
    const gold = new Map(), silver = new Map();
    const add = (counts, id) => counts.set(id, (counts.get(id) || 0) + 1);
    for (const slot of slots) {
      if (!slot) continue;
      const traits = cardTraits(byId.get(slot.id), slot.level);
      for (const id of traits.gold) if (!slot.missed.includes(id)) add(gold, id);
      for (const id of traits.silver) if (!slot.missed.includes(id)) add(silver, id);
    }
    for (const id of external) add(gold, id);
    let mask = 0;
    for (const id of gold.keys()) mask |= bits.get(id) || 0;
    const { same, cross } = score(mask, true);
    const colors = [0, 0, 0, 0, 0];
    for (const id of silver.keys()) {
      const color = data.silver[id]?.[0];
      if (color) colors[color - 1]++;
    }
    const silverSame = colors.reduce((sum, n) => sum + sameSilver[n], 0);
    const baseGold = gold.size * goldBase, baseSilver = silver.size * silverBase;
    return { gold, silver, baseGold, baseSilver, same, cross, silverSame,
      total: baseGold + baseSilver + same + cross + silverSame };
  };
}
