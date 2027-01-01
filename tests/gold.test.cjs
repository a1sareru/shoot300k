'use strict';
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const index = require('../public/data/card_index.json');
let data;
const box = (ids, lv = 75) => Object.fromEntries(ids.map((i) => [i, lv]));
let rules, createContext, golden, mixed, io;
before(async () => {
  rules = await import('../gold/js/rules.mjs');
  const { plannerData } = await import('../gold/js/cards.mjs');
  data = plannerData(index);
  // Freeze the loan pool for exact historical combination counts only.
  const baseline = { ...data, cards: data.cards.filter(c => c.id <= 1647) };
  createContext = (opts) => rules.createContext(baseline, opts);
  ({ golden } = await import('../gold/js/golden.mjs'));
  mixed = await import('../gold/js/mixed.mjs');
  io = (await import('../gold/js/inventory.mjs')).inventory(data);
});

test('every playable ID imports from the shared index, including levels for new SSRs', () => {
  const all = Object.keys(index.cards).map(Number);
  const ssr = all.filter(id => index.cards[id].rarity === 4);
  const levels = '95:' + ssr.join(',');
  const { next, order } = io.parse(all.join(','), levels);
  assert.deepEqual(io.format(next, order), { ids: all.join(','), levels });
  const ctx = rules.createContext(data, { box: next });
  assert.deepEqual(ctx.cards.map(c => c.id), ssr);
  for (const c of ctx.cards) {
    const src = index.cards[c.id];
    assert.equal(c.gold, !!(index.goldTypes[src.gold75] && index.goldTypes[src.gold100]));
    assert.deepEqual(c.skills.map(s => s[0]), src.skills);
  }
});

test('old ID list stays round-trippable, including non-SSRs, with independent level replacement', () => {
  const first = io.parse('84，560,893,1071,1027,1646,129,4,84', '80：84、893；95:1071;80:84');
  const strings = io.format(first.next, first.order);
  assert.deepEqual(strings, { ids: '84,560,893,1071,1027,1646,129,4', levels: '80:84,893;95:1071' });
  const context = vm.createContext({ document: { addEventListener() {} } });
  vm.runInContext(fs.readFileSync(require.resolve('../classic/js/utils.js'), 'utf8'), context);
  assert.deepEqual([...context.parseOwned(strings.ids)], first.order);
  const changed = io.parse('4,84,560,1,2,6', undefined, first.next);
  assert.deepEqual(changed.next, { 4: null, 84: 80, 560: 75, 1: null, 2: null, 6: 75 });
  assert.equal(io.parse('84', '', changed.next).next[84], 75);
  assert.equal(io.parse('84,90', '90:84').next[90], 75);
  for (const bad of ['80:4', '80:6', '80:84;90:84', '79:84', '100:', '80:84,', '100::84'])
    assert.throws(() => io.parse('4,84', bad));
  for (const bad of ['1,,6', '3.4', '-4', '0', '99999999', '']) assert.throws(() => io.parse(bad, '85:84'));
});

test('Chinese import errors distinguish unknown, unowned and non-SSR cards', async () => {
  const {translate} = await import('../gold/js/i18n.mjs');
  const tr = (key, params) => translate(require('../gold/lang/zh.json'), key, params);
  for (const [ids, levels, reason] of [
    ['84,,4', '', /缺少卡号/],
    ['８４', '', /半角数字/],
    ['999999', '', /999999.*持有卡号/],
    ['84', '80:999999', /999999.*右侧/],
    ['84', '80:90', /持有卡号.*没有 90 号卡/],
    ['84,4', '80:4', /4 号卡不是 SSR/],
    ['84', '80:84;95:84', /84 号卡指定了多个等级/],
    ['84', '79:84', /79:84.*75、80、85、90、95、100.*80:1075,90;95:893;100:114/],
  ]) assert.throws(() => io.parse(ids, levels, {}, tr), reason);
  const preview = io.parse('84,90', '85:90', {84: 100, 90: 75}, tr);
  assert.doesNotMatch(preview.text, /未列出的卡/);
  assert.match(io.parse('84', undefined, preview.next, tr).text, /移除 1 张.*未列出的卡/);
  assert.match(preview.text, /等级变更 2 张.*其中 1 张回到 Lv\.75/);
});

