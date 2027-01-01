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
  function parse(top, lower, box = {}, tr = (key) => key, remembered = {}) {
    const edited = lower !== undefined;
    const order = top.trim() ? numbers(top, tr) : [];
    const next = {},
      seen = new Map();
    for (const id of order) {
      if (!ssr.has(id) && !other.has(id)) throw Error(tr('input.unknown', { id }));
      next[id] = other.has(id) ? null : edited ? 75 : (box[id] ?? remembered[id] ?? 75);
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
      tr('input.summary', { added, removed, changed }) +
      (reset ? tr('input.reset', { reset }) : '') +
      (removed ? tr('input.replace') : '');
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

// Classic and Gold share only the collection. Solver options and trial inputs stay local.
export const collectionKey = 'shoot300k.collection.v1';

export function splitBackup(text) {
  const value = text.trim();
  const match = /^ID:[ \t]*(.+)\r?\nLv:\s*([\s\S]+)$/i.exec(value)
    || /^([\d,，、 \t]+)\|([^|]*)$/.exec(value);
  return match && { ids: match[1].trim(), levels: match[2] === '-' ? '' : match[2].trim() };
}

export function collection(io, storage) {
  let previous;
  const levelsForHistory = new Set(levels.slice(1));
  // Keep levels for removed cards locally, outside the active export and solver.
  let remembered = {};
  function read() {
    const raw = storage.getItem(collectionKey);
    if (raw !== null) {
      const { ids, levels, history } = JSON.parse(raw);
      if (typeof ids !== 'string' || typeof levels !== 'string') throw Error('Invalid collection');
      const current = io.parse(ids, levels);
      remembered = {};
      for (const [id, level] of Object.entries(history || {})) {
        if (levelsForHistory.has(level)) remembered[id] = level;
      }
      previous = raw;
      return current;
    }
    const old = JSON.parse(storage.getItem(storageKey) || 'null');
    if (old && (typeof old.ids !== 'string' || typeof old.levels !== 'string'))
      throw Error('Invalid Gold inventory');
    const gold = old ? io.parse(old.ids, old.levels) : io.parse('');
    const classic = storage.getItem('shoot300k.initialCards') ?? storage.getItem('cardInput') ?? storage.getItem('prophecyCardInput') ?? '';
    let extra = [];
    try {
      extra = io.parse(classic).order;
    } catch {
      // A partial calculator draft is not an inventory.
    }
    const order = [...new Set([...gold.order, ...extra])];
    const merged = io.parse(order.join(','), undefined, gold.next);
    previous = null;
    write(merged.next, order);
    return merged;
  }
  function write(box, order) {
    if (storage.getItem(collectionKey) !== previous) throw Error('Collection changed');
    const history = { ...remembered };
    for (const id of order) {
      if (box[id] > 75) history[id] = box[id];
      else delete history[id];
    }
    const raw = JSON.stringify({ ...io.format(box, order), history });
    if (raw !== previous) storage.setItem(collectionKey, raw);
    remembered = history;
    previous = raw;
  }
  return { read, write, levels: () => remembered };
}
