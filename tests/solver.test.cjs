"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const Solver = require("../classic/js/solver.js");
const generateGroups = require("../classic/js/generate.js");
const {cards, traits} = require("../public/data/card_index.json");

const dir = process.env.SOLUTIONS_DIR || path.join(__dirname, "../solutions");
const read = name => JSON.parse(fs.readFileSync(path.join(dir, name), "utf8"));
const groups = Solver.prepare(read("full_solution.json"), cards);

// Keep the acceptance cases at their original card pool size. A future
// release can introduce new borrowers, and thus more valid groups.
const snapshot = groups.filter(g => g.q.every(id => id <= 1646))
    .map(g => ({ ...g, a: g.a.filter(id => id <= 1646) })).filter(g => g.a.length);
const run = (ids, options) => Solver.solve(snapshot, cards, new Set(ids), options);

test("live generation reproduces every built group, candidate and tie break", () => {
    const live = Solver.orderGroups(generateGroups(cards, traits));
    const reference = Solver.orderGroups(Solver.prepare(read("full_solution.json"), cards));
    assert.equal(live.length, reference.length);
    for (let i = 0; i < live.length; i++) assert.deepEqual(live[i], reference[i], "Group " + i);
});

test("unsupported trait distributions fail instead of giving partial solutions", () => {
    assert.throws(() => generateGroups(cards, {}), /trait table/);
    assert.throws(() => generateGroups({}, traits), /Empty solution/);
    for (const tags of [[7], [7, 7], [7, 8, 9], [7, 8, 9, 179], [7, 99999]]) {
        assert.throws(() => generateGroups({...cards, 1: {tags}}, traits));
    }
});

test("transferred batches reproduce scores, tied candidates, missing cards and order", () => {
    const all = new Set(Object.keys(cards).map(Number));
    const cases = [
        [new Set(), {}],
        [new Set(groups[0].q.slice(0, 2)), {predict: true}],
        [all, {mode: "weighted"}],
        [all, {mode: "simple", selected: ["体力-1"], limit: 15}]
    ];
    for (const [ids, options] of cases) {
        const {rows} = Solver.solve(groups, cards, ids, options);
        const packed = Solver.packRows(rows);
        const transfer = [packed.offsets.buffer, packed.values.buffer];
        const view = Solver.rowView(structuredClone(packed, {transfer}));
        assert.equal(view.length, rows.length);
        assert.deepEqual(view.slice(view.length), []);
        for (let i = 0; i < rows.length; i += 30) {
            assert.deepEqual(view.slice(i, i + 30), rows.slice(i, i + 30));
        }
    }
});

test("real table includes all solutions and matches the widget chunks", () => {
    const meta = read("solutions4bwiki_meta.json");
    assert.equal(groups.length, meta.total_items);
    const seen = new Set();
    for (const { q, a, t } of groups) {
        for (const id of a) {
            assert.ok(t.every(tag => cards[id].tags.includes(tag)));
            const team = q.concat(id).sort((a, b) => a - b).join(",");
            assert.ok(!seen.has(team), "Duplicate team " + team);
            seen.add(team);
        }
    }
    assert.equal(snapshot.length, 40392);
    assert.equal(snapshot.reduce((count, group) => count + group.a.length, 0), 183268);
    const raw = read("full_solution.json");
    let count = 0;
    for (let i = 1; i <= meta.total_chunks; i++) {
        const chunk = read("full_solution_bwiki_" + i + ".json");
        for (const [key, group] of Object.entries(chunk)) {
            assert.equal(key, String(count++));
            const { q, a, c } = raw[key];
            assert.deepEqual(group, { q, a, c });
        }
    }
    assert.equal(count, groups.length);
});

test("prepare converts only card IDs across the reserved gap and rejects corrupt tables", () => {
    const index = { 1: {}, 2: {}, 336: {}, 337: {}, 338: {} };
    const group = { q: [1, 2, 336, 356], a: [357], c: "2,1", t: "340,7" };
    assert.deepEqual(Solver.prepare({ 0: group }, index), [
        { q: [1, 2, 336, 337], a: [338], c: [1, 2], t: [340, 7] }
    ]);
    assert.equal(group.q[3], 356);
    for (const bad of [null, [], {}, { 1: group }, { 0: null }]) {
        assert.throws(() => Solver.prepare(bad, index));
    }
    for (const change of [
        { q: [1, 2, 336] }, { a: [] }, { a: [1] }, { a: [357, 357] },
        { a: [337] }, { a: [355] }, { a: [358] }, { a: ["357"] },
        { c: "1,6" }, { c: "1,1" }, { t: undefined }, { t: "7,12,13" }, { t: "7,x" }
    ]) {
        assert.throws(() => Solver.prepare({ 0: { ...group, ...change } }, index));
    }
});

