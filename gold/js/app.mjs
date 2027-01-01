import { createTrialView } from './trialView.mjs';
import { plannerData } from './cards.mjs';
import { translate } from './i18n.mjs';
import { levels as nums, inventory, storageKey, collection, collectionKey, splitBackup } from './inventory.mjs';
import {
  createContext,
  defaultActors,
  routes,
  isGold,
  preset,
  MIN_SCORE,
  TARGET,
  silverCounts,
  sameSilver,
  sameGold,
  goldGroups,
  silverGroups,
  goldBase,
  silverBase,
  crossBonus,
} from './rules.mjs';
import { cost } from './golden.mjs';
import { plans, routeEvaluator, externalDetails, compareMixed } from './mixed.mjs';

async function load(name) {
  const res = await fetch(new URL('../' + name + '?v=dev', import.meta.url), { cache: 'no-cache' });
  if (!res.ok) throw Error(res.statusText);
  return res.json();
}
const loading = document.getElementById('loading');
Promise.all([load('../public/data/card_index.json').then(plannerData), load('skills.json'), load('lang/zh.json'), load('lang/ja.json')])
  .then(([data, meta, zh, ja]) => start(data, meta, { zh, ja }))
  .catch((error) => {
    console.error(error);
  loading.removeAttribute('lang');
  loading.textContent = '加载失败 · 読み込みに失敗しました ';
    const retry = document.createElement('button');
    retry.textContent = '重试 / 再試行';
    retry.onclick = () => location.reload();
    loading.append(retry);
  });