test('card, growth order, silver and skill regressions', () => {
  const ctx = createContext({});
  assert.ok(ctx.cards.length >= 838);
  assert.equal(ctx.cards.filter((c) => c.id <= 1647 && c.gold).length, 116);
  for (const i of [382, 383, 384]) assert.equal(ctx.byId[i].gold, false);
  for (const i of [1027, 1033, 1589, 1594, 1642, 1646]) assert.equal(ctx.byId[i].gold, true);
  assert.deepEqual(ctx.byId[1552].tags, ['33', '180', '346']);
  assert.deepEqual(ctx.byId[1553].tags, ['7', '185', '335']);
  for (const [id, name] of [
    [1552, '真心'],
    [1553, '威厳'],
    [829, '真心'],
  ])
    assert.equal(data.goldTypes[ctx.byId[id].b][1], name);
  assert.equal(data.specialNames[ctx.byId[1042].a], '紅焔');
  assert.equal(ctx.byId[552].skills[0][0], '事件发生率-2');
  assert.equal(ctx.byId[1521].skills[1][0], '事件发生率-1');
  assert.match(ctx.byId[1521].skills[1][1], /キャラエピソード発生率が\+60%/);
  assert.deepEqual(rules.sameGold.slice(3), [1500, 9000, 37500]);
  assert.deepEqual(rules.sameSilver.slice(3), [1000, 5500, 19500, 57000, 150000]);
  assert.equal(rules.score(15), 13000);
  assert.equal(rules.score(31), 42500);
  assert.equal(rules.score(1 | (1 << 5) | (1 << 10)), 5000);
});

test('GoldenHelper default, paging, representative cards and exact threshold', () => {
  const ctx = createContext({ box: box([84, 560, 893, 1071]) });
  const r = golden(ctx);
  assert.deepEqual(r.meta.directory, [
    { value: 969000, count: 18, start: 0 },
    { value: 968000, count: 3, start: 18 },
  ]);
  const first = r.page(0, 1)[0];
  assert.equal(first.loan, 12);
  assert.equal(ctx.paths[first.index].target, '誠実');
  assert.deepEqual(first.parts, { base: 18000, cross: 900000, same: 51000, total: 969000 });
  assert.equal(r.page(16, 20).length, 5);
  assert.equal(golden(createContext({ box: ctx.box, threshold: 969000 })).meta.total, 18);
  assert.equal(golden(createContext({ box: ctx.box, threshold: 969001 })).meta.total, 0);
  assert.equal(golden(createContext({ box: ctx.box, allowLoan: false })).meta.total, 0);
  for (const [ids, n] of [
    [[6, 12, 18, 24], 0],
    [[84, 560, 893, 1071, 1075], 104],
    [[84, 560, 893, 1071, 1027, 1646, 129, 4], 45],
  ]) {
    assert.equal(golden(createContext({ box: box(ids) })).meta.total, n);
  }
});

test('required equivalent card, guest level and independent skill conditions', () => {
  const cfg = { box: box([84, 560, 893, 1071]), must: [66], threshold: 0 };
  const r = golden(createContext(cfg));
  assert.equal(r.meta.total, 1);
  assert.equal(r.page(0, 1)[0].loan, 66);
  assert.equal(golden(createContext({ ...cfg, must: [66, 18] })).meta.total, 0);
  const filter = { all: ['特性-2'], some: ['属性-1', '体力-1'], weighted: true, weight: { '特性-2': 3 } };
  const row = golden(createContext({ ...cfg, filter })).page(0, 1)[0];
  assert.ok(row.weight >= 3);
  assert.equal(golden(createContext({ ...cfg, filter: { ...filter, some: ['体力-1'] } })).meta.total, 0);
  assert.equal(golden(createContext({ ...cfg, filter: { all: ['特性-2', '属性-1'] } })).meta.total, 1);
  assert.equal(golden(createContext({ ...cfg, filter: { some: [] } })).meta.total, 1);
  const oz = { box: box([30, 114, 378, 381]), must: [827], maps: [1], people: ['Rutile'] };
  assert.equal(golden(createContext(oz)).page(0, 1)[0].score, 1144500);
  assert.ok(golden(createContext({ ...oz, loanLevel: 75 })).page(0, 1)[0].score < 1144500);
});

