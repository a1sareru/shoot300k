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