function start(data, meta, catalogs) {
  const root = document.getElementById('planner');
  const $ = (s) => root.querySelector(s);
  const { wiki, goldTypes, specialNames } = data;
  const pool = data.cards
    .map((c) => ({
      ...c,
      gold: isGold(data, c),
      image: '../public/images/card_icons/Card_icon_' + c.id + '.png',
    }))
    .reverse();
  const cards = pool,
    ids = pool.map((c) => c.id),
    byId = new Map(cards.map((c) => [c.id, c]));
  const normalize = (text) => text.normalize('NFKC').trim().toLowerCase();
  const searchTerm = (text) => normalize(text).replace(/^#\s*/, '');
  const searchFields = new Map(
    cards.map((c) => [c.id, [normalize(c.title), normalize(c.name), String(c.id)]]),
  );
  const matches = (c, term) => searchFields.get(c.id).some((field) => field.includes(term));
  const io = inventory(data);
  let shared, syncedBox;
  const defaults = () => ({
    pane: 'mixed',
    editor: 'own',
    lang: navigator.language.startsWith('ja') ? 'ja' : 'zh',
    rank: 'score',
    sort: 'fees',
    fees: false,
    goldOnly: true,
    box: {},
    order: [],
  });
  const results = {},
    computed = new Set(),
    stale = new Set(),
    openedSources = new Set();
  const required = { pure: new Set(), mixed: new Set() };
  const mustAdjusted = { pure: false, mixed: false };
  const batchSize = 20;
  const pageSizes = { pure: 20, mixed: 20 };
  const budgets = {
    pure: { unlimited: true, value: '5' },
    mixed: { unlimited: true, value: '5' },
  };
  let pinned = null,
    cacheState = 'ok',
    lastSaved = null,
    job = null;
  const body = $('.body'),
    fold = $('#gh-edit-body');
  while (body.firstElementChild !== $('.output')) fold.append(body.firstElementChild);
  let state = defaults(),
    undo = [],
    pending = null,
    editing = false,
    view = 'calc';
  const options = { showNumber: false };
  const selected = new Set(),
    search = $('#gh-find');
  let reviewing = false,
    visible = [],
    message = null;
  const levelFilter = new Set();
  const resetLevels = () => {
    levelFilter.clear();
    $('#gh-filters').hidden = true;
  };
  for (const n of nums) {
    const b = part('button', 'cursor-interaction', String(n));
    b.dataset.filterLv = n;
    $('#gh-filters').append(b);
  }
  const tr = (key, params) => translate(catalogs[state.lang], key, params);
  const localized = (zh, ja) => (state.lang === 'ja' ? ja : zh);
  const actor = (c) => localized(c.name, c.title.split('】')[1]);
  const titleOf = (c) => c.title.slice(1).split('】')[0];
  const caption = (c) => '【' + titleOf(c) + '】' + actor(c);
  const languages = [
    ['zh', 'zh-CN', '简体中文'],
    ['ja', 'ja', '日本語'],
  ];
  const langButton = $('#gh-lang'),
    menu = $('#gh-menu');
  for (const [id, code, name] of languages) {
    const option = part('button', 'cursor-interaction', name);
    option.dataset.locale = id;
    option.lang = code;
    option.setAttribute('role', 'menuitemradio');
    menu.append(option);
  }
  function paintLanguages() {
    for (const option of menu.children) {
      const on = option.dataset.locale === state.lang;
      option.setAttribute('aria-checked', String(on));
      if (on) {
        $('#gh-lang span').textContent = option.textContent;
        langButton.setAttribute('aria-label', tr('nav.locale', { language: option.textContent }));
      }
    }
  }
  function toggleMenu(open, index) {
    menu.hidden = !open;
    langButton.setAttribute('aria-expanded', String(open));
    if (open)
      (index == null ? menu.querySelector('[aria-checked=true]') : menu.children[index]).focus({
        preventScroll: true,
      });
  }
  $('.langpicker').addEventListener('keydown', (e) => {
    const n = menu.children.length,
      index = [...menu.children].indexOf(e.target);
    if (e.key === 'Escape' && !menu.hidden) {
      e.preventDefault();
      toggleMenu(false);
      langButton.focus();
      return;
    }
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const pos =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? n - 1
          : e.key === 'ArrowUp'
            ? index < 0
              ? n - 1
              : (index + n - 1) % n
            : (index + 1) % n;
    toggleMenu(true, pos);
  });
  $('.langpicker').addEventListener('focusout', (e) => {
    if (!e.currentTarget.contains(e.relatedTarget)) toggleMenu(false);
  });
  document.addEventListener('pointerdown', (e) => {
    if (!$('.langpicker').contains(e.target)) toggleMenu(false);
  });
  const available = {
    map: wiki.maps.filter((m) => m.id <= 21).map((m) => m.id),
    people: Object.keys(wiki.characters),
  };
  const traitLimits = { min: 0, any: 0 };
  const maxTraits = Math.max(...routes(wiki, [], []).map((path) => path.tags.length));
  const people = { pure: new Set(defaultActors), mixed: new Set() };
  const castleSelected = () =>
    people.pure.size === defaultActors.length && defaultActors.every((n) => people.pure.has(n));
  const useCastle = () => state.pane === 'pure' && castleSelected();
  const choices = {
    map: new Set([2]),
    get people() {
      return people[state.pane];
    },
  };
  const info = $('#castle-info'),
    tip = $('#castle-tip');
  function explainCastle(show) {
    tip.hidden = !show;
    info.setAttribute('aria-expanded', String(show));
  }
  info.onpointerenter = (e) => {
    if (e.pointerType === 'mouse') explainCastle(true);
  };
  info.onpointerleave = (e) => {
    if (e.pointerType === 'mouse') explainCastle(false);
  };
  info.onfocus = () => {
    if (info.matches(':focus-visible')) explainCastle(true);
  };
  info.onblur = () => explainCastle(false);
  info.onclick = (e) => {
    e.stopPropagation();
    explainCastle(e.pointerType === 'mouse' || !e.detail || tip.hidden);
  };
  document.addEventListener('pointerdown', (e) => {
    if (!tip.hidden && !info.contains(e.target) && !tip.contains(e.target)) explainCastle(false);
  });

  const area = (id) => wiki.maps.find((m) => m.id === id);
  const localName = (n) => localized(n, cards.find((c) => c.name === n)?.title.split('】')[1] ?? n);
  let loanLevel = 100,
    allowLoan = true,
    choosing = '';
  const labels = { map: (n) => area(n).nameJa, people: localName };
  function cancel() {
    if (job) {
      job.worker.terminate();
      job = null;
    }
  }
  function discard(mode) {
    if (job?.mode === mode) cancel();
    results[mode]?.worker.terminate();
    if (results[mode] && mode === state.pane) {
      $('#gh-cases').replaceChildren();
      $('#gh-result .more-teams')?.remove();
    }
    delete results[mode];
    computed.delete(mode);
    stale.delete(mode);
    $('#status').textContent = '';
  }
  function clearResults() {
    discard('pure');
    discard('mixed');
    openedSources.clear();
  }
  const skillRules = ['all', 'some'];
  const makeSkills = () => ({
    all: new Set(),
    some: new Set(),
    enabled: { all: false, some: false },
    expanded: { all: false, some: false },
    weight: { ...preset },
    weighted: false,
  });
  const settings = { mixed: makeSkills(), pure: makeSkills() };
  let filter = settings[state.pane];
  const skillGroups = $('#skill-groups');
  const ruleControls = {};
  for (const rule of skillRules) {
    const group = part('div', 'skill-group'),
      bar = part('div', 'bar'),
      label = part('label', 'cost'),
      enable = part('input', ''),
      name = part('span', ''),
      summary = part('span', 'skill-summary'),
      clear = part('button', 'link'),
      fold = part('button', 'skill-fold'),
      items = part('div', 'skill-items');
    group.dataset.rule = rule;
    enable.type = 'checkbox';
    enable.dataset.sfilter = rule;
    summary.id = 'skill-summary-' + rule;
    enable.setAttribute('aria-describedby', summary.id);
    items.id = 'skill-items-' + rule;
    items.setAttribute('role', 'group');
    fold.setAttribute('aria-controls', items.id);
    fold.dataset.foldSkills = rule;
    clear.dataset.clearSkills = rule;
    enable.addEventListener('change', () => {
      filter.enabled[rule] = enable.checked;
      filter.expanded[rule] = enable.checked;
      if (filter[rule].size) invalidateSkills();
      render();
    });
    label.append(enable, name);
    bar.append(label, clear, summary, fold);
    group.append(bar, items);
    skillGroups.append(group);
    ruleControls[rule] = { enable, name, summary, clear, fold, items };
  }
  function invalidateSkills() {
    discard(state.pane);
  }
  const skillName = (k) => localized(meta[k][0], meta[k][1]);
  const skillKeys = Object.keys(meta);
  const skillIcon = (k, color = '白') =>
    '../public/images/skills/' +
    (k.startsWith('事件发生率') ? '事件发生率' : k + (meta[k][2] ? '-' + color : '')) +
    '.png';
  function conditionLabel(button, full, short) {
    button.replaceChildren(part('span', 'choice-full', full), part('span', 'choice-short', short));
    button.setAttribute('aria-label', full);
  }
  function paintSkills() {
    filter = settings[state.pane];
    const scoring = choosing === 'scoring',
      weighted = filter.weighted,
      mixed = state.pane === 'mixed';
    const b = $('[data-choose=skills]'),
      box = $('#gh-skills'),
      open = choosing === 'skills';
    b.hidden = false;
    b.setAttribute('aria-expanded', String(open));
    box.hidden = !open && !scoring;
    const scoringButton = $('[data-choose=scoring]');
    scoringButton.setAttribute('aria-expanded', String(scoring));
    const status = weighted ? ' ON' : ' OFF';
    conditionLabel(scoringButton, tr('skill.score') + status, tr('skill.scoreShort') + status);
    scoringButton.classList.toggle('active-score', weighted);
    const n = new Set(skillRules.flatMap((rule) => filter.enabled[rule] ? [...filter[rule]] : [])).size;
    const suffix = n ? ' ' + n : '';
    conditionLabel(b, tr('skill.filter') + suffix, tr('skill.filterShort') + suffix);
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('width', 13);
    icon.setAttribute('height', 13);
    icon.setAttribute('viewBox', '0 0 16 16');
    icon.setAttribute('aria-hidden', 'true');
    const funnel = document.createElementNS(icon.namespaceURI, 'path');
    funnel.setAttribute('d', 'M1 2H15L9.5 8.5V13L6.5 14V8.5Z');
    funnel.setAttribute('fill', 'currentColor');
    icon.append(funnel);
    b.prepend(icon);
    if (box.hidden) return;
    skillGroups.hidden = scoring;
    if (!scoring) {
      for (const rule of skillRules) {
        const { enable, name, summary, clear, fold, items } = ruleControls[rule];
        const active = filter.enabled[rule], expanded = active && filter.expanded[rule];
        const title = rule === 'all' ? tr('skill.all') : tr('skill.any');
        enable.checked = active;
        name.textContent = title;
        summary.hidden = fold.hidden = !active;
        summary.textContent = active ? [...filter[rule]].map(skillName).join('・') : '';
        summary.classList.toggle('long', summary.textContent.length > (expanded ? 12 : 17));
        clear.hidden = !expanded;
        clear.disabled = !filter[rule].size;
        clear.textContent = tr('skill.clear');
        clear.setAttribute('aria-label', tr('skill.clearTip', { group: title }));
        fold.setAttribute('aria-expanded', String(expanded));
        fold.setAttribute('aria-label', tr('skill.groups', { group: title }));
        items.hidden = !expanded;
        items.setAttribute('aria-label', title);
        if (expanded) paintSkillItems(items, rule);
        else items.replaceChildren();
      }
    }
    $('#skill-help').textContent = tr('skill.list');
    $('#gh-wlabel').hidden = !scoring;
    $('#gh-wlabel span').textContent = tr('skill.enable');
    $('#score-reset').hidden = !scoring || !weighted;
    $('#score-reset').textContent = tr('skill.reset');
    $('#gh-useweights').checked = weighted;
    $('#score-rule').hidden = !scoring || !weighted;
    $('#score-rule').textContent = !mixed
      ? tr('skill.tieScore')
      : state.sort === 'skill'
        ? tr('skill.sortDescription')
        : tr('skill.tieCost');
    const items = $('#gh-skitems');
    items.hidden = !scoring || !weighted;
    if (items.hidden) items.replaceChildren();
    else paintSkillItems(items);
  }
  function paintSkillItems(items, rule) {
    items.replaceChildren();
    for (const k of skillKeys) {
      const label = skillName(k),
        img = part('img', ''),
        wrap = part('label', 'cursor-interaction'),
        input = part('input', '');
      img.alt = '';
      img.src = skillIcon(k);
      wrap.title = localized(meta[k][3] + ' · ' + meta[k][5], meta[k][4] + ' · ' + meta[k][6]);
      if (!rule) {
        input.type = 'number';
        input.value = filter.weight[k] || 0;
        input.step = 1;
        input.addEventListener('input', () => {
          filter.weight[k] = Number.isSafeInteger(input.valueAsNumber) ? input.valueAsNumber : 0;
          save();
          paintCache();
          if (filter.weighted) {
            invalidateSkills();
            preview();
            $('#gh-run').disabled = false;
            $('#cancel').hidden = true;
            $('#gh-run').textContent = tr('calc.run');
          }
        });
        wrap.append(img, label, input);
      } else {
        input.type = 'checkbox';
        input.dataset.skillKey = k;
        input.checked = filter[rule].has(k);
        input.addEventListener('change', () => {
          const list = filter[rule];
          input.checked ? list.add(k) : list.delete(k);
          invalidateSkills();
          render();
          items
            .querySelector('[data-skill-key="' + k + '"]')
            .focus({ preventScroll: true });
        });
        wrap.append(input, img, label);
      }
      items.append(wrap);
    }
  }
  $('#gh-useweights').addEventListener('change', (e) => {
    filter.weighted = e.target.checked;
    if (!filter.weighted && state.pane === 'mixed') state.sort = 'fees';
    invalidateSkills();
    render();
  });
  function paintChoices() {
    paintSkills();
    info.hidden = !useCastle();
    if (info.hidden) explainCastle(false);
    info.setAttribute('aria-label', tr('castle.why'));
    tip.textContent = tr('castle.description');
    for (const k of ['map', 'people']) {
      const open = choosing === k,
        box = $('#gh-' + k),
        toggle = $('[data-choose="' + k + '"]');
      const count = choices[k].size;
      const selected =
        count === 1
          ? labels[k]([...choices[k]][0])
          : !count || count === available[k].length
            ? count
              ? tr('choice.allSelected')
              : tr('choice.any')
            : count + (k === 'people' ? tr('choice.peopleUnit') : tr('choice.mapUnit'));
      const castle = k === 'people' && useCastle();
      const label = k === 'map' ? tr('choice.map') : tr('choice.person');
      const shownCount = count || tr('choice.allSelected');
      const compact = k === 'map'
        ? tr('choice.mapCount', { count: shownCount })
        : tr('choice.personCount', { count: shownCount });
      toggle.replaceChildren(
        part('span', 'choice-full', label + ' · ' + (castle ? tr('castle.preset') : selected)),
        part('span', 'choice-count', compact),
      );
      toggle.setAttribute('aria-expanded', String(open));
      box.hidden = !open;
      if (!open) continue;
      if (!box.children.length) {
        const actions = part('div', 'bar'),
          grid = part('div', 'spots');
        for (const act of ['all', 'clear', 'default']) {
          const b = part('button', 'cursor-interaction');
          b.dataset.act = act;
          actions.append(b);
        }
        for (const n of available[k]) {
          const wrap = part('label', 'cursor-interaction'),
            b = part('input', ''),
            text = part('span', '');
          b.type = 'checkbox';
          b.dataset.option = n;
          b.addEventListener('change', () => {
            if (b.checked) choices[k].add(n);
            else choices[k].delete(n);
            if (k === 'people') discard(state.pane);
            else clearResults();
            render();
          });
          if (k === 'map') text.lang = 'ja';
          wrap.append(b, text);
          grid.append(wrap);
        }
        box.append(actions, grid);
      }
      [...box.querySelectorAll('[data-act]')].forEach(
        (b, i) => (b.textContent = [tr('choice.all'), tr('choice.clear'), tr('choice.reset')][i]),
      );
      if (k === 'people') {
        const reset = box.querySelector('[data-act=default]');
        reset.hidden = state.pane !== 'pure';
        reset.textContent = tr('castle.apply');
        reset.setAttribute('aria-pressed', String(castle));
        box.querySelector('[data-act=clear]').setAttribute('aria-pressed', String(!castle && !count));
      }
      [...box.querySelectorAll('[data-option]')].forEach((b, i) => {
        const n = available[k][i];
        b.nextElementSibling.textContent = labels[k](n);
        b.checked = choices[k].has(n);
      });
    }
    $('#gh-loan').replaceChildren(
      part('span', 'choice-full', tr('loan.label') + ' '),
      'Lv.' + loanLevel + ' ↻',
    );
    $('#gh-loan').setAttribute('aria-label', tr('loan.level') + ' Lv.' + loanLevel + ' ↻');
    $('#gh-loan').disabled = !allowLoan;
    $('#gh-borrow').checked = allowLoan;
    $('#loan-options .cost span').textContent = tr('loan.allow');
  }
  function routeTitle(p) {
    return p.locationData.nameJa + '　' + localName(p.person);
  }
  function snapshot() {
    const { pane, lang, rank, fees, sort, goldOnly } = state;
    const filters = {};
    for (const [k, f] of Object.entries(settings)) {
      filters[k] = { ...f, all: [...f.all], some: [...f.some] };
    }
    return JSON.stringify({
      ...io.format(state.box, state.order),
      pane,
      lang,
      rank,
      fees,
      sort,
      goldOnly,
      filters,
      pageSizes,
      loanLevel,
      allowLoan,
      traitLimits,
      ignoreFee: budgets.mixed.unlimited,
      pureIgnoreFee: budgets.pure.unlimited,
      pureBudget: budgets.pure.value,
      threshold: $('#threshold').value,
      cardFloor: $('#card-floor').value,
      targetScore: $('#target-score').value,
      budget: budgets.mixed.value,
      map: [...choices.map],
      people: [...people.pure],
      mixedPeople: [...people.mixed],
      castlePreset: castleSelected(),
      must: [...required.pure],
      mixedMust: [...required.mixed],
      numbers: options.showNumber,
    });
  }
  function restore() {
    let value;
    try {
      value = localStorage.getItem(storageKey);
    } catch {
      cacheState = 'off';
      return;
    }
    if (!value) return;
    try {
      const c = JSON.parse(value);
      if (typeof c.ids !== 'string' || typeof c.levels !== 'string') throw Error();
      const { order, next } = parse(c.ids, c.levels);
      for (const [key, list] of Object.entries({
        map: available.map,
        people: available.people,
        must: cards.filter((c) => c.gold).map((c) => c.id),
      })) {
        if (!Array.isArray(c[key]) || c[key].some((v) => !list.includes(v))) throw Error();
      }
      for (const mode of ['pure', 'mixed']) {
        const f = c.filters[mode];
        for (const group of ['all', 'some'])
          if (!Array.isArray(f[group]) || f[group].some((k) => !skillKeys.includes(k))) throw Error();
        if (!f.weight || Object.values(f.weight).some((n) => !Number.isSafeInteger(n))) throw Error();
      }
      state.box = next;
      state.order = order;
      for (const [key, allowed] of Object.entries({
        pane: ['pure', 'mixed'],
        rank: ['score', 'fees'],
        sort: ['fees', 'skill'],
        lang: ['zh', 'ja'],
      })) {
        if (allowed.includes(c[key])) state[key] = c[key];
      }
      for (const key of ['fees', 'goldOnly']) state[key] = !!c[key];
      for (const m of ['pure', 'mixed']) {
        const f = c.filters[m];
        const size = c.pageSizes?.[m];
        if (Number.isSafeInteger(size) && size > 0) pageSizes[m] = size;
        const restored = makeSkills();
        for (const rule of skillRules) {
          restored[rule] = new Set(f[rule]);
          // Before the enable checkboxes, any populated group was active.
          restored.enabled[rule] = f.enabled?.[rule] === undefined ? f[rule].length > 0 : f.enabled[rule] === true;
          restored.expanded[rule] = restored.enabled[rule] && f.expanded?.[rule] === true;
        }
        restored.weight = { ...preset, ...f.weight };
        restored.weighted = f.weighted === true;
        settings[m] = restored;
      }
      if (!settings.mixed.weighted) state.sort = 'fees';
      choices.map = new Set(c.map);
      // The first cache format shared one list. Its default was the 12 castle characters.
      const previousDefault =
        c.people.length === defaultActors.length && defaultActors.every((n) => c.people.includes(n));
      // Earlier versions stored the active preset as an empty list with a flag.
      people.pure = new Set(c.castlePreset ? defaultActors : c.people);
      const mixedPeople = Array.isArray(c.mixedPeople) ? c.mixedPeople : previousDefault ? [] : c.people;
      people.mixed = new Set(mixedPeople.filter((n) => available.people.includes(n)));
      for (const id of c.must) required.pure.add(id);
      if (Array.isArray(c.mixedMust)) {
        for (const id of c.mixedMust) if (byId.has(id)) required.mixed.add(id);
      }
      if (nums.includes(c.loanLevel)) loanLevel = c.loanLevel;
      allowLoan = c.allowLoan !== false;
      // Migrate the old two-color mode once, dropping its restrictive default.
      if (c.targetScore === undefined) state.pane = 'mixed';
      for (const [id, value] of [['card-floor', c.cardFloor], ['target-score', c.targetScore]]) {
        if (Number.isFinite(+value) && +value >= 30) $('#' + id).value = value;
      }
      const oldDefault = c.targetScore === undefined && c.traitLimits?.min === 1 && c.traitLimits.any === 2;
      for (const key of Object.keys(traitLimits)) {
        if (oldDefault) break;
        const limit = c.traitLimits?.[key];
        if (Number.isInteger(limit) && limit >= 0 && limit <= maxTraits) traitLimits[key] = limit;
      }
      budgets.mixed.unlimited = c.ignoreFee !== false;
      budgets.pure.unlimited = c.pureIgnoreFee !== false;
      for (const [mode, value] of [['mixed', c.budget], ['pure', c.pureBudget]]) {
        if (value !== '' && Number.isSafeInteger(+value) && +value >= 0) budgets[mode].value = String(value);
      }
      options.showNumber = !!c.numbers;
      if (c.threshold !== '' && Number.isFinite(+c.threshold) && +c.threshold >= 0)
        $('#threshold').value = c.threshold;
      lastSaved = value;
    } catch {
      cacheState = 'invalid';
    }
  }
  function save() {
    if (cacheState === 'invalid') return;
    if (shared && syncedBox !== state.box) {
      try {
        shared.write(state.box, state.order);
        syncedBox = state.box;
      } catch {
        cacheState = 'off';
        return;
      }
    }
    const value = snapshot();
    if (value === lastSaved) return;
    try {
      localStorage.setItem(storageKey, value);
      lastSaved = value;
      cacheState = 'ok';
    } catch {
      cacheState = 'off';
    }
  }
  function paintCache() {
    $('#cache-note').textContent =
      cacheState === 'ok'
        ? tr('cache.saved')
        : cacheState === 'off'
          ? tr('cache.unavailable')
          : tr('cache.invalid');
    $('#cache-note').classList.toggle('warning', cacheState !== 'ok');
  }
  // Inventory edits and older caches can also make a previous selection invalid.
  function reconcileRequired() {
    for (const mode of ['pure', 'mixed']) {
      let canBorrow = allowLoan;
      for (const id of required[mode]) {
        if (owns(id)) continue;
        if (canBorrow) canBorrow = false;
        else {
          required[mode].delete(id);
          mustAdjusted[mode] = true;
        }
      }
    }
  }
  function mustError(ids) {
    if (ids.length > 5) return tr('calc.tooManyRequired');
    if (ids.filter((id) => !owns(id)).length > Number(allowLoan)) return tr('calc.tooManyLoan');
    return '';
  }
  function paintMust() {
    const selectedCards = required[state.pane];
    const host = $('#must-items'),
      unowned = $('#must-unowned'),
      note = $('#must-note'),
      mark = unowned.querySelector('svg'),
      term = searchTerm($('#must-search').value);
    note.classList.remove('warning');
    note.textContent = tr('must.description');
    host.replaceChildren();
    unowned.hidden = true;
    for (const c of cards) {
      if ((state.pane === 'pure' && !c.gold) || (!allowLoan && !owns(c.id)) || !matches(c, term)) continue;
      const label = part('label', ''),
        cb = part('input', ''),
        pic = part('img', '');
      pic.loading = 'lazy';
      pic.src = c.image;
      pic.alt = '';
      cb.type = 'checkbox';
      cb.checked = selectedCards.has(c.id);
      cb.dataset.must = c.id;
      cb.addEventListener('change', () => {
        const error = cb.checked && mustError([...selectedCards, c.id]);
        if (error) {
          cb.checked = false;
          note.textContent = error;
          note.classList.add('warning');
          return;
        }
        mustAdjusted[state.pane] = false;
        if (cb.checked) selectedCards.add(c.id);
        else selectedCards.delete(c.id);
        discard(state.pane);
        render();
        host.querySelector('[data-must="' + c.id + '"]')?.focus({ preventScroll: true });
      });
      const thumbnail = part('span', 'must-thumbnail');
      thumbnail.append(pic);
      if (!owns(c.id)) {
        unowned.hidden = false;
        thumbnail.append(mark.cloneNode(true));
        label.title = tr('picker.unowned');
        cb.setAttribute('aria-describedby', unowned.id);
      }
      label.append(cb, thumbnail, caption(c));
      host.append(label);
    }
    if (!host.children.length) host.textContent = tr('must.empty');
  }
  $('#must-search').oninput = paintMust;
  function paintSettings(set, mixed) {
    document.documentElement.lang = root.lang;
    $('.gold').setAttribute('aria-label', $('h2').textContent);
    set('#old-site', tr('nav.legacy'));
    $('#pure-options').hidden = mixed;
    $('#target-options').hidden = !mixed;
    set('#target-label', tr('mixed.target'));
    set('#floor-label', tr('mixed.floor'));
    $('#trait-limits').hidden = !mixed;
    if (mixed) {
      set('#trait-limits strong', tr('limits.title'));
      set('#trait-limits .or', tr('limits.or'));
      set('#limits-tip', tr('limits.tip'));
      for (const key of Object.keys(traitLimits)) {
        const select = $('#' + key + '-traits');
        select.previousElementSibling.textContent = key === 'min' ? tr('limits.min') : tr('limits.any');
        select.replaceChildren(new Option(tr('limits.off'), '0'));
        for (let n = 1; n <= maxTraits; n++) select.add(new Option(tr('limits.cap', { n }), n));
        select.value = traitLimits[key];
        select.onchange = () => {
          traitLimits[key] = Number(select.value);
          discard('mixed');
          render();
        };
      }
    }
    $('#budget-options .seg').hidden = !mixed;
    const { unlimited: ignoreFee, value } = budgets[state.pane];
    if ($('#budget').value !== value) $('#budget').value = value;
    $('#gh-free-check').checked = ignoreFee;
    $('#budget-control').hidden = ignoreFee;
    $('[data-step=up]').setAttribute('aria-label', tr('budget.more'));
    $('[data-step=down]').setAttribute('aria-label', tr('budget.less'));
    $('#budget').disabled = ignoreFee;
    $('#budget-label').htmlFor = ignoreFee ? 'gh-free-check' : 'budget';
    set('#gh-free span', tr('budget.unlimited'));
    set('#threshold-label', tr('pure.minimum'));
    $('#budget-label').replaceChildren(flowerBadge('', tr('budget.available')));
    $('[data-sort=fees]').replaceChildren(flowerBadge(tr('sort.fees')));
    set('[data-sort=skill]', tr('sort.skills'));
    $('[data-sort=skill]').disabled = !settings.mixed.weighted;
    $('#gh-pricing').checked = state.fees;
    $('#pure-sort').hidden = !state.fees;
    const must = $('[data-choose=must]'),
      open = choosing === 'must';
    must.setAttribute('aria-expanded', String(open));
    conditionLabel(
      must,
      required[state.pane].size ? tr('must.count', { count: required[state.pane].size }) : tr('must.label'),
      tr('must.labelShort') + (required[state.pane].size ? ' ' + required[state.pane].size : ''),
    );
    set('#must-update', mustAdjusted[state.pane] ? tr('must.adjusted') : '');
    set('#must-unowned span', tr('picker.unowned'));
    $('#gh-must').hidden = !open;
    set('#must-clear', tr('must.clear'));
    $('#must-search').placeholder = tr('must.placeholder');
    $('#must-search').setAttribute('aria-label', $('#must-search').placeholder);
    if (open) paintMust();
    set('#cancel', tr('calc.stop'));
    $('#cancel').hidden = !job || job.mode !== state.pane;
    $('#gh-run').disabled = !!job && job.mode === state.pane;
    $('#status').hidden = !!job && job.mode !== state.pane;
  }
  $('#gh-free-check').onchange = (e) => {
    budgets[state.pane].unlimited = e.target.checked;
    discard(state.pane);
    render();
  };
  for (const key of ['budget', 'threshold', 'target-score', 'card-floor'])
    $('#' + key).oninput = () => {
      if (key === 'budget') budgets[state.pane].value = $('#budget').value;
      discard(state.pane);
      preview();
      save();
      paintCache();
      $('#gh-run').textContent = tr('calc.run');
      $('#gh-run').disabled = false;
      $('#cancel').hidden = true;
    };
  function parameters() {
    return {
      box: state.box,
      threshold: Math.round($('#threshold').valueAsNumber * 10000),
      minScore: Math.round($('#card-floor').valueAsNumber * 10000),
      target: Math.round($('#target-score').valueAsNumber * 10000),
      limit: budgets[state.pane].unlimited ? Infinity : $('#budget').valueAsNumber,
      sort: state.sort,
      rank: state.rank,
      fees: state.fees,
      loanLevel,
      allowLoan,
      traitLimits: { ...traitLimits },
      filter: settings[state.pane],
      must: [...required[state.pane]],
      maps: [...choices.map],
      people: [...choices.people],
    };
  }
  function runSearch() {
    const mode = state.pane,
      pure = mode === 'pure',
      opt = parameters();
    const eligible = cards.filter((c) => owns(c.id) && (!pure || c.gold)).length;
    const shortage = (allowLoan ? 4 : 5) - eligible;
    const status = $('#status');
    if (job) discard(job.mode);
    discard(mode);
    if (shortage > 0) {
      status.textContent = pure
        ? tr('calc.shortagePure', { shortage })
        : tr('calc.shortageMixed', { shortage });
      return;
    }
    const error = mustError(opt.must);
    if (error) {
      status.textContent = error;
      return;
    }
    mustAdjusted[state.pane] = false;
    $('#must-update').textContent = '';
    if (pure && !(opt.threshold >= 0 && Number.isSafeInteger(opt.threshold))) {
      status.textContent = tr('calc.invalidMinimum');
      return;
    }
    if (!pure && [opt.minScore, opt.target].some(v => !Number.isSafeInteger(v) || v < MIN_SCORE)) {
      status.textContent = tr('calc.invalidScores');
      return;
    }
    if (!budgets[mode].unlimited && !(opt.limit >= 0 && Number.isSafeInteger(opt.limit))) {
      status.textContent = tr('calc.invalidBudget');
      return;
    }
    choosing = '';
    const r = { mode, ctx: createContext(data, opt), section: 'direct', start: 0, scroll: 0, floor: opt.minScore, needed: 0 };
    try {
      r.worker = new Worker(new URL('worker.mjs', import.meta.url), { type: 'module' });
    } catch {
      status.textContent = tr('calc.worker');
      return;
    }
    r.evaluate = routeEvaluator(r.ctx);
    r.worker.onerror = (e) => failed(r, e.message);
    r.worker.onmessage = ({ data: message }) => {
      if (message.batch) {
        if (message.batch !== r.pendingBatch) return;
        r.pendingBatch = null;
        if (results[mode] !== r) return;
        if (state.pane !== mode || $('#gh-result').hidden) {
          r.target = r.start + r.rows.length;
          return;
        }
        if (message.error) failed(r, message.error);
        else r.extend(message);
        return;
      }
      if (job !== r) return;
      if (message.error) {
        failed(r, message.error);
        return;
      }
      if (message.progress) {
        const { done, total, found } = message.progress;
        status.textContent =
          tr('calc.progress') + Math.floor((done * 100) / total) + '% · ' + found + tr('calc.teamUnit');
        return;
      }
      Object.assign(r, message);
      job = null;
      results[mode] = r;
      computed.add(mode);
      status.textContent = '';
      if (!pure && !r.meta.total && r.meta.external && r.section === 'direct' && !r.refined) {
        requestPage(r, 0, 'external');
        return;
      }
      render();
    };
    requestPage(r, 0, 'direct', { data, options: opt });
  }
  function failed(r, error) {
    console.error(error);
    discard(r.mode);
    render();
    $('#status').textContent = tr('calc.failed');
  }
  function requestPage(r, start, section, extra = {}) {
    if (job && job !== r) discard(job.mode);
    job = r;
    r.pendingBatch = null;
    r.target = start + pageSizes[r.mode];
    r.openRows = new Set(root.clientWidth < 690 ? [] : [start]);
    r.scroll = 0;
    $('#status').textContent = tr('calc.busy');
    $('#gh-run').disabled = true;
    $('#cancel').hidden = false;
    r.worker.postMessage({ mode: r.mode, start, size: Math.min(batchSize, pageSizes[r.mode]), section, ...extra });
  }

  $('#gh-borrow').addEventListener('change', (e) => {
    allowLoan = e.target.checked;
    mustAdjusted[state.pane] = false;
    clearResults();
    render();
  });
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !tip.hidden) {
      explainCastle(false);
      e.preventDefault();
      return;
    }
    if (e.key !== 'Escape' || !choosing || !menu.hidden || $('#gh-guide').open || view !== 'calc') return;
    const trigger = $('[data-choose="' + choosing + '"]');
    choosing = '';
    paintChoices();
    $('#gh-must').hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    trigger.focus({ preventScroll: true });
    e.preventDefault();
  });
  function japanese(cls, value) {
    const s = part('span', cls, value);
    s.lang = 'ja';
    return s;
  }
  const sourceNames = () => ({
    success: tr('source.success'),
    spot: tr('source.spot'),
    person: tr('source.person'),
  });
  function sourceIcon(kind) {
    if (kind === 'success') {
      const star = part('span', 'source-star', '★');
      star.setAttribute('aria-hidden', 'true');
      return star;
    }
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    path.setAttribute(
      'd',
      {
        spot: 'M8 15S2.4 9.4 2.4 6.4a5.6 5.6 0 0 1 11.2 0C13.6 9.4 8 15 8 15ZM8 4.1a2.3 2.3 0 1 0 .01 4.6A2.3 2.3 0 0 0 8 4.1Z',
        person: 'M8 1a3.4 3.4 0 1 0 .01 6.8A3.4 3.4 0 0 0 8 1ZM1.8 14.7a6.2 5.7 0 0 1 12.4 0Z',
        lock: 'M3 7H4V5a4 4 0 0 1 8 0v2h1v8H3ZM6 7h4V5a2 2 0 0 0-4 0Z',
      }[kind],
    );
    path.setAttribute('fill-rule', 'evenodd');
    svg.append(path);
    return svg;
  }
  function trait(text, kinds = [], locked = false) {
    const id = wiki.traitIds[text],
      color = goldTypes[id]?.[0] || 6;
    const el = part(
      'span',
      'token tone' + color + ' ' + (kinds.length > 1 ? 'overlap' : kinds[0] || 'internal'),
    );
    const names = sourceNames(),
      colorName = tr('trait.colors')[color];
    el.setAttribute('role', 'img');
    el.setAttribute(
      'aria-label',
      [text, colorName, ...kinds.map((k) => names[k]), locked ? tr('trait.unlock') : '']
        .filter(Boolean)
        .join('、'),
    );
    for (const kind of kinds) el.append(sourceIcon(kind));
    if (locked) el.append(sourceIcon('lock'));
    el.append(japanese('', text));
    return el;
  }
  function traitSet(path, list) {
    const group = part('span', 'tagset');
    for (const name of list) {
      const kinds = new Set(path.events.filter((e) => e.trait === name).map((e) => e.kind));
      if (path.locationData.success.includes(name)) kinds.add('success');
      group.append(trait(name, [...kinds]));
    }
    return group;
  }
  function keyForSources() {
    const key = part('span', 'keys');
    for (const [kind, label] of Object.entries(sourceNames())) {
      const item = part('span', 'symbol ' + kind);
      item.append(sourceIcon(kind), label);
      key.append(item);
    }
    return key;
  }
  function heading(path) {
    const head = part('div', 'route-head');
    const name = part('span', 'tagset', tr('source.recommend') + routeTitle(path));
    name.append(trait(path.target, ['person']));
    head.append(name);
    return head;
  }
  function sources(path, key) {
    const { locationData } = path,
      box = part('div', 'routes'),
      more = part('details', 'more');
    more.append(part('summary', 'cursor-interaction', tr('source.more')));
    more.open = openedSources.has(key);
    more.addEventListener('toggle', () => {
      if (more.isConnected) more.open ? openedSources.add(key) : openedSources.delete(key);
    });
    const success = part('div', 'ep');
    const gifts = part('span', 'tagset');
    for (const reward of locationData.success) gifts.append(trait(reward, ['success']));
    const label = part('span', 'source symbol success-label');
    label.append(sourceIcon('success'), sourceNames().success);
    success.append(label, japanese('ep-title', locationData.nameJa), gifts);
    box.append(success);
    for (const event of path.events) {
      const row = part('div', 'ep' + (event.choice ? ' branch' : ''));
      row.append(part('span', 'source', sourceNames()[event.kind]), japanese('ep-title', event.title));
      if (event.choice) row.append(japanese('option', event.optionJa));
      row.append(trait(event.trait, [event.kind]));
      (event.choice ? box : more).append(row);
    }
    if (more.childElementCount > 1) box.append(more);
    return box;
  }
  function writeName(el, c) {
    const work = part('span', 'work', '【' + titleOf(c) + '】');
    work.lang = 'ja';
    el.replaceChildren(work, part('span', 'person', actor(c)));
  }
  const cycle = (v) => (v === 100 ? 75 : v + 5);

  const owns = (i, box = state.box) => Object.hasOwn(box, i);
  const current = () => ids.filter((i) => owns(i));
  function inventoryText() {
    const { ids, levels } = io.format(state.box, state.order);
    return ids ? `${ids}|${levels || '-'}` : '';
  }
  const parse = (top, lower) => io.parse(top, lower, state.box, tr, shared?.levels());
  function imageTrait(token) {
    return {
      name: token.querySelector('[lang="ja"]').textContent,
      tone: Array.from(token.classList).find(cls => cls.startsWith('tone')),
    };
  }
  // Read only this plan, including closed EP details but excluding sibling alternatives.
  function imageGuide(body, team, ctx) {
    const result = body.querySelector(':scope > .external') || body;
    const rows = [];
    const hint = body.querySelector(':scope > .plan-info > .hint');
    const summary = body.parentElement?.querySelector(':scope > summary .coverage');
    const extra = team.parts || team.index == null ? '' : summary?.textContent || coverage(ctx, team);
    const text = hint?.textContent || (team.index == null ? tr('result.direct', { target: ctx.target / 10000 }) : '');
    rows.push({ text: text || extra, hint: text ? extra : '' });
    const traits = el => Array.from(el.querySelectorAll('.token'), imageTrait);
    for (const line of result.querySelectorAll(':scope > .token-row')) {
      rows.push({ text: line.firstChild.textContent, groups: traits(line).map(t => [t]) });
    }
    const pairs = result.querySelector(':scope > .more');
    if (pairs) {
      rows.push({
        text: pairs.querySelector('summary').textContent,
        groups: Array.from(pairs.querySelectorAll('.tagset'), traits),
      });
    }
    const head = result.querySelector(':scope > .route-head .tagset');
    if (head) rows.push({ heading: head.firstChild.textContent, reward: traits(head) });
    for (const ep of result.querySelectorAll(':scope > .routes .ep')) {
      const option = ep.querySelector('.option');
      rows.push({
        source: ep.querySelector('.source').textContent.replace(/^★/, ''),
        text: ep.querySelector('.ep-title').textContent,
        hint: option ? '→ ' + option.textContent : '',
        reward: traits(ep),
      });
    }
    return rows;
  }
  function silverLabel(team) {
    const tags = new Set(team.ids.flatMap(id => byId.get(id).tags));
    const counts = silverCounts(data, tags);
    const full = counts.flatMap((n, i) => n === 7 ? [tr('result.colors')[i + 1]] : []);
    if (full.length === 2) return full.join(tr('result.separator')) + tr('result.silver');
    const distribution = counts.filter(Boolean).sort((a, b) => b - a).join('+');
    return tr('result.distribution', { distribution });
  }
  function saveButton(team, ctx) {
    const button = action(tr('result.saveImage'), async () => {
      button.disabled = true;
      try {
        const title = team.parts ? tr('mode.pure') : silverLabel(team);
        const summary = points(team.score) + '  ·  ' + tr('budget.unit') + ' × ' + team.fee;
        const context = ctx || createContext(data, parameters());
        // The pinned sidebar only shows portraits. Render its refreshed plan offscreen.
        const body = button.closest('.option-detail, .team-detail') || rowBody({ ctx: context }, team, 'pin', true);
        const crew = body.closest('.team-detail').querySelector(':scope > .crew');
        const members = Array.from(crew.children, (item, i) => {
          const id = team.ids[i];
          const upgrade = team.upgrades.includes(id);
          const traits = Array.from(item.querySelectorAll('.pair .token'), token => {
            const locked = !upgrade && token.querySelector('svg');
            return { ...imageTrait(token), note: locked ? tr('trait.locked') : '' };
          });
          return {
            id, name: item.querySelector('.work').textContent + ' ' + item.querySelector('.person').textContent,
            image: item.querySelector('.card-link img').src,
            traits,
            status: item.querySelector('.tap').textContent.replace(' ↻', '') + (upgrade ? ' → 100' : ''),
            highlight: id === team.loan,
          };
        });
        const guide = imageGuide(body, team, context);
        const { saveTeamImage } = await import('./teamImage.mjs');
        await saveTeamImage({ title, summary, members, guide });
      } catch (error) {
        console.error(error);
        alert(tr('result.imageError'));
      } finally {
        button.disabled = false;
      }
    }, 'save-team cursor-interaction');
    return button;
  }
  const trial = createTrialView({
    host: $('#gh-trial'), data, byId, box: () => state.box, tr, part, caption, localName,
    matches, searchTerm, available, labels,
  });
  let resultScroll = 0;
  function switchView(next) {
    if (view === 'calc' && next !== 'calc') resultScroll = window.scrollY;
    view = next;
    pinned = null;
    if (view === 'calc') selected.clear();
    render();
    window.scrollTo(0, view === 'calc' ? resultScroll : 0);
  }
  function trialButton(team, ctx) {
    return action(tr('trial.import'), () => {
      trial.load(team, ctx.paths[team.index], loanLevel);
      switchView('trial');
    }, 'trial-import cursor-interaction');
  }
  function cardPoints(team) {
    return part('span', 'card-points', tr('trial.cardScore', { points: trial.cardScore(team, loanLevel) }));
  }
  function compareButton(team) {
    const b = part('button', 'compare-btn cursor-interaction', tr('result.compare'));
    b.addEventListener('click', () => {
      pinned = team;
      view = 'pick';
      state.editor = 'tier';
      message = null;
      search.value = '';
      selected.clear();
      resetLevels();
    });
    return b;
  }
  function refreshPinned() {
    if (!pinned || view !== 'pick') return;
    const box = $('#gh-pinned');
    box.replaceChildren();
    const invalid = pinned.ids.some((id) => id !== pinned.loan && !owns(id));
    const cur = invalid ? null : refreshRow(pinned);
    for (const id of pinned.ids)
      if (owns(id) || id === pinned.loan) box.append(member(id, id === pinned.loan, 'pin'));
    if (cur) {
      const line = part('p', 'pin-line', points(cur.score) + '　');
      if (!cur.parts || state.fees) line.append(flowers(cur.fee));
      box.append(line, saveButton(cur, results[state.pane]?.ctx));
    } else box.append(part('p', 'pin-line', tr('result.changed')));
  }
  const entry = $('#gh-out'),
    report = $('#gh-report');
  // Keep native editing, selection and copy. Only the suffix gets a visual overlay.
  const glow = $('.level-glow');
  const suffix = document.createElement('span');
  const prefix = document.createTextNode('');
  glow.append(prefix, suffix);
  function syncScroll() {
    glow.scrollTop = entry.scrollTop;
    glow.scrollLeft = entry.scrollLeft;
  }
  function paintLevels() {
    const split = entry.value.indexOf('|') + 1;
    prefix.data = split ? entry.value.slice(0, split) : '';
    suffix.textContent = split ? entry.value.slice(split) : '';
    syncScroll();
  }
  entry.addEventListener('scroll', syncScroll, { passive: true });
  new ResizeObserver(() => {
    glow.style.width = entry.clientWidth + 'px';
    glow.style.height = entry.clientHeight + 'px';
    if (!editing && document.activeElement !== entry) entry.scrollTop = entry.scrollHeight;
    syncScroll();
  }).observe(entry);
  function preview() {
    editing = entry.value !== inventoryText();
    pending = null;
    if (editing) {
      try {
        const pair = splitBackup(entry.value);
        pending = parse(pair?.ids ?? entry.value, pair?.levels);
        report.textContent = pending.text;
      } catch (e) {
        report.textContent = e.message;
      }
    } else report.textContent = '';
    $('#gh-copy-all').disabled = editing || !entry.value;
    $('#gh-actions').hidden = !editing;
    $('#gh-apply').disabled = !pending;
    for (const b of root.querySelectorAll('[data-pane],[data-editor],[data-id],#gh-only,[data-view]'))
      b.disabled = editing;
    $('#gh-undo').disabled = editing || !undo.length;
    $('#gh-submit').hidden = editing;
    $('#gh-result').hidden = editing || view !== 'calc' || !computed.has(state.pane);
  }
  function part(kind, cls, text) {
    const node = document.createElement(kind);
    node.className = cls;
    if (text != null) node.append(text);
    return node;
  }
  const guide = $('#gh-guide'),
    tabs = $('#guide-tabs'),
    panels = $('#gh-guide-items'),
    skip = $('#guide-skip');
  const skipKey = 'shoot300k.gold.skipHelp';
  function readGuidePreference() {
    try {
      return localStorage.getItem(skipKey) === '1';
    } catch {
      return false;
    }
  }
  skip.onchange = () => {
    const warning = $('#guide-warning');
    try {
      localStorage.setItem(skipKey, skip.checked ? '1' : '0');
      warning.hidden = true;
    } catch {
      skip.checked = readGuidePreference();
      warning.hidden = false;
      warning.textContent = tr('help.saveError');
    }
  };
  function selectGuideTab(tab) {
    for (const button of tabs.children) {
      const active = tab === button;
      button.tabIndex = active ? 0 : -1;
      button.setAttribute('aria-selected', String(active));
      const panel = $('#' + button.getAttribute('aria-controls'));
      panel.hidden = !active;
      if (active) panel.scrollTop = 0;
    }
  }
  tabs.onkeydown = (e) => {
    const buttons = [...tabs.children],
      index = buttons.indexOf(e.target);
    if (index < 0) return;
    const next = {
      ArrowLeft: (index + buttons.length - 1) % buttons.length,
      ArrowRight: (index + 1) % buttons.length,
      Home: 0,
      End: buttons.length - 1,
    }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    selectGuideTab(buttons[next]);
    buttons[next].focus();
  };
  function guideLink(href, label) {
    const a = part('a', '', label + ' ↗');
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    return a;
  }
  function guideList(...lines) {
    const list = part('ul', 'guide-list');
    for (const line of lines) list.append(part('li', '', line));
    return list;
  }
  function scoreTable(headers, rows) {
    const table = part('table', 'guide-scores');
    const header = table.createTHead().insertRow();
    for (const value of headers) {
      const th = part('th', '', value);
      th.scope = 'col';
      header.append(th);
    }
    const body = table.createTBody();
    for (const row of rows) {
      const line = body.insertRow();
      for (const value of row) line.insertCell().textContent = typeof value === 'number' ? fmt(value) : value;
    }
    return table;
  }
  function scoreGuide() {
    const result = part('div', '');
    result.append(
      scoreTable(
        [tr('score.trait'), tr('score.standard'), tr('score.pink')],
        [
          [tr('score.silver'), silverBase, silverBase],
          [tr('score.gold'), goldBase, goldBase],
        ],
      ),
      part('p', 'hint', tr('score.unique')),
    );
    return result;
  }
  function sameColorTable(groups, cumulative, base) {
    const table = scoreTable(
      [tr('score.count'), tr('score.perGroup'), tr('score.totalBonus'), tr('score.totalBase')],
      groups.slice(3).map((reward, index) => {
        const n = index + 3;
        return [n, reward, cumulative[n], n * base];
      }),
    );
    table.classList.add('guide-same');
    return table;
  }
  function goldGuide() {
    const result = part('div', '');
    const details = part('details', 'guide-math');
    details.append(
      part('summary', '', tr('score.example')),
      part('p', '', tr('score.exampleText')),
      part(
        'p',
        '',
        '10 × ' +
          fmt(goldGroups[3]) +
          ' ＋ 5 × ' +
          fmt(goldGroups[4]) +
          ' ＋ ' +
          fmt(goldGroups[5]) +
          ' ＝ ' +
          fmt(sameGold[5]),
      ),
    );
    result.append(sameColorTable(goldGroups, sameGold, goldBase), details);
    return result;
  }
  function crossGuide() {
    const result = part('div', '');
    const example = part('div', 'tagset guide-cross');
    example.append(trait('正義'), '＋', trait('自然'), '＋', trait('信頼'), ' → ＋' + fmt(crossBonus));
    result.append(tr('score.crossRule', { bonus: fmt(crossBonus) }), example);
    return result;
  }
  function rankingGuide() {
    const box = part('div', 'guide-ranking');
    box.append(part('strong', '', tr('help.rankExample')));
    const list = part('ol', 'guide-list');
    for (const step of [tr('help.first'), tr('help.second'), tr('help.third')])
      list.append(part('li', '', step));
    box.append(list, part('p', 'hint', tr('help.rankNote')));
    return box;
  }
  function requirementExample() {
    const result = part('div', 'guide-requirements');
    const text = tr('help.requirementsText', { both: tr('coverage.both') });
    const sources = new Map([['優雅', 'person'], ['自然', 'success'], ['勇気', 'spot'], ['残酷', 'spot']]);
    for (const line of text.split('\n')) {
      const row = part('div', '');
      for (const word of line.split(/(「[^」]+」)/)) {
        const names = word.slice(1, -1).split('＋');
        if (!word.startsWith('「') || !names.every((name) => sources.has(name))) {
          row.append(word);
          continue;
        }
        const group = part('span', 'guide-pair');
        for (const name of names) {
          if (group.childElementCount) group.append('＋');
          group.append(trait(name, [sources.get(name)]));
        }
        row.append(group);
      }
      result.append(row);
    }
    return result;
  }
  function traitExamples() {
    const result = part('div', 'guide-traits');
    const names = sourceNames();
    const examples = [
      [trait('勝利'), tr('trait.base')],
      [trait('誠実', [], true), tr('trait.lockedHelp')],
      [trait('神聖', ['success']), names.success],
      [trait('勇気', ['spot']), names.spot],
      [trait('幸運', ['person']), names.person],
      [trait('神聖', ['success', 'person']), tr('trait.repeated')],
    ];
    for (const [badge, label] of examples) result.append(badge, part('span', '', label));
    return result;
  }
  function showGuide(initial = 'start') {
    tabs.replaceChildren();
    panels.replaceChildren();
    function section(id, title, entries) {
      const tab = part('button', '', title),
        panel = part('dl', '');
      tab.id = 'guide-tab-' + id;
      panel.id = 'guide-panel-' + id;
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-controls', panel.id);
      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('aria-labelledby', tab.id);
      panel.tabIndex = 0;
      for (const [heading, text, foldId] of entries) {
        const term = part('dt', ''), answer = part('dd', '', text);
        if (foldId) {
          const toggle = part('button', 'guide-fold', heading);
          answer.id = foldId;
          answer.hidden = true;
          toggle.setAttribute('aria-controls', foldId);
          toggle.setAttribute('aria-expanded', 'false');
          toggle.onclick = () => {
            answer.hidden = !answer.hidden;
            toggle.setAttribute('aria-expanded', String(!answer.hidden));
          };
          term.append(toggle);
        } else term.append(heading);
        panel.append(term, answer);
      }
      tabs.append(tab);
      panels.append(panel);
      return panel;
    }
    const notices = catalogs[state.lang]['help.notices'].map(({ text, emphasis }) => {
      const line = part('span', '', text);
      if (emphasis) line.append(part('strong', '', emphasis));
      return line;
    });
    const mixed = tr('mode.mixedTip') + tr('mode.mixed'), pure = tr('mode.pure');
    const comparison = part('div', 'guide-comparison');
    const advice = part('strong', '', tr('help.classicAdvice'));
    advice.append(' ', guideLink($('#old-site').href, tr('help.classicTool')));
    comparison.append(
      advice,
      part('p', '', tr('help.classicReason')),
      part('p', '', tr('help.classicExample')),
      part('p', '', tr('help.classicRisk')),
    );
    const start = section('start', tr('help.start'), [
      [tr('help.before'), guideList(...notices)],
      [tr('help.classicQuestion'), comparison, 'guide-classic'],
      [tr('help.mode'), guideList(tr('help.modeMixed', { mixed }), tr('help.modePure', { pure }))],
      [tr('help.choose'), part('span', 'guide-lines', tr('help.chooseText'))],
      [tr('trial.tab'), part('span', 'guide-lines', tr('trial.help', { pure }))],
      [tr('help.tips'), guideList(tr('help.tipsMap'), tr('help.tipsMixed', { mixed }), tr('help.tipsPure', { pure }))],
      [tr('help.backup'), tr('help.backupText')],
    ]);
    const contact = part('small', 'guide-contact', tr('help.contact'));
    const email = part('a', '', 'a1sareru[AT]outlook.jp');
    email.href = 'mailto:a1sareru@outlook.jp';
    contact.append(email);
    start.lastElementChild.append(contact);
    const compatibility = part('div', 'guide-compat');
    compatibility.append(tr('help.compatText'), part('div', 'guide-links'));
    compatibility.lastElementChild.append(
      guideLink('https://a1sareru.github.io/shoot300k/', tr('help.legacy')),
    );
    if (state.lang === 'zh')
      compatibility.lastElementChild.append(
        guideLink('https://wiki.biligame.com/mahoyaku/Shoot300k', tr('help.bwiki')),
      );
    const undoIcon = $('#gh-undo svg').cloneNode(true);
    undoIcon.classList.add('guide-undo');
    const batchHelp = part('span', 'guide-batch', tr('help.batchIntro'));
    batchHelp.append(
      part('strong', '', tr('help.batchWarning')),
      tr('help.batchBeforeUndo'),
      undoIcon,
      tr('help.batchAfterUndo'),
    );
    const importHelp = part('div', '', tr('help.importText'));
    importHelp.append(
      part('code', 'guide-import', '1075,90,893|80:1075,90;95:893'),
      tr('help.importKeep'),
      part('strong', 'guide-warning', tr('help.importReset')),
    );
    section('cards', tr('help.cards'), [
      [tr('help.compat'), compatibility],
      [tr('help.ssr'), tr('help.ssrText')],

      [tr('picker.own'), tr('help.own', { pure, filter: tr('picker.pure') })],
      [tr('picker.tier'), tr('help.tier')],
      [tr('picker.batch'), batchHelp],
      [flowerBadge(), part('span', 'guide-lines', tr('help.petals'))],
      [tr('help.import'), importHelp],
    ]);
    section('points', tr('help.points'), [
      [tr('help.formula'), tr('help.scope', { mixed, pure })],
      [tr('help.base'), scoreGuide()],
      [tr('help.sameSilver'), sameColorTable(silverGroups, sameSilver, silverBase)],
      [tr('help.sameGold'), goldGuide()],
      [tr('help.cross'), crossGuide()],
    ]);
    const entered = Math.round($('#target-score').valueAsNumber * 10000);
    const target = (Number.isSafeInteger(entered) && entered >= MIN_SCORE ? entered : TARGET) / 10000;
    const direct = tr('result.direct', { target });
    const external = tr('result.external');
    const externalHelp = part('div', '', tr('help.mixedExternal', { external }));
    const scoreNote = part('strong', 'guide-warning', tr('help.mixedScore'));
    externalHelp.append(scoreNote);
    section('teams', tr('help.teams'), [
      [mixed, guideList(tr('help.mixedCards'), tr('help.mixedMust'))],
      [tr('help.results'), guideList(tr('help.mixedDirect', { direct }), externalHelp, tr('help.cheaper'), tr('help.distribution'))],
      [tr('help.requirements'), requirementExample()],
      [tr('help.priorities'), rankingGuide()],
      [tr('help.narrow'), guideList(tr('help.limits'), tr('help.refine'))],
      [pure, guideList(tr('help.pureCards'), tr('help.pureScore'), tr('help.pureCost'), tr('help.pureSave'), tr('help.pureMust'))],
      [tr('help.sources'), traitExamples()],
      [tr('result.saveImage'), tr('help.saveImage')],
    ]);
    const items = section('skills', tr('help.skills'), [
      [tr('skill.filter'), guideList(tr('help.skillFilter'), tr('help.skillTip'))],
      [tr('skill.score'), guideList(tr('help.skillScore'), tr('help.skillMixed', { mixed }), tr('help.skillPure', { pure }))],
    ]);
    let group = '';
    for (const k of skillKeys) {
      const m = meta[k],
        category = localized(m[3], m[4]);
      if (group !== category) {
        group = category;
        items.append(part('dt', '', tr('help.category') + group));
      }
      const row = part('dd', 'skill-definition'),
        img = part('img', '');
      img.src = skillIcon(k);
      img.alt = '';
      row.append(img, part('b', '', skillName(k)), part('span', '', localized(m[5], m[6])));
      items.append(row);
    }
    $('#guide-again').textContent = tr('help.reopen');
    $('.guide-foot label span').textContent = tr('help.skip');
    skip.checked = readGuidePreference();
    $('#guide-warning').hidden = true;
    const active = $('#guide-tab-' + initial);
    selectGuideTab(active);
    guide.showModal();
    active.focus({ preventScroll: true });
  }
  function skillStrip(c) {
    const strip = part('span', 'skills');
    for (const [k, desc, fullName] of c.skills) {
      const btn = part('button', 'skill cursor-interaction'),
        img = part('img', '');
      img.src = skillIcon(k, c.attr);
      img.alt = '';
      btn.append(img, skillName(k));
      btn.setAttribute('aria-expanded', 'false');
      btn.setAttribute('aria-label', fullName + ' · ' + skillName(k) + ' · Lv.5 · ' + desc);
      function close() {
        const box = btn.closest('.crew');
        if (!box) return;
        box.querySelector('.effect')?.remove();
        for (const b of box.querySelectorAll('.skill')) {
          b.setAttribute('aria-expanded', 'false');
          delete b.dataset.keep;
        }
      }
      function show() {
        if (btn.getAttribute('aria-expanded') === 'true') return;
        close();
        const note = part('div', 'effect');
        note.setAttribute('role', 'status');
        note.append(
          part('strong', '', actor(c) + ' · ' + localized(meta[k][3], meta[k][4]) + ' / ' + skillName(k)),
          japanese('skill-full', '「' + fullName + '」 Lv.5'),
          japanese('', desc),
        );
        const holder = root.clientWidth < 690 ? btn.closest('.roster') : btn.closest('.crew');
        holder.append(note);
        btn.setAttribute('aria-expanded', 'true');
      }
      btn.addEventListener('pointerenter', (e) => {
        if (e.pointerType === 'mouse') show();
      });
      btn.addEventListener('pointerleave', (e) => {
        if (e.pointerType === 'mouse' && !btn.dataset.keep && btn.getAttribute('aria-expanded') === 'true')
          close();
      });
      btn.addEventListener('focus', show);
      btn.addEventListener('blur', () => {
        if (!btn.dataset.keep && btn.getAttribute('aria-expanded') === 'true') close();
      });
      btn.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') close();
      });
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (btn.dataset.keep) close();
        else {
          show();
          btn.dataset.keep = '1';
        }
      });
      strip.append(btn);
    }
    return strip;
  }
  function member(id, loan, group) {
    const c = cards.find((i) => i.id === id),
      value = loan ? loanLevel : state.box[id];
    const item = part('div', 'roster'),
      pic = part('img', '');
    pic.src = c.image;
    pic.alt = '';
    const names = part('div', 'cardname');
    writeName(names, c);
    const pair = part('span', 'pair');
    pair.append(
      trait(goldTypes[c.a]?.[1] || specialNames[c.a] || c.a),
      trait(goldTypes[c.b]?.[1] || specialNames[c.b] || c.b, [], value < 100),
    );
    names.append(pair);
    if (group !== 'pin') names.append(skillStrip(c));
    if (options.showNumber) names.append(part('small', '', '#' + id));
    let ctl;
    if (loan) ctl = part('span', 'tap', tr('loan.prefix') + value);
    else {
      ctl = part('button', 'tap cursor-interaction' + (value === 100 ? ' done' : ''), 'Lv.' + value + ' ↻');
      ctl.dataset.bump = String(id);
      ctl.dataset.group = group;
      ctl.setAttribute('aria-label', caption(c) + ' Lv.' + value + tr('picker.cycle') + cycle(value));
      const pips = part('span', 'pipline');
      pips.setAttribute('aria-hidden', 'true');
      for (let k = 0; k < 5; k++) pips.append(part('i', k < (value - 75) / 5 ? 'active' : ''));
      ctl.append(pips);
    }
    const link = part('a', 'card-link');
    link.href = 'https://wiki.biligame.com/mahoyaku/Card_' + id;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.setAttribute('aria-label', caption(c) + ' · BWiki');
    link.append(pic);
    item.append(link, names, ctl);
    return item;
  }
  const fmt = (x) => x.toLocaleString('en-US');
  const points = (x) => tr('score.value', { score: fmt(x) });
  function flowerBadge(suffix = '', prefix = '') {
    const el = part('span', 'flower'),
      img = part('img', '');
    img.src = 'petal.png';
    img.alt = '';
    img.width = 22;
    img.height = 20;
    el.title = tr('budget.title');
    el.append(img, prefix + tr('budget.unit') + suffix);
    return el;
  }
  const flowers = (x) => flowerBadge(' × ' + x);
  const weightLabel = (n) => tr('skill.value') + n;
  function action(label, handler, cls = 'link') {
    const button = part('button', cls, label);
    button.onclick = (e) => {
      e.stopPropagation();
      handler();
    };
    return button;
  }
  // All variants have the same skill score. Rank directly achievable plans
  // first, then apply the same difficulty order as the training results.
  const trainingOrder = compareMixed('fees', true);
  function compareVariants(a, b) {
    if (a.index == null || b.index == null)
      return Number(a.index != null) - Number(b.index != null) || a.fee - b.fee;
    return trainingOrder(a, b);
  }
  function refreshRow(row) {
    const ctx = results[state.pane]?.ctx || createContext(data, parameters());
    const live = { ...ctx, box: state.box };
    if (row.parts) return { ...row, ...cost(live, row.ids, row.loan, row.index) };
    const options = plans(live, row.ids, row.loan);
    const optionsWithin = options.filter((p) => p.fee <= ctx.limit && p.score >= ctx.minScore);
    const evaluate = results[state.pane]?.evaluate || routeEvaluator(live);
    const valid = [];
    for (const p of optionsWithin) {
      if (p.score >= ctx.target) valid.push(p);
      else {
        const route = evaluate(p);
        if (route) valid.push(Object.assign(p, route));
      }
    }
    const best = valid.sort(compareVariants)[0] || optionsWithin.sort((a, b) => b.score - a.score)[0];
    return best ? { ...best, weight: row.weight } : null;
  }
  function upgradeText(r) {
    return r.upgrades.length
      ? r.upgrades
          .map((id) => {
            const c = byId.get(id);
            return r.ids.some((i) => i !== id && byId.get(i).name === c.name) ? caption(c) : actor(c);
          })
          .join('、') + ' → Lv.100'
      : tr('result.current');
  }
  function coverage(ctx, plan) {
    const { min, any } = plan;
    const target = ctx.target / 10000;
    return min === any ? tr('coverage.uniform', { any, target }) : tr('coverage.range', { min, any, target });
  }
  function externalBlock(ctx, p, key) {
    const box = part('div', 'external'),
      path = ctx.paths[p.index];
    if (!path) return box;
    const { singles, pairs, fresh, min, any, example } = externalDetails(ctx, p);
    const target = ctx.target / 10000;
    const line = (label, names) => {
      const row = part('div', 'token-row', label);
      row.append(traitSet(path, names));
      box.append(row);
    };
    if (min < any) {
      const { wins, ways } = p;
      box.append(part('p', 'hint', min === 1
        ? tr('coverage.oneRatio', { wins, ways })
        : tr('coverage.ratio', { min, wins, ways })));
    }
    if (singles.length === 1) line(tr('coverage.single', { target }), singles);
    else if (singles.length) line(tr('coverage.oneOf', { target }), singles);
    if (min > 2 && min < any) line(tr('coverage.example', { min }), example);
    if (any > 1 && any <= fresh.length) {
      const duplicates = path.tags.length - fresh.length;
      const excluded = duplicates ? tr('coverage.duplicate', { duplicates }) : '';
      const label = singles.length ? tr('coverage.orAny', { any }) : tr('coverage.anyOf', { any, target });
      line(label + excluded, fresh);
    }
    if (pairs.length && any > 2) {
      const detail = part('details', 'more');
      detail.append(part('summary', '', tr('coverage.both') + ' · ' + pairs.length));
      for (const pair of pairs) detail.append(traitSet(path, pair));
      box.append(detail);
    }
    box.append(heading(path), sources(path, key));
    return box;
  }
  function rowBody(r, p, key, variant = false) {
    const content = part('div', 'team-detail'),
      crew = part('div', 'crew');
    for (const id of p.ids) crew.append(member(id, id === p.loan, key));
    content.append(crew);
    const bar = part('div', 'plan-info');
    if (variant && p.parts) bar.append(cardPoints(p));
    if (!p.parts || state.fees || p.upgrades.length) bar.append(part('span', '', upgradeText(p)));
    if (p.parts) {
      const { base, cross, same } = p.parts;
      const breakdown = part('span', 'hint score-parts');
      breakdown.append(
        part('span', '', tr('score.base') + fmt(base)),
        part('span', '', tr('score.cross') + fmt(cross)),
        part('span', '', tr('score.same') + fmt(same)),
      );
      bar.append(breakdown);
    } else {
      bar.append(
        part(
          'span',
          'hint',
          p.score >= r.ctx.target
            ? tr('result.direct', { target: r.ctx.target / 10000 })
            : tr('result.remaining', { target: r.ctx.target / 10000, score: fmt(r.ctx.target - p.score) }),
        ),
      );
    }
    if (crew.querySelector('.internal svg')) {
      const lock = part('span', 'symbol lock');
      lock.append(sourceIcon('lock'), tr('trait.locked'));
      bar.append(lock);
    }
    bar.append(compareButton(p), trialButton(p, r.ctx), saveButton(p, r.ctx));
    content.append(bar);
    if (p.parts) {
      const path = r.ctx.paths[p.index];
      content.append(heading(path), sources(path, key));
      if (!variant && p.variants?.length) {
        const alt = part('details', 'alternatives');
        alt.append(part('summary', '', tr('result.variants') + ' · ' + p.variants.length));
        for (const v of p.variants) {
          const item = stale.has(r.mode) ? refreshRow(v) : v;
          const other = part('details', 'alternatives');
          const diff = item.ids.filter((id) => !p.ids.includes(id)).map((id) => caption(byId.get(id)));
          const variant = part('summary', '', diff.join('、'));
          if (state.fees) variant.append(' · ', flowers(item.fee));
          if (filter.weighted) variant.append(' · ' + weightLabel(item.weight));
          other.append(variant);
          other.append(rowBody(r, item, key + '-' + item.ids.join('-'), true));
          alt.append(other);
        }
        content.append(alt);
      }
    } else {
      if (p.index != null) content.append(externalBlock(r.ctx, p, key));
      if (variant) return content;
      const extras = part('details', 'alternatives'),
        list = [];
      for (const option of plans({ ...r.ctx, box: state.box }, p.ids, p.loan)) {
        if (option.fee >= p.fee || option.score < r.ctx.minScore) continue;
        const route = option.score < r.ctx.target ? r.evaluate(option) : null;
        if (route || option.score >= r.ctx.target) list.push({ ...option, ...route });
      }
      if (list.length) {
        extras.append(part('summary', '', tr('result.cheaper') + ' · ' + list.length));
        list.sort(compareVariants);
        for (const option of list) {
          const line = part('details', 'option-detail');
          const altLabel = part('summary', '', flowers(option.fee));
          altLabel.append(
            ' · ' + points(option.score) + ' · ' + upgradeText(option),
            part('span', 'coverage', option.index != null ? coverage(r.ctx, option) : tr('result.direct', { target: r.ctx.target / 10000 })),
          );
          line.append(altLabel, trialButton(option, r.ctx), saveButton(option, r.ctx));
          if (option.index != null)
            line.append(externalBlock(r.ctx, option, key + '-' + option.upgrades.join('-')));
          else line.append(part('p', 'hint', tr('result.internal')));
          if (list.length === 1) line.open = extras.open = true;
          extras.append(line);
        }
        content.append(extras);
      }
    }
    return content;
  }
  function renderResults() {
    const r = results[state.pane],
      pure = r.mode === 'pure',
      meta = r.meta;
    const stats = $('#stats'),
      directory = $('#directory'),
      pages = $('#pages'),
      host = $('#gh-cases'),
      advice = $('#advice');
    $('#gh-result .more-teams')?.remove();
    for (const el of [stats, directory, pages, host, advice]) el.replaceChildren();
    const total = r.section === 'external' ? meta.external : meta.total;
    const page = (start, section = r.section) => requestPage(r, start, section);
    directory.hidden = true;
    if (pure) {
      const feeGroups = state.fees && state.rank === 'fees';
      stats.append(
        part(
          'span',
          '',
          tr('pure.theory') + fmt(meta.total) + tr('pure.teams') + meta.scoreCount + tr('pure.scoreUnit'),
        ),
      );
      if (meta.total) {
        const toggle = action(feeGroups ? tr('pure.byCost') : tr('pure.byScore') + ' ▾', () => {
          r.directory = !r.directory;
          directory.hidden = !r.directory;
          toggle.setAttribute('aria-expanded', String(r.directory));
        });
        toggle.setAttribute('aria-expanded', String(!!r.directory));
        stats.append(toggle);
        directory.hidden = !r.directory;
        for (const item of meta.directory) {
          const jump = action(feeGroups ? flowers(item.value) : fmt(item.value), () => page(item.start));
          jump.append(' · ' + fmt(item.count) + tr('pure.countUnit'));
          jump.setAttribute(
            'aria-pressed',
            String(r.start >= item.start && r.start < item.start + item.count),
          );
          directory.append(jump);
        }
      } else advice.textContent = tr('pure.empty');
    } else {
      const tabs = part('div', 'seg');
      const target = r.ctx.target / 10000, floor = r.ctx.minScore / 10000;
      for (const [section, label, n] of [
        ['direct', tr('result.direct', { target }), meta.total],
        ['external', tr('result.external'), meta.external],
      ]) {
        const button = action(label + tr('result.teamCount', { count: fmt(n) }), () => page(0, section));
        button.setAttribute('aria-pressed', String(r.section === section));
        tabs.append(button);
      }
      stats.append(tabs, part('span', 'hint', tr('result.target', { target, floor }) + fmt(meta.matched) + tr('calc.teamUnit')));
      if (meta.matched) {
        const label = part('label', 'jump', tr('result.floor'));
        const input = part('input', '');
        input.type = 'number';
        input.step = 'any';
        input.min = floor;
        input.value = r.floor / 10000;
        input.id = 'shown-floor';
        label.append(input);
        stats.append(label);
        const refine = () => {
          r.refined = r.floor !== r.ctx.minScore || !!r.needed;
          requestPage(r, 0, r.section, { refine: { floor: r.floor, needed: r.needed } });
        };
        input.onchange = () => {
          const value = Math.round(input.valueAsNumber * 10000);
          r.floor = Number.isSafeInteger(value) ? Math.max(value, r.ctx.minScore) : r.ctx.minScore;
          refine();
        };
        if (r.section === 'external') {
          const need = part('select', '');
          stats.append(part('span', 'hint', tr('result.anyFirst')));
          need.id = 'shown-needed';
          need.setAttribute('aria-label', tr('result.needed'));
          [tr('result.allNeeded'), tr('result.one'), tr('result.two'), tr('result.more')].forEach(
            (text, i) => need.add(new Option(text, i)),
          );
          need.value = r.needed;
          need.onchange = () => {
            r.needed = +need.value;
            refine();
          };
          stats.append(need);
        }
      }
      if (!meta.matched) advice.textContent = r.ctx.must.length ? tr('result.noRequired') : tr('result.noTeams');
      else if (r.refined) {
        if (!total) advice.textContent = tr('result.filteredEmpty');
      } else if (!meta.total) {
        if (meta.closest) advice.append(tr('result.closest', { score: fmt(meta.closest.score) }));
        if (Number.isFinite(meta.minimum)) {
          if (meta.closest) advice.append(part('br', ''));
          advice.append(tr('result.increase'), flowers(meta.minimum - r.ctx.limit), tr('result.enough', { target }));
        } else if (!meta.closest) advice.textContent = tr('result.unreachable');
        if (!meta.external) advice.append(' ', tr('result.noExternal'));
      } else if (!total) advice.textContent = tr('result.noExternal');
    }
    function makeRow(raw, i) {
      const p = stale.has(r.mode) ? refreshRow(raw) : raw;
      if (!p) return part('p', 'hint', tr('result.changed'));
      const key = r.mode + '-' + p.ids.join('-') + '-' + r.section;
      const item = part('details', 'group'),
        summary = part('summary', '', points(p.score));
      if (pure) {
        const path = r.ctx.paths[p.index];
        summary.append(cardPoints(p), '　' + routeTitle(path), trait(path.target, ['person']));
      } else {
        summary.append('　' + silverLabel(p));
      }
      if (filter.weighted) summary.append(part('span', '', weightLabel(p.weight)));
      const borrower = part('span', 'borrower');
      if (p.loan) {
        const card = byId.get(p.loan);
        const icon = part('img', '');
        icon.loading = 'lazy';
        icon.src = card.image;
        icon.alt = '';
        icon.width = icon.height = 32;
        borrower.append(part('span', '', tr('loan.prefix') + loanLevel), icon, caption(card));
      } else borrower.append(tr('result.owned'));
      summary.append(borrower);
      if (!pure || state.fees) summary.append(part('strong', '', flowers(p.fee)));
      if (!pure && p.index != null) summary.append(part('span', 'coverage', coverage(r.ctx, p)));
      item.dataset.rank = i + 1;
      item.append(summary);
      function expand() {
        if (item.childElementCount === 1) item.append(rowBody(r, p, key));
        item.open = true;
      }
      summary.onclick = (e) => {
        e.preventDefault();
        if (item.open) {
          item.open = false;
          if (root.clientWidth < 690) item.lastElementChild.remove();
          r.openRows.delete(i);
        } else {
          r.openRows.add(i);
          expand();
          summary.scrollIntoView({ block: 'nearest' });
        }
      };
      if (r.openRows.has(i)) expand();
      return item;
    }
    const fragment = document.createDocumentFragment();
    r.rows.forEach((row, i) => fragment.append(makeRow(row, r.start + i)));
    host.append(fragment);
    if (!pure && !r.refined && !total && !meta.total && meta.closest)
      host.append(makeRow(meta.closest, 0));
    host.scrollTop = r.scroll;
    const pageSize = pageSizes[r.mode];
    if (total) {
      const label = part('label', 'jump', tr('page.size'));
      const size = part('input', '');
      size.type = 'number';
      size.min = 1;
      size.value = pageSize;
      size.onchange = () => {
        const value = size.valueAsNumber;
        if (!Number.isSafeInteger(value)) {
          size.value = pageSize;
          return;
        }
        const next = Math.max(1, value);
        size.value = next;
        if (next === pageSize) return;
        pageSizes[r.mode] = next;
        save();
        page(0);
      };
      label.append(size, tr('page.unit'));
      stats.append(label);
    }
    pages.hidden = total <= pageSize && !r.start && r.rows.length >= total;
    if (pages.hidden) {
      r.extend = null;
      return;
    }
    const end = () => r.start + r.rows.length;
    const prev = action(tr('page.prev'), () => page(Math.max(0, r.start - pageSize)));
    const next = action(tr('page.next'), () => page(end()));
    prev.setAttribute('aria-label', tr('page.prevLabel'));
    next.setAttribute('aria-label', tr('page.nextLabel'));
    const label = part('label', 'jump', tr('page.before')),
      input = part('input', ''),
      range = part('span', 'hint'),
      more = action('', () => {
        if (r.pendingBatch || job === r) return;
        r.target = end() + 100;
        loadMore();
      }, 'more-teams');
    input.type = 'number';
    input.min = 1;
    input.max = total;
    input.onchange = () => {
      if (input.checkValidity() && input.valueAsNumber) page(input.valueAsNumber - 1);
    };
    label.append(input, tr('page.after'));
    pages.append(prev, label, range, next);
    const stop = action(tr('page.stop'), () => {
      r.target = end();
      r.pendingBatch = null;
      updateRange();
    });
    pages.insertBefore(stop, next);
    pages.before(more);
    function updateRange() {
      prev.disabled = !r.start;
      next.disabled = more.hidden = end() >= total;
      more.disabled = !!r.pendingBatch;
      stop.hidden = !r.pendingBatch;
      pages.hidden = !r.start && end() >= total && pageSize >= total;
      more.textContent = r.pendingBatch ? tr('page.loading') : tr('page.more', { count: Math.min(100, total - end()) });
      if (document.activeElement !== input) input.value = r.start + 1;
      range.textContent = r.start + 1 + '–' + end() + ' / ' + fmt(total);
    }
    // Leave earlier titles in the DOM for native find. Only request a small
    // slice per frame, even when the requested page is very large.
    function loadMore() {
      const size = Math.min(batchSize, Math.min(total, r.target) - end());
      if (size > 0 && !r.pendingBatch && job !== r) {
        r.pendingBatch = ++batchId;
        r.worker.postMessage({ batch: r.pendingBatch, section: r.section, start: end(), size });
      }
      updateRange();
    }
    r.extend = ({ rows, start }) => {
      host.append(...rows.map((row, i) => makeRow(row, start + i)));
      r.rows.push(...rows);
      requestAnimationFrame(() => {
        if (more.isConnected && !$('#gh-result').hidden && results[state.pane] === r) loadMore();
      });
    };
    loadMore();
  }
  let batchId = 0;
  $('#gh-cases').onscroll = (e) => {
    const r = results[state.pane];
    if (r && !$('#gh-result').hidden) r.scroll = e.target.scrollTop;
  };

  const elements = new Map();
  for (const c of pool) {
    const el = document.createElement('button');
    el.className = 'unit cursor-interaction';
    el.dataset.id = c.id;
    const pic = document.createElement('span');
    pic.className = 'pic';
    const img = document.createElement('img');
    img.loading = 'lazy';
    img.src = c.image;
    img.alt = '';
    img.width = 80;
    img.height = 80;
    const tag = document.createElement('b');
    const name = part('span', 'cardname');
    const number = part('small', '', '#' + c.id);
    pic.append(img, tag);
    el.append(pic, name, number);
    $('#gh-tiles').append(el);
    elements.set(c.id, { el, tag, name, number });
  }
  function render() {
    reconcileRequired();
    const mixed = state.pane === 'mixed',
      paint = state.editor !== 'own',
      batch = state.editor === 'batch';
    const held = current();
    const eligible = cards.filter((c) => c.gold && owns(c.id)).length;
    const set = (selector, text) => ($(selector).textContent = text);
    root.lang = localized('zh-CN', 'ja');
    $('h2').lastChild.textContent = tr('app.title');
    paintLanguages();
    paintChoices();
    set('#gh-help span', tr('nav.help'));
    set('#gh-help small', tr('nav.required'));
    paintSettings(set, mixed);
    set('#gh-notice', tr('app.notice'));
    set('#gh-numbers span', tr('picker.number'));
    $('#gh-number').checked = options.showNumber;
    set('#how-title', tr('nav.help'));
    $('#sources-key').replaceChildren(tr('source.label'), keyForSources());
    $('#gh-close').setAttribute('aria-label', tr('nav.close'));
    set('[data-pane="pure"] b', tr('mode.pure'));
    set('[data-pane="mixed"] b', tr('mode.mixed'));
    $('[data-pane="pure"]').title = tr('mode.pureTip');
    set('[data-pane="mixed"] small', tr('mode.mixedTip'));
    set('[data-view="calc"]', tr('nav.calc'));
    set('[data-view="pick"]', tr('nav.cards'));
    set('[data-view="trial"]', tr('trial.tab'));
    $('.gh-dashboard').hidden = view === 'trial';
    $('#gh-trial').hidden = view !== 'trial';
    $('#gh-undo').hidden = view === 'trial';
    if (view === 'trial') trial.render();
    set('#gh-return', pinned ? tr('nav.backResults') : tr('nav.backCalc'));
    set('#gh-side-title', tr('result.pinned'));
    $('#gh-dismiss').setAttribute('aria-label', tr('result.close'));
    set('#gh-run', computed.has(state.pane) ? tr('calc.repeat') : tr('calc.run'));
    set('#scope', mixed ? tr('calc.scopeMixed') : tr('calc.scopePure'));
    const count = mixed ? held.length : eligible;
    $('#gh-summary').textContent = mixed ? tr('calc.ssrCount', { count }) : tr('calc.pureCount', { count });
    if (stale.has(state.pane) && computed.has(state.pane)) $('#gh-summary').textContent += tr('calc.changed');
    $('.gh-dashboard').classList.toggle('picking', view === 'pick');
    $('.gh-dashboard').classList.toggle('compare', view === 'pick' && !!pinned);
    $('#gh-side').hidden = view !== 'pick' || !pinned;
    $('.panes').hidden = view === 'pick';
    $('#gh-edit').hidden = view !== 'pick';
    $('.output').hidden = view === 'pick';
    for (const b of root.querySelectorAll('[data-view]'))
      b.setAttribute('aria-pressed', String(b.dataset.view === view));
    set('[data-editor="own"]', tr('picker.own'));
    set('[data-editor="tier"]', tr('picker.tier'));
    set('[data-editor="batch"]', tr('picker.batch'));
    $('#edit-tip').hidden = !paint;
    $('#edit-tip').textContent = batch ? tr('picker.batchTip') : tr('picker.tierTip');
    set('#gh-none', tr('picker.clear'));
    search.placeholder = tr('picker.placeholder');
    search.setAttribute('aria-label', tr('picker.search'));
    set('#gh-filters .hint', tr('picker.filter'));
    set('.brushes .hint', tr('picker.change'));
    $('#gh-list').setAttribute('aria-label', tr('picker.list'));
    $('.brushes').setAttribute('aria-label', tr('picker.applyLabel'));
    $('.gh-nav').setAttribute('aria-label', tr('nav.tools'));
    $('.panes').setAttribute('aria-label', tr('mode.label'));
    $('.bar .seg').setAttribute('aria-label', tr('picker.editor'));
    set('#gh-undo span', tr('picker.undo'));
    $('#gh-undo').title = tr('picker.undo');
    $('#gh-undo').setAttribute('aria-label', $('#gh-undo').title);
    set('label[for="gh-out"]', tr('input.ids'));
    set('#gh-apply', tr('input.apply'));
    set('#gh-back', tr('input.cancel'));
    $('#pure-options .cost span').replaceChildren(tr('budget.before'), flowerBadge(), tr('budget.after'));
    set('[data-rank="score"]', tr('sort.score'));
    $('[data-rank=fees]').replaceChildren(flowerBadge(tr('sort.fees')));
    set('#gh-copy-all', tr('input.copyAll'));
    entry.placeholder = tr('input.placeholder');
    for (const key of ['pane', 'editor', 'rank', 'sort'])
      for (const b of root.querySelectorAll('[data-' + key + ']'))
        b.setAttribute('aria-pressed', String(b.dataset[key] === state[key]));
    set('#gh-num', tr('picker.count', { count: held.length }));
    $('#gh-only').checked = state.goldOnly;
    $('#gh-filter').hidden = mixed;
    $('#gh-lv-filter').hidden = !paint;
    $('#gh-lv-filter').setAttribute('aria-expanded', String(!$('#gh-filters').hidden));
    set('#gh-lv-filter', tr('picker.level') + (levelFilter.size ? ' ' + levelFilter.size : ''));
    $('#gh-filters').setAttribute('aria-label', tr('picker.filterLabel'));
    for (const b of root.querySelectorAll('[data-filter-lv]'))
      b.setAttribute('aria-pressed', String(levelFilter.has(+b.dataset.filterLv)));
    set('#gh-filter span', tr('picker.pure'));
    if (view === 'pick') {
      if (!batch || !selected.size) reviewing = false;
      const term = searchTerm(search.value);
      visible = [];
      for (const c of pool) {
        const { el, tag, name, number } = elements.get(c.id);
        const has = owns(c.id),
          v = state.box[c.id];
        el.hidden = reviewing
          ? !selected.has(c.id)
          : (paint && !has) ||
            (paint && levelFilter.size > 0 && !levelFilter.has(v)) ||
            (!mixed && state.goldOnly && !c.gold) ||
            !matches(c, term);
        if (!el.hidden) visible.push(c.id);
        el.classList.toggle('absent', !has);
        el.classList.toggle('multi', batch);
        el.classList.toggle('marked', batch && selected.has(c.id));
        writeName(name, c);
        number.hidden = !options.showNumber;
        tag.textContent = has ? (paint ? 'Lv.' + v + (batch ? '' : ' ↻') : '✓ Lv.' + v) : '＋';
        tag.className = !has || v === 75 ? 'blank' : v === 100 ? 'max' : '';
        if (batch || !paint) el.setAttribute('aria-pressed', String(batch ? selected.has(c.id) : has));
        else el.removeAttribute('aria-pressed');
        const action = batch
          ? tr('picker.select')
          : paint
            ? tr('picker.next') + cycle(v)
            : has
              ? tr('picker.owned')
              : tr('picker.unowned');
        el.setAttribute(
          'aria-label',
          caption(c) + (options.showNumber ? ' #' + c.id : '') + (has ? ' Lv.' + v : '') + ' ' + action,
        );
      }
      $('#gh-empty').hidden = !!visible.length;
      set('#gh-empty', paint && !held.length ? tr('picker.noCards') : tr('picker.empty'));
      const selectedHere = visible.filter((id) => selected.has(id)).length;
      const outside = selected.size - selectedHere;
      $('#gh-tools').hidden = !batch;
      $('#gh-all').hidden = reviewing;
      $('#gh-all').disabled = selectedHere === visible.length;
      $('#gh-none').hidden = !batch;
      $('#gh-none').disabled = !selected.size;
      set('#gh-all', tr('picker.all'));
      $('#gh-review').disabled = !selected.size;
      $('#gh-review').setAttribute('aria-pressed', String(reviewing));
      set('#gh-review', reviewing ? tr('picker.back') : tr('picker.review'));
      for (const b of root.querySelectorAll('[data-tier]')) {
        b.disabled = !selected.size;
        b.setAttribute(
          'aria-label',
          tr('picker.setBefore', { count: selected.size }) + b.dataset.tier + tr('picker.setAfter'),
        );
      }
      $('.toolstatus').hidden = !batch;
      set('#batch-count', tr('picker.batchCount', { count: selected.size }));
      set('#batch-outside', outside ? tr('picker.outside', { outside }) : '');
      $('#gh-feedback').textContent = message ? message() : '';
    }
    if (!editing) {
      const text = inventoryText();
      if (entry.value !== text) {
        entry.value = text;
        entry.scrollTop = entry.scrollHeight;
        paintLevels();
      }
    }
    preview();
    if (!$('#gh-result').hidden) renderResults();
    refreshPinned();
    save();
    paintCache();
  }
  $('#gh-list').addEventListener(
    'scroll',
    () => {
      if (message) {
        message = null;
        $('#gh-feedback').textContent = '';
      }
    },
    { passive: true },
  );
  function invalidate(box) {
    if (ids.some((i) => owns(i) !== owns(i, box))) clearResults();
    else if (ids.some((i) => state.box[i] !== box[i])) {
      if (job) discard(job.mode);
      for (const key of computed) stale.add(key);
    }
  }
  function change(
    box,
    order = state.order
      .filter((i) => owns(i, box))
      .concat(
        Object.keys(box)
          .map(Number)
          .filter((i) => !owns(i)),
      ),
  ) {
    if (JSON.stringify(box) !== JSON.stringify(state.box) || order.join() != state.order.join()) {
      invalidate(box);
      undo.push({ box: state.box, order: state.order, fees: state.fees });
      if (undo.length > 20) undo.shift();
      state.box = box;
      state.order = order;
    }
  }
  entry.addEventListener('input', () => {
    paintLevels();
    preview();
  });
  function levelUp(id) {
    if (!owns(id)) return;
    const v = state.box[id],
      next = cycle(v);
    change({ ...state.box, [id]: next });
    state.fees = true;
    const c = cards.find((i) => i.id === Number(id));
    message = () => actor(c) + ' · Lv.' + v + ' → ' + next;
  }
  function resetList() {
    reviewing = false;
    message = null;
    $('#gh-list').scrollTop = 0;
    render();
  }
  search.addEventListener('input', resetList);
  $('#gh-number').addEventListener('change', (e) => {
    options.showNumber = e.target.checked;
    render();
  });
  $('#gh-only').addEventListener('change', (e) => {
    state.goldOnly = e.target.checked;
    resetList();
  });
  function reorder(mode) {
    const refresh = computed.has(mode) && !editing && !stale.has(mode) && !job;
    discard(mode);
    if (refresh) runSearch();
  }
  $('#gh-pricing').addEventListener('change', (e) => {
    state.fees = e.target.checked;
    if (!state.fees) state.rank = 'score';
    reorder('pure');
    render();
  });
  root.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    const d = b.dataset;
    if (b.id === 'gh-lang') {
      toggleMenu(menu.hidden);
      return;
    }
    if (d.locale) {
      state.lang = d.locale;
      toggleMenu(false);
      langButton.focus();
    }
    if (b.id === 'gh-dismiss') pinned = null;
    if (d.choose) choosing = choosing === d.choose ? '' : d.choose;
    if (d.foldSkills) {
      const rule = d.foldSkills;
      filter.expanded[rule] = !filter.expanded[rule];
    }
    if (b.id === 'skill-help') {
      showGuide('skills');
      return;
    }
    if (d.clearSkills) {
      filter[d.clearSkills].clear();
      invalidateSkills();
    }
    if (b.id === 'score-reset') {
      filter.weight = { ...preset };
      invalidateSkills();
    }
    if (d.act && choosing === 'people') {
      people[state.pane] = new Set(
        d.act === 'all' ? available.people : d.act === 'default' ? defaultActors : [],
      );
      discard(state.pane);
    } else if (d.act && choosing === 'map') {
      choices.map = new Set(d.act === 'all' ? available.map : d.act === 'clear' ? [] : [2]);
      clearResults();
    }
    if (b.id === 'gh-loan') {
      loanLevel = cycle(loanLevel);
      clearResults();
    }
    if (b.id === 'gh-run') runSearch();
    if (b.parentElement === tabs) {
      selectGuideTab(b);
      return;
    }
    if (b.id === 'gh-help') {
      showGuide();
      return;
    }
    if (b.id === 'gh-close') {
      $('#gh-guide').close();
      return;
    }
    if (b.id === 'gh-copy-all') {
      entry.focus({ preventScroll: true });
      entry.select();
      let ok = false;
      try {
        ok = document.execCommand('copy');
      } catch {}
      if (ok) b.focus({ preventScroll: true });
      report.textContent = ok ? tr('input.copied') : tr('input.select');
      return;
    }
    if (d.view || b.id === 'gh-return') {
      if (d.view === 'pick' && !current().length) state.editor = 'own';
      switchView(d.view || 'calc');
      return;
    }
    if (b.id === 'gh-lv-filter') {
      if ($('#gh-filters').hidden) $('#gh-filters').hidden = false;
      else {
        resetLevels();
        reviewing = false;
        message = null;
      }
    }
    if (d.filterLv) {
      const n = +d.filterLv;
      if (levelFilter.has(n)) levelFilter.delete(n);
      else levelFilter.add(n);
      message = null;
      reviewing = false;
      $('#gh-list').scrollTop = 0;
    }
    if (d.pane && state.pane !== d.pane) {
      resetLevels();
      state.pane = d.pane;
      if (choosing === 'must') choosing = '';
      $('#must-search').value = '';
      if (settings[state.pane].weighted) choosing = 'scoring';
      selected.clear();
      message = null;
      search.value = '';
      $('#gh-list').scrollTop = 0;
    }
    if (d.editor && d.editor !== state.editor) {
      if (d.editor === 'own') resetLevels();
      selected.clear();
      message = null;
      state.editor = d.editor;
    }
    if (d.rank && d.rank !== state.rank) {
      state.rank = d.rank;
      reorder('pure');
    }
    if (d.sort && d.sort !== state.sort) {
      state.sort = d.sort;
      reorder('mixed');
    }
    if (d.step) {
      const input = $('#budget');
      if (d.step === 'up') input.stepUp();
      else input.stepDown();
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    if (b.id === 'must-clear') {
      mustAdjusted[state.pane] = false;
      required[state.pane].clear();
      discard(state.pane);
    }
    if (b.id === 'cancel' && job) discard(job.mode);
    if (b.id === 'gh-review') {
      reviewing = !reviewing;
      message = null;
      $('#gh-list').scrollTop = 0;
    }
    if (b.id === 'gh-all') {
      for (const id of visible) selected.add(id);
      message = null;
    }
    if (b.id === 'gh-none') {
      selected.clear();
      message = null;
    }
    if (d.bump) levelUp(+d.bump);
    if (d.tier && state.editor === 'batch' && selected.size) {
      const next = { ...state.box },
        n = Number(d.tier);
      let count = 0;
      for (const id of selected)
        if (owns(id) && next[id] !== n) {
          next[id] = n;
          count++;
        }
      if (count) {
        change(next);
        state.fees = true;
      }
      message = () =>
        count ? tr('picker.applied', { count, level: n }) : tr('picker.already', { level: n });
      selected.clear();
    }
    if (d.id) {
      const id = +d.id;
      if (state.editor === 'batch') {
        if (selected.has(id)) selected.delete(id);
        else selected.add(id);
        message = null;
      } else if (state.editor === 'tier') levelUp(id);
      else {
        const next = { ...state.box };
        if (owns(id)) delete next[id];
        else next[id] = shared?.levels()[id] ?? 75;
        change(next);
        message = null;
      }
    }
    if (b.id === 'gh-undo' && undo.length) {
      invalidate(undo.at(-1).box);
      Object.assign(state, undo.pop());
      selected.clear();
      message = () => tr('picker.undone');
    }
    if (b.id === 'gh-apply' && pending) {
      change(pending.next, pending.order);
      if (pending.edited) state.fees = pending.order.some((id) => pending.next[id] > 75);
      selected.clear();
      search.value = '';
      message = null;
      editing = false;
      resetLevels();
      if (!current().length) state.editor = 'own';
    }
    if (b.id === 'gh-back') editing = false;
    render();
    if (b.id === 'gh-apply') entry.scrollTop = entry.scrollHeight;
    if (d.bump)
      root
        .querySelector('[data-bump="' + d.bump + '"][data-group="' + d.group + '"]')
        ?.focus({ preventScroll: true });
  });
  function refreshCollection() {
    try {
      const { next, order } = shared.read();
      invalidate(next);
      state.box = syncedBox = next;
      state.order = order;
      undo = [];
      selected.clear();
      resetLevels();
    } catch {
      cacheState = 'invalid';
    }
  }
  restore();
  if (cacheState === 'ok') {
    shared = collection(io, localStorage);
    refreshCollection();
    window.addEventListener('storage', (event) => {
      if (event.key !== collectionKey) return;
      refreshCollection();
      render();
    });
  }
  if (settings[state.pane].weighted) choosing = 'scoring';
  root.hidden = false;
  loading.remove();
  render();
  if (!readGuidePreference()) showGuide();
}