test('gold costs skip a duplicate Lv.100 unlock and use the selected route', () => {
  const cfg = {
    box: box([84, 381, 560, 893, 1071], 95),
    people: ['Arthur'],
    threshold: 800000,
    fees: true,
    allowLoan: false,
    rank: 'fees',
  };
  const r = golden(createContext(cfg)),
    p = r.page(0, 1)[0];
  assert.equal(p.score, 813500);
  assert.equal(p.fee, 4);
  assert.deepEqual(p.upgrades, [84, 381, 893, 1071]);
  assert.equal(r.meta.directory[0].value, 4);
  for (const fees of [true, false]) {
    const search = (limit) => golden(createContext({ ...cfg, fees, limit }));
    assert.equal(search(4).meta.total, 1);
    assert.equal(search(3).meta.total, 0);
    assert.deepEqual(search(0).meta.directory, []);
  }
  assert.equal(golden(createContext({ ...cfg, box: box(Object.keys(cfg.box), 100), limit: 0 })).meta.total, 1);
});

test('one route at a time, original Japanese option numbers, and guaranteed subsets', () => {
  const opts = { box: { 114: 100, 449: 75, 1475: 75, 1644: 75 } };
  for (const [options, one, fresh] of [
    [{}, 4, 8],
    [{ people: ['Arthur'] }, 3, 7],
    [{ maps: [1], people: ['Rutile'] }, 4, 8],
  ]) {
    const ctx = createContext({ ...opts, ...options });
    const p = mixed.plans(ctx, [114, 449, 1475, 1644, 1075]).find((p) => !p.fee);
    assert.equal(p.score, 329500);
    const route = mixed.routeEvaluator(ctx)(p);
    assert.deepEqual([route.min, route.any, route.wins, route.ways], [1, 2, one, fresh]);
    const tags = ctx.paths[route.index].tags;
    const details = mixed.externalDetails(ctx, { ...p, ...route });
    assert.equal(details.singles.length, one);
    let largestFailure = 0;
    for (let mask = 0; mask < 1 << tags.length; mask++) {
      const extras = tags.filter((t, i) => mask & (1 << i) && !(p.mask & ctx.bits[t]));
      if (p.flat + rules.score(extras.reduce((m, t) => m | ctx.bits[t], p.mask)) < 350000)
        largestFailure = Math.max(largestFailure, extras.length);
    }
    assert.equal(details.any, largestFailure + 1);
    if (!options.people) assert.equal(details.any, 2);
    if (options.maps) {
      assert.equal(ctx.paths.length, 2);
      assert.deepEqual(
        ctx.paths.map((path) => path.events.find((e) => e.kind === 'person' && e.choice).choice),
        [1, 3],
      );
      for (const path of ctx.paths) {
        assert.ok(path.events.some((e) => e.title === 'スポットにいた魔法使い' && e.optionJa === 'やめておく'));
        assert.ok(path.events.some((e) => e.trait === '神秘'));
        assert.equal(path.events.filter((e) => e.kind === 'person' && e.choice).length, 1);
      }
    }
  }
});

test('mixed requires every selected card in both sections, including the borrowed slot', () => {
  const owned = { 114: 100, 449: 75, 1475: 75, 1644: 75 };
  const must = [114, 449, 1475, 1644, 1075];
  const search = (ids, allowLoan = true) => mixed.mixed(createContext({ box: owned, must: ids, allowLoan }));
  const result = search(must);
  assert.equal(result.meta.matched, 1);
  for (const section of ['direct', 'external']) {
    const rows = result.page(0, 10, section);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].loan, 1075);
    assert.deepEqual(new Set(rows[0].ids), new Set(must));
  }
  assert.equal(search([1075, 12]).meta.matched, 0);
  assert.equal(search(must, false).meta.matched, 0);
});

