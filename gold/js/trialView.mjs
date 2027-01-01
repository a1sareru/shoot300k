import { levels } from './inventory.mjs';
import { cardTraits, importTrial, planSlots, restoreTrial, makeScorer, rewards, toggleReward } from './trial.mjs';

const storageKey = 'shoot300k.gold.trial.v1';

export function createTrialView({ host, data, byId, box, tr, part, caption, localName, matches, searchTerm, available, labels }) {
  const { wiki } = data;
  const calculate = makeScorer(data, byId);
  let trial, failed = false;
  try {
    trial = JSON.parse(localStorage.getItem(storageKey));
  } catch {
    failed = true;
  }
  const format = n => n.toLocaleString('en-US');
  const points = n => tr('score.value', { score: format(n) });
  const trait = id => data.goldTypes[id] || data.silver[id] || [6, data.specialNames[id] || '#' + id];
  function button(text, click, cls = '') {
    const el = part('button', cls, text);
    el.onclick = click;
    return el;
  }
  function checkbox(text, checked, change, cls = '') {
    const label = part('label', cls);
    const input = part('input', '');
    input.type = 'checkbox';
    input.checked = checked;
    input.onchange = () => change(input.checked);
    label.append(input, text);
    return label;
  }
  function save() {
    try {
      localStorage.setItem(storageKey, JSON.stringify(trial));
      failed = false;
    } catch {
      failed = true;
    }
    const warning = host.querySelector('.trial-warning');
    if (warning) warning.hidden = !failed;
  }
  function chip(id, checked, change) {
    const [color, name] = trait(id);
    const cls = 'trial-tag tone' + color;
    const el = change ? checkbox(name, checked, change, cls) : part('span', cls, name);
    el.lang = 'ja';
    el.dataset.trait = id;
    return el;
  }
  function updateScore() {
    const list = rewards(wiki, trial);
    const external = list.filter(r => trial.taken.includes(r.key)).map(r => r.id);
    const result = calculate(trial.slots, external);
    host.querySelector('.trial-total output').textContent = points(result.total);
    for (const tag of host.querySelectorAll('label.trial-tag')) {
      const id = tag.dataset.trait;
      const count = result.gold.get(id) || result.silver.get(id) || 0;
      const duplicate = count > Number(tag.firstChild.checked);
      tag.classList.toggle('duplicate', duplicate);
      tag.title = duplicate ? tr('trial.duplicate') : '';
      if (duplicate) tag.firstChild.setAttribute('aria-description', tag.title);
      else tag.firstChild.removeAttribute('aria-description');
    }
    const panel = host.querySelector('.trial-breakdown');
    const table = part('table', '');
    function row(values, type) {
      const line = table.insertRow();
      for (const value of values) line.append(part(type, '', value));
    }
    row(['', tr('trial.base'), tr('trial.same'), tr('trial.cross')], 'th');
    const { baseGold, baseSilver, same, cross, silverSame } = result;
    row([tr('score.gold'), format(baseGold), format(same), format(cross)], 'td');
    row([tr('score.silver'), format(baseSilver), format(silverSame), '—'], 'td');
    panel.replaceChildren(table);
    for (const [kind, counts] of [[tr('score.gold'), result.gold], [tr('score.silver'), result.silver]]) {
      const tags = part('div', 'trial-tags');
      const sorted = [...counts.keys()].sort((a, b) => trait(a)[0] - trait(b)[0]);
      for (const id of sorted) tags.append(chip(id));
      panel.append(part('h3', '', kind + ' · ' + counts.size), tags);
    }
    panel.append(part('p', 'hint', tr('score.unique')));
  }
  function changeSlot(index, slot) {
    trial.slots[index] = slot;
    render();
    save();
    host.querySelectorAll('.trial-pick')[index].focus({ preventScroll: true });
  }
  function chooseCard(index) {
    const friend = index === 4 && trial.friend;
    const dialog = part('dialog', 'trial-dialog');
    const bar = part('div', 'bar');
    const title = friend ? tr('loan.label') : tr('trial.owned');
    dialog.setAttribute('aria-label', title);
    bar.append(part('h3', '', title));
    if (trial.slots[index]) bar.append(button(tr('trial.remove'), () => {
      dialog.close();
      changeSlot(index, null);
    }, 'trial-remove'));
    bar.append(button(tr('nav.close'), () => dialog.close()));
    const input = part('input', 'trial-search');
    input.type = 'search';
    input.placeholder = tr('trial.search');
    input.setAttribute('aria-label', input.placeholder);
    const list = part('div', 'trial-list');
    function paint() {
      const term = searchTerm(input.value);
      const fragment = document.createDocumentFragment();
      for (const card of byId.values()) {
        const { id } = card;
        if (!friend && (!Object.hasOwn(box(), id) || trial.slots.some((s, i) =>
          i !== index && !(i === 4 && trial.friend) && s?.id === id))) continue;
        if (!matches(card, term)) continue;
        const level = friend ? trial.slots[index]?.level ?? 100 : box()[id];
        const item = button('', () => {
          dialog.close();
          changeSlot(index, { id, level, missed: [] });
        });
        const img = part('img', '');
        img.loading = 'lazy';
        img.alt = '';
        img.src = card.image;
        item.dataset.card = id;
        const name = part('span', '', caption(card));
        name.append(part('small', '', '#' + id + '　Lv.' + level));
        item.append(img, name);
        fragment.append(item);
      }
      list.replaceChildren(fragment);
      list.scrollTop = 0;
      if (!list.children.length) list.textContent = !friend && !Object.keys(box()).length ? tr('picker.noCards') : tr('picker.empty');
    }
    input.oninput = paint;
    dialog.append(bar, input, list);
    dialog.onclose = () => dialog.remove();
    host.append(dialog);
    paint();
    dialog.showModal();
    input.focus();
  }
  function slotRow(slot, i) {
    const row = part('div', 'trial-slot');
    row.style.setProperty('--slot', i + 1);
    const friend = i === 4 && trial.friend;
    const name = (friend ? tr('loan.label') : tr('trial.owned')) + ' ' + (i + 1);
    const pick = button('', () => chooseCard(i), 'trial-pick');
    row.append(pick);
    if (!slot) {
      pick.append('＋', part('span', '', name));
      pick.setAttribute('aria-label', name);
      return row;
    }
    const card = byId.get(slot.id);
    const pic = part('img', '');
    pic.src = card.image;
    pic.alt = '';
    pick.setAttribute('aria-label', name + ' ' + caption(card));
    pick.title = caption(card);
    const label = part('span', '', caption(card));
    label.append(part('small', '', name + ' · #' + slot.id));
    pick.append(pic, label);
    const select = part('select', '');
    select.setAttribute('aria-label', name + ' Lv.');
    for (const n of levels) select.add(new Option('Lv.' + n, n));
    select.value = slot.level;
    select.onchange = () => {
      slot.level = Number(select.value);
      render();
      save();
      host.querySelectorAll('.trial-slot')[i].querySelector('select').focus({ preventScroll: true });
    };
    const clear = button('×', () => changeSlot(i, null), 'trial-clear');
    clear.setAttribute('aria-label', tr('trial.remove') + ' ' + caption(card));
    const traits = cardTraits(card, slot.level);
    const tags = part('div', 'trial-card-tags');
    for (const [kind, ids] of [[tr('score.gold'), traits.gold], [tr('score.silver'), traits.silver]]) {
      const line = part('div', 'trial-tags');
      line.append(part('small', '', kind));
      for (const id of ids) line.append(chip(id, !slot.missed.includes(id), checked => {
        slot.missed = checked ? slot.missed.filter(t => t !== id) : [...slot.missed, id];
        updateScore();
        save();
      }));
      if (ids === traits.gold && slot.level < 100 && trial.slots.some(s => s?.level === 100)) {
        const locked = part('span', 'trial-locked', 'Lv.100');
        locked.title = tr('trait.locked');
        locked.setAttribute('aria-label', locked.title);
        line.append(locked);
      }
      tags.append(line);
    }
    row.append(select, tags, clear);
    return row;
  }
  function routeChoice(key, title, values, label) {
    const details = part('details', 'trial-choice');
    const summary = part('summary', '');
    summary.append(part('span', '', title), trial[key] ? label(trial[key]) : tr('trial.none'));
    details.append(summary);
    const grid = part('div', 'trial-grid');
    for (const value of values) {
      const option = checkbox(label(value), trial[key] === value, checked => {
        const keep = rewards(wiki, trial).filter(r => (r.kind === 'person') !== (key === 'person'));
        for (const field of ['taken', 'recommended']) trial[field] = trial[field].filter(k => keep.some(r => r.key === k));
        trial[key] = checked ? value : null;
        render();
        save();
        host.querySelector('[data-route="' + key + '"]').closest('details').querySelector('summary').focus({ preventScroll: true });
      });
      option.dataset.route = key;
      option.dataset.value = value;
      grid.append(option);
    }
    details.append(grid);
    return details;
  }
  function training(notes) {
    const section = part('div', 'trial-training');
    const list = rewards(wiki, trial);
    const bar = part('div', 'bar');
    bar.append(part('h3', '', tr('source.label')), button(tr('trial.clear'), () => {
      trial.taken = [];
      render();
      save();
    }));
    section.append(bar, part('p', 'hint', tr('trial.training')));
    const names = { success: tr('source.success'), spot: tr('source.spot'), person: tr('source.person') };
    const groups = new Map();
    const sources = new Map();
    for (const reward of list) {
      const { kind, title, option, group, key, id } = reward;
      if (!groups.has(group)) {
        const line = part('div', 'trial-ep');
        line.append(part('span', 'trial-source', names[kind]), part('b', '', title));
        const options = part('div', 'trial-options');
        line.append(options);
        groups.set(group, options);
        if (!sources.has(kind)) {
          const source = part('div', 'trial-source-row');
          source.append(part('span', 'trial-short', names[kind]));
          sources.set(kind, source);
          section.append(source);
        }
        sources.get(kind).append(line);
      }
      const choice = part('div', 'trial-reward');
      const tag = chip(id, trial.taken.includes(key), () => {
        trial.taken = toggleReward(trial.taken, list, reward);
        for (const el of groups.get(group).querySelectorAll('label')) {
          el.firstChild.checked = trial.taken.includes(el.dataset.reward);
        }
        updateScore();
        save();
      });
      tag.dataset.reward = key;
      choice.append(tag);
      if (option) {
        const text = part('span', '', option);
        text.lang = 'ja';
        text.onclick = () => tag.firstChild.click();
        tag.firstChild.setAttribute('aria-label', option + ' → ' + trait(id)[1]);
        choice.append(text);
      }
      const recommended = trial.recommended.includes(key);
      if (recommended) choice.append(part('small', 'trial-recommended', tr('trial.recommend')));
      if (kind !== 'success') {
        const note = part('div', 'trial-note');
        note.append(part('span', 'trial-source', names[kind]), chip(id), part('span', '', title + (option ? ' → ' + option : '')));
        if (recommended) note.append(part('small', 'trial-recommended', tr('trial.recommend')));
        notes.append(note);
      }
      groups.get(group).append(choice);
    }
    return section;
  }
  function render() {
    trial = restoreTrial(trial, wiki, byId, box());
    const main = part('div', 'trial-main');
    const choices = part('div', 'trial-choices');
    choices.append(routeChoice('map', tr('choice.map'), available.map, labels.map),
      routeChoice('person', tr('choice.person'), available.people, localName));
    const bar = part('div', 'bar');
    bar.append(part('h3', '', tr('trial.team')), checkbox(tr('trial.friend'), trial.friend, checked => {
      trial.friend = checked;
      changeSlot(4, null);
    }, 'trial-friend'));
    const warning = part('p', 'trial-warning', tr('trial.warning'));
    warning.hidden = !failed;
    const deck = part('div', 'trial-deck');
    deck.append(...trial.slots.map(slotRow));
    if (trial.slots.some(Boolean)) {
      deck.append(part('h4', 'trial-kind trial-gold', tr('score.gold')),
        part('h4', 'trial-kind trial-silver', tr('score.silver')));
    }
    const notes = part('div', 'trial-notes');
    const sources = training(notes);
    notes.append(part('p', 'hint', tr('trial.mobileTip')), part('p', 'hint', tr('trial.training')));
    main.append(choices, warning, bar, part('p', 'hint', tr('trial.tip')), deck, sources);
    const aside = part('aside', 'trial-report');
    const total = part('div', 'trial-total', tr('trial.total'));
    const output = part('output', '');
    output.setAttribute('aria-live', 'polite');
    total.append(output);
    aside.append(total, part('div', 'trial-breakdown'));
    host.replaceChildren(main, aside, notes);
    updateScore();
  }
  host.addEventListener('click', e => e.stopPropagation());
  return {
    render,
    load(plan, path, loanLevel) {
      trial = importTrial(plan, path, box(), loanLevel, wiki);
      save();
    },
    cardScore(plan, loanLevel) {
      return points(calculate(planSlots(plan, box(), loanLevel)).total);
    },
  };
}
