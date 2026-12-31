"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const Solver = require("../js/solver.js");
const cards = require("../public/data/card_index.json");

function runtime(fetch) {
    const context = vm.createContext({fetch, Solver, getI18n: key => key});
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/utils.js"), "utf8"), context);
    return context;
}

test("inventory validates before integer conversion, preserves display IDs and removes duplicates", () => {
    const {parseOwned} = runtime();
    assert.deepEqual([...parseOwned(" 336,\n337 , 1643, 337 ")], [336, 337, 1643]);
    for (const value of ["", "   ", ",1", "1,,2", "1,", "0", "3 7", "1,2.5", "-1", "9007199254740992"]) {
        assert.equal(parseOwned(value), null);
    }
});

test("the new acquisition rule overrides even a legacy kojo banner", () => {
    const {formatCardCaption} = runtime();
    const sample = {title: "【<example>】オズ", series: "adult_kojo", permanent: false};
    const html = formatCardCaption(sample, 337);
    assert.match(html, /Card_337/);
    assert.match(html, /&lt;example&gt;/);
    assert.match(html, /card.banner.not-kojo/);
    assert.doesNotMatch(html, /card.banner.kojo/);
    assert.match(formatCardCaption({...sample, permanent: true}, 337), /card.banner.kojo/);
    for (const card of Object.values(cards)) {
        assert.equal(card.permanent, ["普通卡池", "活动卡池→普通卡池"].includes(card.acquisition));
    }
});

test("reviewed card slots use the Widget category keys and verified durations", () => {
    assert.deepEqual(cards[765].skills.map(s => s.key), ["事件发生率-2", "休息-1"]);
    const figaro = cards[1466].skills[0];
    assert.equal(figaro.key, "事件发生率-1");
    assert.deepEqual(figaro.effect, {kind: "事件发生率-1", turns: 2, value: 45});
    assert.equal(figaro.unverified, undefined);
    assert.equal(cards[84].skills[0].key, "事件发生率-1");
    assert.equal(cards[654].skills[0].effect.target, "绿");
    assert.equal(cards[100].skills[1].key, "交流效果-3");
    for (const id of [145, 512]) assert.equal(cards[id].skills[1].effect.turns, 3);
});

test("concurrent entry points share both requests and recover from inconsistent versions", async () => {
    const log = [];
    const group = {q: [4, 5, 6, 10], a: [11], c: "1,2", t: "7,19"};
    const {getCalculationData, getCards} = runtime(async url => {
        log.push(url);
        const isIndex = url.includes("card_index");
        const data = isIndex ? cards : {0: log.length === 2 ? {...group, a: [337]} : group};
        return {ok: true, json: async () => data};
    });
    const first = getCalculationData();
    assert.equal(first, getCalculationData());
    assert.equal(await getCards(), cards);
    await assert.rejects(first, /Invalid internal/);
    const {groups} = await getCalculationData();
    assert.equal(groups.length, 1);
    await getCalculationData();
    assert.equal(log.length, 4);
});

test("a worker failure during solving replays pending queries against one backup", async () => {
    const log = [];
    const context = runtime(async url => {
        log.push(url);
        const group = {q: [4, 5, 6, 10], a: [11], c: "1,2", t: "7,19"};
        return {ok: true, json: async () => url.includes("card_index") ? cards : {0: group}};
    });
    let stopped = 0;
    let worker;
    context.silverTraits = {};
    context.setTimeout = setTimeout;
    context.clearTimeout = clearTimeout;
    context.Worker = class {
        constructor() { worker = this; }
        terminate() { stopped++; }
        postMessage({id, cards, owned}) {
            if (cards) this.onmessage({data: {id, result: 1}});
            else if (!owned.size) {
                const result = {total: 0, rows: Solver.packRows([]), prophecy: false, weak: false};
                this.onmessage({data: {id, result}});
            }
        }
    };
    const {solve} = await context.getCalculationData();
    assert.equal((await solve(new Set(), {})).total, 0);
    assert.equal(log.length, 1);
    const owned = new Set([4, 5, 6, 10]);
    const first = solve(owned, {});
    const second = solve(owned, {onlyOwned: true});
    worker.onerror({preventDefault() {}});
    assert.equal((await first).total, 1);
    assert.equal((await second).total, 0);
    assert.equal((await solve(owned, {})).total, 1);
    assert.equal(stopped, 1);
    assert.deepEqual(log, ["public/data/card_index.json", "solutions/full_solution.json"]);
});