test('budget, shortage, alternative plans, maximum-level same-card loans and score-independent sorting', () => {
  const cfg = { box: { 114: 100, 449: 75, 1475: 75, 1644: 75 } };
  const r = mixed.mixed(createContext(cfg)),
    p = r.page(0, 1)[0];
  assert.equal(p.score, 352500);
  assert.equal(p.fee, 5);
  assert.equal(p.loan, 1075);
  assert.deepEqual(p.upgrades, [449]);
  const zero = mixed.mixed(createContext({ ...cfg, limit: 0 }));
  assert.equal(zero.meta.total, 0);
  assert.equal(zero.meta.minimum, 5);
  assert.ok(zero.meta.external > 0);
  assert.ok(zero.page(0, 20, 'external').every((x) => x.fee === 0));
  assert.equal(mixed.mixed(createContext({ ...cfg, allowLoan: false })).meta.matched, 0);
  const all = { box: { ...cfg.box, 1075: 75 } };
  const owned = mixed.mixed(createContext(all));
  assert.equal(owned.meta.minimum, 5);
  assert.equal(mixed.mixed(createContext({ ...all, allowLoan: false })).meta.minimum, 10);
  assert.equal(mixed.mixed(createContext({ ...all, loanLevel: 95 })).meta.minimum, 10);
  const a = { weight: 3, fee: 2, score: 351000 },
    b = { weight: 4, fee: 3, score: 370000 };
  assert.ok(mixed.compareMixed('fees')(a, b) < 0);
  assert.ok(mixed.compareMixed('skill')(a, b) > 0);
  assert.equal(mixed.compareMixed('skill')(a, { ...a, score: 380000 }), 0);
  const easy = { ...b, any: 2, min: 2, wins: 10, ways: 10 };
  const picky = { ...a, any: 3, min: 1, wins: 1, ways: 5 };
  for (const sort of ['fees', 'skill']) {
    const compare = mixed.compareMixed(sort, true);
    assert.ok(compare(easy, picky) < 0);
    assert.ok(compare(picky, { ...easy, any: 3, wins: 8 }) < 0);
    assert.ok(compare({ ...picky, wins: 2, ways: 5 }, { ...picky, wins: 3, ways: 8 }) < 0);
    assert.equal(compare({ ...easy, min: 1, wins: 2, ways: 6 }, { ...picky, any: 2, ways: 3 }), mixed.compareMixed(sort)(b, a));
  }
});

test('map names and both fixed Rutile rewards survive import', () => {
  const { maps, characters } = data.wiki;
  assert.equal(maps.find((m) => m.id === 20).nameJa, 'レイタ山脈');
  const city = maps.find((m) => m.id === 21);
  assert.equal(city.nameJa, '雲の街');
  assert.deepEqual(city.success, ['愛情', '再生', '高潔']);
  assert.deepEqual(
    characters.Rutile.flatMap((e) => e.gold)
      .filter((g) => !g.choice)
      .map((g) => g.trait)
      .sort(),
    ['神秘', '高貴'].sort(),
  );
});

test('production loads the existing visit counter once, local previews do not', () => {
  const html = fs.readFileSync(require.resolve('../gold/index.html'), 'utf8');
  const snippet = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  for (const [protocol, hostname, expected] of [
    ['https:', 'example.org', 1],
    ['http:', '127.0.0.1', 0],
    ['https:', 'localhost', 0],
  ]) {
    const scripts = [];
    vm.runInNewContext(snippet, {
      location: { protocol, hostname },
      document: {
        createElement: () => ({ dataset: {} }),
        head: {
          append(el) {
            scripts.push(el);
          },
        },
      },
    });
    assert.equal(scripts.length, expected);
    if (expected) {
      assert.equal(scripts[0].dataset.goatcounter, 'https://krkr.goatcounter.com/count');
      assert.equal(scripts[0].src, 'https://gc.zgo.at/count.js');
    }
  }
});

test('the castle preset has a non-overlapping route for every member', () => {
  const ctx = createContext({});
  for (const name of rules.defaultActors) {
    assert.ok(
      ctx.paths.some((p) => p.person === name && p.tags.length === 8),
      name,
    );
  }
  assert.ok(ctx.paths.some((p) => p.person === 'Cain' && p.tags.length === 7));
  assert.equal(new Set(createContext({ people: [] }).paths.map((p) => p.person)).size, 21);
});

test('pink silver contributes only its base points once even when repeated', () => {
  const ids = [129, 130, 131, 132, 114];
  const ctx = createContext({ box: box(ids), allowLoan: false });
  const getFlat = () => mixed.plans(ctx, ids).find((p) => p.fee === 0).flat;
  const actual = getFlat();
  for (const id of ids.slice(0, 4)) {
    assert.deepEqual(ctx.byId[id].pinkSilver, ['104']);
    ctx.byId[id].pinkSilver = [];
  }
  assert.equal(actual - getFlat(), 600);
});

test('mixed skills require both enabled groups and ignore saved selections in paused groups', () => {
  const cfg = { box: box([491, 914, 997, 12, 1297]), maps: [2], people: ['White'], allowLoan: false };
  const matches = (all, some, enabled = { all: true, some: true }) =>
    mixed.mixed(createContext({ ...cfg, filter: { all, some, enabled } })).meta.matched;
  assert.equal(matches(['休息-1'], ['成功率-1', '属性-1']), 1);
  assert.equal(matches(['休息-1'], ['成功率-1']), 0);
  assert.equal(matches(['休息-1'], ['成功率-1'], { all: true, some: false }), 1);
  assert.equal(matches(['成功率-1'], ['休息-1']), 0);
  assert.equal(matches(['成功率-1'], ['休息-1'], { all: false, some: true }), 1);
  assert.equal(matches(['成功率-1'], ['成功率-1'], { all: false, some: false }), 1);
  assert.equal(matches(['休息-1', '成功率-1'], []), 0);
  assert.equal(matches([], []), 1);
});

