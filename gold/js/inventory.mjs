export const levels = [75, 80, 85, 90, 95, 100];
export const storageKey = 'shoot300k.gold.v1';
export function inventory(data) {
  const ssr = new Set(data.cards.map((c) => c.id)),
    other = new Set(data.other);
  function numbers(s, tr) {
    const ids = new Set();
    for (const item of s.split(/[,，、]/)) {
      const value = item.trim();
      if (!/^[0-9]+$/.test(value) || !Number.isSafeInteger(+value) || +value <= 0)
        throw Error(value ? tr('input.invalidId', { value }) : tr('input.missing'));
      ids.add(+value);
    }
    return [...ids];
  }
  function parse(top, lower, box = {}, tr = (key) => key) {
    const edited = lower !== undefined;
    const order = top.trim() ? numbers(top, tr) : [];
    const next = {},
      seen = new Map();
    for (const id of order) {
      if (!ssr.has(id) && !other.has(id)) throw Error(tr('input.unknown', { id }));
      next[id] = other.has(id) ? null : edited ? 75 : (box[id] ?? 75);
    }
    for (const group of (lower ?? '').split(/[;；\r\n]/)) {
      if (!group.trim()) continue;
      const parts = group.split(/[:：]/).map((s) => s.trim());
      if (parts.length !== 2 || !levels.map(String).includes(parts[0]))
        throw Error(tr('input.invalidGroup', { group }));
      const level = +parts[0];
      for (const id of numbers(parts[1], tr)) {
        if (!ssr.has(id) || !Object.hasOwn(next, id))
          throw Error(
            other.has(id)
              ? tr('input.notSSR', { id })
              : ssr.has(id)
                ? tr('input.notOwned', { id })
                : tr('input.unknownLevel', { id }),
          );
        if (seen.has(id) && seen.get(id) !== level) throw Error(tr('input.conflict', { id }));
        seen.set(id, level);
        next[id] = level;
      }
    }
    const added = order.filter((i) => !Object.hasOwn(box, i)).length;
    const removed = Object.keys(box).filter((i) => !Object.hasOwn(next, i)).length;
    const changed = order.filter((i) => Object.hasOwn(box, i) && next[i] !== box[i]).length;
    const reset = order.filter((i) => box[i] > 75 && next[i] === 75).length;
    const text =
      tr('input.summary', { added, removed, changed }) + (reset ? tr('input.reset', { reset }) : '');
    return { next, order, edited, text };
  }
  function format(box, order) {
    const groups = [];
    for (const lv of levels.slice(1)) {
      const entries = order.filter((i) => box[i] === lv);
      if (entries.length) groups.push(lv + ':' + entries.join(','));
    }
    return { ids: order.join(','), levels: groups.join(';') };
  }
  return { parse, format };
}
