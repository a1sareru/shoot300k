"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const Solver = require("../classic/js/solver.js");
const index = require("../public/data/card_index.json");
const {cards, traits} = index;
const indexURL = "public/data/card_index.json?v=dev";

function runtime(fetch) {
    const context = vm.createContext({fetch, Solver, getI18n: key => key});
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../classic/js/utils.js"), "utf8"), context);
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
    assert.equal(cards[4].permanent, true);
    assert.equal(cards[765].permanent, false);
});

test("the shared index contains playable cards with gold details only on SSRs", () => {
    const keys = new Set(Object.keys(Solver.presets[0]));
    const fields = ["attribute", "permanent", "rarity", "series", "skills", "tags", "title"];
    assert.deepEqual(Object.keys(index).sort(), ["cardCount", "cards", "goldTypes", "specialNames", "traits", "wiki"]);
    for (const [id, card] of Object.entries(cards)) {
        const extra = card.rarity === 4 ? ["gold75", "gold100", "name", "skillText"] : [];
        if (card.pinkSilver && card.rarity === 4) extra.push("pinkSilver");
        assert.deepEqual(Object.keys(card).sort(), fields.concat(extra).sort(), id);
        assert.ok([3, 4].includes(card.rarity), id);
        assert.equal(card.skills.length, 2, id);
        for (const key of card.skills) assert.ok(keys.has(key), id + " " + key);
        assert.equal(new Set(card.tags).size, card.tags.length, id);
        for (const tag of card.tags) assert.ok(traits[tag], id + " " + tag);
    }
});

test("reviewed cards retain their Wiki skill slots and attributes", () => {
    assert.deepEqual(cards[765].skills, ["事件发生率-2", "休息-1"]);
    assert.deepEqual(cards[1466].skills, ["事件发生率-1", "属性-1"]);
    for (const id of [84, 1101]) assert.equal(cards[id].skills[0], "事件发生率-1");
    for (const id of [145, 512]) assert.equal(cards[id].skills[1], "事件发生率-1");
    assert.equal(cards[603].skills[1], "属性-3");
    assert.equal(cards[100].skills[1], "交流效果-3");
    assert.equal(cards[654].attribute, "绿");
    assert.equal(cards[909].attribute, "紫");
    assert.equal(cards[909].skills[1], "交流效果-1");
    assert.equal(cards[1224].attribute, "紫");
    assert.equal(cards[1224].skills[1], "特性-1");
});

test("stale or corrupt card indexes are rejected and a fresh request can recover", async () => {
    let reply;
    let requests = 0;
    const {getCards, getCardIndex} = runtime(async url => {
        assert.equal(url, indexURL);
        requests++;
        return {ok: true, json: async () => reply};
    });
    reply = {4: {...cards[4], skills: [{key: "属性-1"}, {key: "特性-2"}]}};
    await assert.rejects(getCards(), /Missing silver traits/);
    reply = {cards, traits: {}};
    await assert.rejects(getCards(), /seven silver traits/);
    for (const change of [{tags: [32, 99999]}, {skills: ["属性-1", "unknown"]}, {attribute: ""}]) {
        reply = {cards: {4: {...cards[4], ...change}}, traits};
        await assert.rejects(getCards(), /Invalid card: 4/);
    }
    reply = index;
    assert.equal(await getCards(), cards);
    assert.equal(await getCardIndex(), index);
    assert.equal(requests, 6);
});

test("concurrent entry points share both requests and recover from inconsistent versions", async () => {
    const log = [];
    const group = {q: [4, 5, 6, 10], a: [11], c: "1,2", t: "7,19"};
    const {getCalculationData, getCards} = runtime(async url => {
        log.push(url);
        const data = url === indexURL ? index : {0: log.length === 2 ? {...group, a: [337]} : group};
        return {ok: true, json: async () => data};
    });
    const first = getCalculationData();
    assert.equal(first, getCalculationData());
    assert.equal(await getCards(), cards);
    await assert.rejects(first, /Invalid internal/);
    const {groups, traits: fallbackTraits} = await getCalculationData();
    assert.equal(fallbackTraits, traits);
    assert.equal(groups.length, 1);
    await getCalculationData();
    assert.equal(log.length, 4);
});

test("a worker failure during solving replays pending queries against one backup", async () => {
    const log = [];
    const context = runtime(async url => {
        log.push(url);
        const group = {q: [4, 5, 6, 10], a: [11], c: "1,2", t: "7,19"};
        return {ok: true, json: async () => url === indexURL ? index : {0: group}};
    });
    let stopped = 0;
    let worker;
    let workerIndex;
    context.setTimeout = setTimeout;
    context.clearTimeout = clearTimeout;
    context.Worker = class {
        constructor() { worker = this; }
        terminate() { stopped++; }
        postMessage({id, cards, traits, owned}) {
            if (cards) {
                workerIndex = structuredClone({cards, traits});
                this.onmessage({data: {id, result: 1}});
            } else if (!owned.size) {
                const result = {total: 0, rows: Solver.packRows([]), prophecy: false, weak: false};
                this.onmessage({data: {id, result}});
            }
        }
    };
    const {solve} = await context.getCalculationData();
    assert.deepEqual(workerIndex.traits, traits);
    for (const id of [4, 71]) {
        const {tags, skills, rarity} = cards[id];
        assert.deepEqual(workerIndex.cards[id], {tags, skills, rarity});
    }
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
    assert.deepEqual(log, [indexURL, "solutions/full_solution.json?v=dev"]);
});