test('trait caps use OR on the same fresh traits as the displayed thresholds', () => {
  const ctx = createContext({
    box: { ...box([491, 914, 997]), 12: 100, 1297: 100 },
    maps: [2], people: ['White'], allowLoan: false, limit: 0,
  });
  const [plan] = mixed.mixed(ctx).page(0, 1, 'external');
  const path = ctx.paths[plan.index];
  const mask = ctx.masks[plan.index];
  const single = { ...ctx, paths: [path], masks: [mask] };
  const fresh = mask & ~plan.mask;
  const seen = new Set();
  for (let gap = 500; gap <= rules.score(mask | plan.mask) - rules.score(plan.mask); gap += 500) {
    const p = { ...plan, index: 0, flat: rules.TARGET - gap - rules.score(plan.mask) };
    let min = Infinity, any = 1;
    for (let bits = fresh; bits; bits = (bits - 1) & fresh) {
      if (p.flat + rules.score(p.mask | bits) >= rules.TARGET) min = Math.min(min, rules.count(bits));
      else any = Math.max(any, rules.count(bits) + 1);
    }
    const details = mixed.externalDetails(single, p);
    assert.deepEqual([details.min, details.any], [min, any]);
    const key = min + '/' + any;
    if (seen.has(key)) continue;
    seen.add(key);
    for (let a = 0; a <= 5; a++) for (let b = 0; b <= 5; b++) {
      const evaluate = mixed.routeEvaluator({ ...single, traitLimits: { min: a, any: b } });
      assert.equal(!!evaluate(p), (!a && !b) || min <= a || any <= b, key + ' caps ' + a + '/' + b);
    }
  }
  for (const key of ['1/3', '2/3', '3/3', '3/4']) assert.ok(seen.has(key), key);

  // With a single existing gold trait, a second adds 1,000 and a third
  // adds at least another 1,000. A duplicate must not spoil the guarantee.
  const pair = { index: 0, mask: mask & -mask, flat: rules.TARGET - 2500 };
  const details = mixed.externalDetails(single, pair);
  assert.deepEqual([details.min, details.any], [2, 2]);
  assert.ok(mixed.routeEvaluator({ ...single, traitLimits: { min: 1, any: 2 } })(pair));
});

test('the bilingual White example uses only the five new traits', () => {
  const ctx = createContext({
    box: { ...box([491, 914, 997]), 12: 100, 1297: 100 },
    maps: [2], people: ['White'], allowLoan: false, limit: 0,
  });
  const [plan] = mixed.mixed(ctx).page(0, 1, 'external');
  const path = ctx.paths[plan.index];
  assert.equal(path.locationData.nameJa, 'グランヴェル城');
  assert.deepEqual([plan.score, path.tags.length, plan.wins, plan.ways], [325000, 8, 1, 5]);
  const { singles, pairs, fresh, any } = mixed.externalDetails(ctx, plan);
  assert.deepEqual([fresh.length, any], [5, 3]);
  assert.deepEqual(singles, ['優雅']);
  assert.deepEqual(pairs, [['自然', '勇気'], ['自然', '残酷'], ['勇気', '残酷']]);
  const points = names => plan.flat + rules.score(names.reduce(
    (mask, name) => mask | ctx.bits[data.wiki.traitIds[name]], plan.mask,
  ));
  assert.equal(points(singles), 354500);
  assert.deepEqual(pairs.map(points), [353000, 353000, 353000]);
  for (const [lang, counts] of [
    ['ja', ['5種類', 'どれでも3種類', '最少1種類', '3通り']],
    ['zh', ['5 种', '任选 3 种', '最少 1 种', '3 组']],
  ]) {
    const text = require('../gold/lang/' + lang + '.json')['help.requirementsText'];
    for (const word of ['325,000', '354,500', '353,000', '{both}', ...counts,
      ...singles, ...pairs.map(pair => pair.join('＋'))]) assert.ok(text.includes(word), lang + ' ' + word);
  }
});