test("card 1643 yields two normal rows and suppresses all prophecy rows", () => {
    const ids = [10, 249, 732, 1214, 1643];
    const normal = run(ids);
    assert.equal(normal.total, 2);
    assert.deepEqual(normal.rows.map(row => row.missing).sort(), [0, 1]);
    const all = run(ids, { onlyOwned: true });
    assert.equal(all.total, 1);
    assert.deepEqual(all.rows[0].q, [249, 732, 1214, 1643]);
    assert.deepEqual(all.rows[0].a, [10]);
    assert.equal(normal.prophecy, false);
    assert.equal(all.prophecy, false);
    assert.deepEqual(run(ids, { predict: true }), normal);
    assert.equal(run([71, 565, 825]).total, 0);
    const forecast = run([71, 565, 825], { predict: true });
    assert.equal(forecast.prophecy, true);
    assert.equal(forecast.weak, false);
    assert.deepEqual(forecast.rows.map(row => row.missing), [2]);
    assert.equal(run([71, 565, 825], { onlyOwned: true, predict: true }).total, 0);
});

test("three alternatives occupy just one slot, even for weak prophecy", () => {
    assert.deepEqual(run([167, 71, 297], {predict: true}), { total: 0, rows: [], prophecy: false, weak: false });
});

test("SR card 71 can complete a party but cannot match or score in either preset", () => {
    const ids = [71, 565, 825, 1004, 1214];
    assert.equal(cards[71].rarity, 3);
    assert.ok(cards[71].skills.includes("属性-3"));
    const hit = run(ids, { onlyOwned: true, mode: "simple", selected: ["属性-3"] });
    assert.equal(hit.total, 0);
    const mixed = run(ids, { onlyOwned: true, mode: "simple", selected: ["属性-3", "休息-1"] });
    assert.equal(mixed.total, 1);
    assert.equal(mixed.rows[0].score, 1);
    assert.deepEqual(mixed.rows[0].a, [71]);
    const scores = Solver.presets.map(weights =>
        run(ids, { onlyOwned: true, mode: "weighted", weights }).rows[0].score);
    assert.deepEqual(scores, [25, 19]);
    assert.deepEqual(Object.keys(Solver.presets[0]), Object.keys(Solver.presets[1]));
    assert.equal(Object.keys(Solver.presets[0]).length, 19);
});

test("rank before limiting: the second white/red row wins with 43 points", () => {
    const ids = [204, 937, 1243, 1562, 167];
    const before = run(ids, { colors: [1, 2] });
    const ranked = run(ids, { colors: [2, 1], mode: "weighted", weights: Solver.presets[0], limit: 1 });
    assert.equal(ranked.total, 2);
    assert.equal(ranked.rows.length, 1);
    assert.deepEqual(ranked.rows[0].q, before.rows[1].q);
    assert.equal(ranked.rows[0].score, 43);
    assert.deepEqual(ranked.rows[0].best, [480]);
});

// Small independent fixtures exercise inventory, ties and filter interactions.
const card = (...skills) => ({ rarity: 4, skills });
const index = {
    1: card("体力-1", "体力-1"), 2: card("体力-2"), 3: card("属性-1"), 4: card("unknown"),
    5: card("属性-3", "特性-2"), 6: card("属性-3"), 7: card("成功率-1"),
    8: card("属性-3", "特性-2"), 9: card("特性-4")
};
const base = { q: [1, 2, 3, 4], a: [5, 6, 7, 8], c: [1, 2], t: [7, 19] };
const fixed = [1, 2, 3, 4];
const mini = (ids, options, rows = [base]) => Solver.solve(rows, index, new Set(ids), options);