test('planner dictionaries cover UI keys and supply only known interpolation parameters', async () => {
  const zh = require('../gold/lang/zh.json'), ja = require('../gold/lang/ja.json');
  const {translate} = await import('../gold/js/i18n.mjs');
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(ja).sort());
  const used = new Set(['help.notices']);
  for (const filename of ['app', 'inventory', 'trialView']) {
    const source = fs.readFileSync(require.resolve('../gold/js/' + filename + '.mjs'), 'utf8');
    for (const match of source.matchAll(/\btr\(\s*'([^']+)'(?:,\s*\{([^}]*)\})?/g)) {
      const [, key, args = ''] = match;
      used.add(key);
      const params = Object.fromEntries(args.split(',').filter(x => x.trim()).map(x => [x.split(':')[0].trim(), 1]));
      for (const messages of [zh, ja]) assert.equal(typeof translate(messages, key, params), 'string');
    }
  }
  assert.deepEqual([...used].sort(), Object.keys(zh).sort());
  for (const messages of [zh, ja]) {
    assert.ok(messages['help.notices'].every(line => line.text.trim()));
    assert.ok(translate(messages, 'input.invalidId', {value: '$&{id}'}).includes('$&{id}'));
  }
  assert.throws(() => translate(zh, 'missing'));
  assert.throws(() => translate(ja, 'input.invalidId'));
});

test('merge old collections once, retain removed levels and respect explicit resets', async () => {
  const { collection, storageKey, splitBackup } = await import('../gold/js/inventory.mjs');
  const data = new Map([
    [storageKey, JSON.stringify({ ids: '84,4', levels: '95:84' })],
    ['cardInput', '4,560'],
  ]);
  const storage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
  const first = collection(io, storage);
  assert.deepEqual(first.read().order, [84, 4, 560]);
  const second = collection(io, storage);
  assert.equal(second.read().next[84], 95);
  first.write({}, []);
  assert.throws(() => second.write({}, []), /changed/);
  assert.deepEqual(second.read().order, []);
  assert.equal(io.parse('84', undefined, second.levels()).next[84], 95);
  const pair = splitBackup('84|-');
  const reset = io.parse(pair.ids, pair.levels, second.levels());
  second.write(reset.next, reset.order);
  assert.equal(first.read().next[84], 75);
  assert.equal(first.levels()[84], undefined);
});

test('trial starts with the actual plan levels, without collecting suggested EP rewards', async () => {
  const { importTrial, makeScorer, restoreTrial, rewards, toggleReward } = await import('../gold/js/trial.mjs');
  const byId = new Map(data.cards.map(c => [c.id, c]));
  const calculate = makeScorer(data, byId);
  const owned = { 114: 100, 449: 75, 1475: 80, 1644: 95 };
  const plan = { ids: [114, 1075, 449, 1475, 1644], loan: 1075, upgrades: [] };
  const path = rules.routes(data.wiki, [2], ['White'])[0];
  const trial = importTrial(plan, path, owned, 100, data.wiki);
  assert.deepEqual(trial.slots.map(s => s.level), [100, 75, 80, 95, 100]);
  assert.equal(trial.slots[4].id, 1075);
  assert.equal(trial.person, 'White');
  assert.equal(trial.map, 2);
  assert.deepEqual(trial.taken, []);
  const list = rewards(data.wiki, trial);
  const options = list.filter(r => r.kind === 'person' && r.choice);
  assert.equal(options.length, 2);
  assert.ok(trial.recommended.includes(options[0].key));
  const base = calculate(trial.slots);
  assert.deepEqual([base.baseGold, base.same, base.cross, base.baseSilver, base.silverSame, base.total],
    [7000, 1500, 12000, 9000, 300000, 329500]);
  trial.taken = toggleReward([list[0].key], list, options[0]);
  trial.taken = toggleReward(trial.taken, list, options[1]);
  assert.deepEqual(trial.taken, [list[0].key, options[1].key]);
  assert.deepEqual(restoreTrial(JSON.parse(JSON.stringify(trial)), data.wiki, byId, owned), trial);
  trial.taken = toggleReward(trial.taken, list, options[1]);
  assert.deepEqual(trial.taken, [list[0].key]);
  const upgraded = importTrial({ ...plan, upgrades: [449] }, null, owned, 100, data.wiki);
  assert.equal(calculate(upgraded.slots).total, 352500);
  assert.equal(owned[449], 75);
  assert.equal(upgraded.map, null);
});

test('trial deduplicates card, friend and EP sources and counts pink gold and silver once', async () => {
  const { makeScorer, restoreTrial, importTrial } = await import('../gold/js/trial.mjs');
  const byId = new Map(data.cards.map(c => [c.id, c]));
  const calculate = makeScorer(data, byId);
  const card = { id: 129, level: 75, missed: [] };
  const friend = { ...card, level: 100 };
  assert.equal(calculate([card]).total, 2800);
  assert.equal(calculate([card, friend]).total, 3800);
  assert.equal(calculate([card, friend], ['24', '24']).total, 3800);
  friend.missed = ['24', '104'];
  assert.equal(calculate([card, friend]).total, 2800);
  assert.equal(calculate([card, friend], ['24']).total, 3800);
  card.missed = ['104'];
  assert.equal(calculate([card, friend]).total, 2200);
  const ids = [114, 449, 1475, 1644, 1075];
  const owned = box(ids);
  const trial = importTrial({ ids, upgrades: [], loan: null }, null, owned, 100, data.wiki);
  assert.equal(trial.friend, false);
  assert.deepEqual(trial.slots.map(s => s.level), [75, 75, 75, 75, 75]);
  trial.slots[4] = { ...trial.slots[0], level: 90 };
  assert.equal(restoreTrial(trial, data.wiki, byId, owned).slots[4], null);
  trial.friend = true;
  assert.equal(restoreTrial(trial, data.wiki, byId, owned).slots[4].level, 90);
});

test('trial recommendations reproduce each route without selecting any rewards on import', async () => {
  const { importTrial, rewards } = await import('../gold/js/trial.mjs');
  const ids = [114, 449, 1475, 1644, 1075];
  const plan = { ids, loan: 1075, upgrades: [] };
  for (const path of rules.routes(data.wiki, [], [])) {
    const trial = importTrial(plan, path, box(ids), 95, data.wiki);
    assert.deepEqual(trial.taken, []);
    const tags = rewards(data.wiki, trial)
      .filter(r => !r.choice || trial.recommended.includes(r.key))
      .map(r => r.id);
    assert.deepEqual(new Set(tags), new Set(path.tags));
  }
});

test('trial totals agree with mixed scores for every upgrade subset and loan position', async () => {
  const { makeScorer, planSlots } = await import('../gold/js/trial.mjs');
  const ids = [114, 449, 1475, 1644, 1075];
  const ctx = createContext({ box: box(ids, 80), loanLevel: 95 });
  const calculate = makeScorer(data, new Map(data.cards.map(c => [c.id, c])));
  for (const loan of [null, ...ids]) {
    for (const plan of mixed.plans(ctx, ids, loan)) {
      const slots = planSlots(plan, ctx.box, ctx.loanLevel);
      assert.equal(calculate(slots).total, plan.score);
    }
  }
});

test('the guide example drops below 300k when any one of its ten gold traits is missed', async () => {
  const { makeScorer } = await import('../gold/js/trial.mjs');
  const ids = [90, 126, 914, 937, 1471];
  const ctx = createContext({ box: box(ids, 100), allowLoan: false, target: 300000 });
  const [plan] = mixed.mixed(ctx).page(0, 1);
  assert.equal(plan.score, 334500);
  const calculate = makeScorer(data, new Map(ctx.cards.map(c => [c.id, c])));
  const slots = ids.map(id => ({ id, level: 100, missed: [] }));
  const full = calculate(slots);
  assert.equal(full.total, plan.score);
  assert.deepEqual(rules.silverCounts(data, full.silver), [7, 2, 0, 4, 2]);
  assert.equal(full.gold.size, 10);
  for (const tag of full.gold.keys()) {
    assert.equal(calculate(slots.map(slot => ({ ...slot, missed: [tag] }))).total, 285500);
  }
});

test('target teams outside 7+7 respect card floor, requested target, loan, levels and budget', async () => {
  const ids = [6, 24, 379, 1593, 1412];
  const cfg = { box: box(ids, 100), people: ['White'], allowLoan: false };
  const run = opts => mixed.mixed(createContext({ ...cfg, ...opts }));
  const ctx = createContext(cfg);
  const [p] = mixed.mixed(ctx).page(0, 1, 'external');
  assert.equal(p.score, 329500);
  assert.deepEqual(mixed.externalDetails(ctx, p).singles, ['残酷', '誠実', '正義']);
  assert.equal(run({ minScore: 329501 }).meta.matched, 0);
  assert.equal(run({ minScore: 329500, target: 329500 }).meta.total, 1);
  const higher = createContext({ ...cfg, target: 370000 });
  const [q] = mixed.mixed(higher).page(0, 1, 'external');
  assert.deepEqual(mixed.externalDetails(higher, q).singles, ['残酷', '誠実']);
  const owned = box(ids.slice(0, 4), 100);
  assert.equal(run({ box: owned, must: ids, allowLoan: true }).page(0, 1, 'external')[0].loan, 1412);
  const low = { ...cfg.box, 6: 95 };
  assert.equal(run({ box: low, limit: 0, minScore: 329500 }).meta.matched, 0);
  assert.equal(run({ box: low, limit: 1, minScore: 329500 }).page(0, 1, 'external')[0].fee, 1);
  assert.throws(() => run({ minScore: 299999 }), RangeError);
});