test("fixed and candidate SR cards score zero even when borrowed or predicted", () => {
    const pool = {
        ...index,
        1: {...index[1], rarity: 3, tags: [1, 2, 3]},
        5: {...index[5], rarity: 3},
        8: {...index[8], rarity: 3}
    };
    const solve = (ids, options) => Solver.solve([base], pool, new Set(ids), options);
    const srOnly = {mode: "simple", selected: ["体力-1", "特性-2"]};
    const weighted = {mode: "weighted", weights: {"体力-1": 5, "属性-3": 1, "特性-2": 5}};
    for (const ids of [fixed, [2, 3, 4, 5, 6], [2, 3, 4], [2, 3]]) {
        const predict = ids.length < 4;
        assert.equal(solve(ids, {...srOnly, predict}).total, 0);
        const filtered = solve(ids, {...srOnly, selected: ["属性-3"], predict});
        assert.deepEqual(filtered.rows[0].a, [6]);
        assert.equal(filtered.prophecy, predict);
        const ranked = solve(ids, {...weighted, predict});
        assert.equal(ranked.rows[0].score, 1);
        assert.deepEqual(ranked.rows[0].best, [6]);
        assert.deepEqual(ranked.rows[0].a, solve(ids, {predict}).rows[0].a);
    }
    const tied = solve([...fixed, 5, 8], weighted).rows[0];
    assert.equal(tied.score, 0);
    assert.deepEqual(tied.best, tied.a);
    // An owned SR still blocks an unowned SSR from the fifth slot.
    assert.equal(solve([...fixed, 5], {mode: "simple", selected: ["属性-3"]}).total, 0);
});

test("borrow only when no candidate is owned; never count multiple alternatives", () => {
    const alternatives = mini([1, 2, 5, 6, 7], {predict: true});
    assert.equal(alternatives.prophecy, true);
    assert.equal(alternatives.rows[0].missing, 2);
    assert.equal(mini([1, 2, 3, 5, 6], { onlyOwned: true }).total, 0);
    assert.equal(mini(fixed, { onlyOwned: true }).total, 0);
    assert.deepEqual(mini(fixed).rows[0].a, base.a);
    assert.deepEqual(mini([1, 2, 3, 6]).rows[0].a, [6]);
    const options = { mode: "simple", selected: ["特性-2"] };
    assert.equal(mini([...fixed, 6], options).total, 0);
    assert.deepEqual(mini(fixed, options).rows[0].a, [5, 8]);
});

test("simple OR counts each matching key once and keeps only viable candidates", () => {
    const onlyCandidates = mini(fixed, { mode: "simple", selected: ["属性-3", "特性-2"] }).rows[0];
    assert.deepEqual(onlyCandidates.a, [5, 6, 8]);
    assert.deepEqual(onlyCandidates.best, [5, 8]);
    assert.equal(onlyCandidates.score, 2);
    const hit = mini(fixed, { mode: "simple", selected: ["体力-1", "特性-2", "特性-2"] }).rows[0];
    assert.deepEqual(hit.a, base.a);
    assert.equal(hit.score, 2);
    assert.deepEqual(mini(fixed, { mode: "simple", selected: [] }), mini(fixed));
});

test("the guide example is playable with two SSR matches for the same skill", () => {
    const ids = [241, 906, 1070, 1079, 1003];
    const options = {onlyOwned: true, mode: "simple", selected: ["属性-3", "特性-2"]};
    const result = run(ids, options);
    assert.equal(result.total, 1);
    assert.equal(result.rows[0].score, 2);
    assert.deepEqual(ids.filter(id => Solver.scoringSkills(cards[id]).includes("特性-2")), [906, 1070]);
});

test("distinct skills in one category count separately and a second SSR can repeat a match", () => {
    const pool = { ...index, 1: card("特性-1", "特性-2"), 2: card("特性-2") };
    const owned = new Set([...fixed, 6]);
    const selected = ["特性-1", "特性-2"];
    const weights = { "特性-1": 4, "特性-2": 5 };
    const score = mode => Solver.solve([base], pool, owned, {mode, selected, weights}).rows[0].score;
    assert.equal(score("simple"), 3);
    assert.equal(score("weighted"), 4 + 5 + 5);
});