test('target search matches exhaustive five-card trials including three, four and five dual-gold teams', async () => {
  const { makeScorer } = await import('../gold/js/trial.mjs');
  const ids = [561, 966, 1591, 167, 1004, 12, 1526, 495, 490, 1589, 378, 399, 707, 794, 902, 6, 24, 379, 1593, 1412];
  const ctx = createContext({ box: box(ids, 100), allowLoan: false, target: 300000 });
  const calculate = makeScorer(data, new Map(ctx.cards.map(c => [c.id, c])));
  const expected = [], key = team => team.slice().sort((a, b) => a - b).join(',');
  function choose(start, team) {
    if (team.length < 5) {
      for (let i = start; i < ids.length; i++) choose(i + 1, team.concat(ids[i]));
      return;
    }
    const { total } = calculate(team.map(id => ({ id, level: 100, missed: [] })));
    if (total >= 300000) expected.push([key(team), total]);
  }
  choose(0, []);
  const result = mixed.mixed(ctx);
  assert.equal(result.meta.external, 0);
  const actual = result.page(0, result.meta.total).map(p => [key(p.ids), p.score]);
  assert.deepEqual(actual.sort(), expected.sort());
  for (const total of [300500, 301000, 302000, 329500]) assert.ok(actual.some(row => row[1] === total));
});

test('unlimited training shows a winning example and result filters can be reset', () => {
  const ctx = createContext({ box: box([167, 399, 707, 794, 902], 100), people: [], allowLoan: false });
  const result = mixed.mixed(ctx);
  const [p] = result.page(0, 1, 'external');
  const { min, any, example } = mixed.externalDetails(ctx, p);
  assert.deepEqual([min, any, example.length], [3, 4, 3]);
  const mask = example.reduce((m, name) => m | ctx.bits[data.wiki.traitIds[name]], p.mask);
  assert.ok(p.flat + rules.score(mask) >= ctx.target);
  for (const [floor, needed, n] of [[300000, 1, 0], [300000, 3, 1], [320000, 0, 0], [300000, 0, 1]]) {
    result.filter(floor, needed);
    assert.equal(result.meta.external, n);
    assert.equal(result.page(0, 1, 'external').length, n);
  }
});

test('route selection matches exhaustive fresh subsets on all maps, with or without limits', () => {
  const ids = [114, 449, 1475, 1644, 1075];
  for (const traitLimits of [{ min: 0, any: 0 }, { min: 1, any: 3 }]) {
    const ctx = createContext({ box: box(ids), maps: [], people: [], allowLoan: false, traitLimits });
    const evaluate = mixed.routeEvaluator(ctx);
    for (const p of mixed.plans(ctx, ids)) {
      if (p.score >= ctx.target) continue;
      const ranks = [];
      for (const [index, path] of ctx.masks.entries()) {
        const extra = path & ~p.mask;
        const ways = [], wins = [];
        let min = Infinity, any = 1;
        for (let bits = extra; bits; bits = (bits - 1) & extra) {
          const n = rules.count(bits);
          ways[n] = (ways[n] || 0) + 1;
          if (p.flat + rules.score(p.mask | bits) >= ctx.target) {
            wins[n] = (wins[n] || 0) + 1;
            min = Math.min(min, n);
          } else any = Math.max(any, n + 1);
        }
        if (!Number.isFinite(min)) continue;
        if ((traitLimits.min || traitLimits.any) && min > traitLimits.min && any > traitLimits.any) continue;
        ranks.push({ index, min, any, wins: wins[min], ways: ways[min], potential: rules.score(path | p.mask) });
      }
      ranks.sort((a, b) => a.any - b.any || a.min - b.min ||
        b.wins / b.ways - a.wins / a.ways || b.potential - a.potential);
      assert.deepEqual(evaluate(p), ranks[0] || null);
    }
  }
});