test("color and skill filters exclude groups before counting owned slots", () => {
    const owned = { has() { assert.fail("counted inventory for an excluded group"); } };
    for (const options of [
        { colors: [3] },
        { mode: "simple", selected: ["特性-4"] },
    ]) {
        assert.equal(Solver.solve([base], index, owned, options).total, 0);
    }
    // Card 6 is owned. Cards 5 and 8 would match only as loans.
    const onlySix = { has(id) {
        assert.ok(!fixed.includes(id), "counted fixed slots before filtering alternatives");
        return id === 6;
    } };
    assert.equal(Solver.solve([base], index, onlySix, { mode: "simple", selected: ["特性-2"] }).total, 0);
});

test("weighted uses the best effective alternative and ignores hidden simple filters", () => {
    const options = { mode: "weighted", selected: ["特性-4"], weights: { "体力-1": 4, "特性-2": 5 } };
    const borrowed = mini(fixed, options).rows[0];
    assert.equal(borrowed.score, 9);
    assert.deepEqual(borrowed.best, [5, 8]);
    const owned = mini([...fixed, 6], options).rows[0];
    assert.equal(owned.score, 4);
    assert.deepEqual(owned.best, [6]);
    const zero = mini(fixed, { ...options, weights: { "体力-1": 0 } });
    assert.equal(zero.rows[0].score, 0);
    assert.deepEqual(zero.rows[0].best, base.a);
    assert.deepEqual(mini(fixed, { ...options, mode: "none" }), mini(fixed));
});

test("per-pair limits, single color, exact pair and stable simple-mode ties", () => {
    const rows = [
        { ...base, a: [6] }, { ...base, a: [8] },
        { ...base, a: [5], c: [1, 3] }, { ...base, a: [7], c: [2, 3] }
    ];
    const options = { mode: "simple", selected: ["体力-1", "特性-2"], limit: 1 };
    const all = mini(fixed, options, rows);
    assert.equal(all.total, 4);
    assert.deepEqual(all.rows.map(r => r.a), [[8], [5], [7]]);
    assert.equal(mini(fixed, { ...options, colors: [1] }, rows).rows.length, 2);
    assert.equal(mini(fixed, { colors: [2, 1], limit: 0 }, rows).rows.length, 2);
    assert.equal(mini(fixed, { colors: [4] }, rows).total, 0);
    assert.deepEqual(rows[0].a, [6]);
});

test("filters decide whether ordinary, missing-two or missing-three teams qualify", () => {
    const weak = { ...base, q: [1, 2, 5, 6], a: [7, 9], c: [1, 3] };
    const strong = { ...weak, a: [3, 7, 9] };
    const groups = [weak, base, strong];
    assert.equal(mini(fixed, { onlyOwned: true }, groups).total, 0);
    assert.deepEqual(mini(fixed, {}, groups), mini(fixed));
    assert.equal(mini(fixed, {colors: [3]}, groups).total, 0);
    assert.deepEqual(mini(fixed, {predict: true}, groups), mini(fixed));
    const result = mini(fixed, {colors: [3], predict: true}, groups);
    assert.equal(result.prophecy, true);
    assert.equal(result.weak, false);
    assert.equal(result.total, 1);
    assert.equal(result.rows[0].missing, 2);
    assert.deepEqual(result.rows[0].a, [3]);
    const color = mini(fixed, { colors: [3], predict: true }, [base, weak]);
    assert.equal(color.weak, true);
    assert.equal(color.rows[0].missing, 3);
    const simple = { mode: "simple", selected: ["特性-4"], predict: true };
    const filtered = mini(fixed, simple, [weak, strong, base]);
    assert.equal(filtered.weak, true);
    assert.deepEqual(filtered.rows[0].a, [9]);
    assert.equal(mini([1, 7]).total, 0);
    assert.equal(mini([1, 7], {predict: true}).weak, true);
    assert.equal(mini([1], {predict: true}).total, 0);
});

test("reject out-of-range options without applying inactive weights", () => {
    for (const value of [-1, 6, 2.5, "3", NaN]) {
        const weights = { "体力-1": value };
        assert.throws(() => mini(fixed, { mode: "weighted", weights }), RangeError);
        assert.equal(mini(fixed, { mode: "none", weights }).total, 1);
    }
    for (const options of [{ colors: [0] }, { colors: [6] }, { colors: [1, 2, 3] },
        { limit: -1 }, { limit: 1.5 }, { mode: "unknown" }]) {
        assert.throws(() => mini(fixed, options));
    }
});
