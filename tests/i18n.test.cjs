"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const vm = require("node:vm");
const { presets } = require("../js/solver.js");
const {cards, traits} = require("../public/data/card_index.json");

const dictionaries = Object.fromEntries(["zh", "ja", "en", "kr"]
    .map(lang => [lang, require("../lang/" + lang + ".json")]));
const read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const params = text => [...text.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();

// Use the same language detection and result markup as the browser.
function runtime(dict) {
    const context = vm.createContext({ document: { addEventListener() {} }, dict });
    vm.runInContext(read("js/i18n.js") + "\ncurrentLangDict = dict;", context);
    vm.runInContext(read("js/utils.js"), context);
    vm.runInContext(read("js/results.js"), context);
    return context;
}

test("all four locales have the same keys and interpolation parameters", () => {
    const reference = dictionaries.zh;
    for (const [lang, dict] of Object.entries(dictionaries)) {
        assert.deepEqual(Object.keys(dict).sort(), Object.keys(reference).sort(), lang);
        for (const [key, text] of Object.entries(dict)) {
            assert.ok(text.trim(), lang + " " + key);
            assert.deepEqual(params(text), params(reference[key]), lang + " " + key);
        }
    }
});

test("HTML labels and calculator messages have translations", () => {
    const keys = new Set(["info.repo-last-failure", "info.data-last-fail", "skill.unknown"]);
    for (const match of read("index.html").matchAll(/data-(?:i18n|label)=["']([^"']+)["']/g)) {
        keys.add(match[1]);
    }
    for (const script of fs.readdirSync(path.join(__dirname, "../js")).filter(f => f.endsWith(".js"))) {
        const literals = /["']((?:ui|guide|alert|btn|cardmanager|card\.banner|calc|prophecy)\.[\w.-]+)["']/g;
        for (const match of read("js/" + script).matchAll(literals)) keys.add(match[1]);
    }
    for (const key of keys) assert.ok(dictionaries.zh[key], key);
    for (const color of ["white", "red", "green", "blue", "purple"]) {
        assert.ok(dictionaries.zh["result.filter." + color]);
    }
});

test("guide examples use the visible skill, sorting and preset labels", () => {
    for (const [lang, dict] of Object.entries(dictionaries)) {
        const examples = lang === "zh" ? ["属性-3", "特性-2"] : ["体力-1", "特性-2"];
        for (const key of examples) {
            assert.ok(dict["guide.example"].includes(dict["skill.name." + key]), lang + " " + key);
        }
        for (const [section, fields] of Object.entries({
            default: ["none", "simple", "weighted"], presets: ["presetTraits", "presetStats"],
            display: ["showSkills", "paged"], reset: ["reset"]
        })) {
            for (const field of fields) {
                assert.ok(dict["guide." + section].includes(dict["ui." + field]), lang + " " + field);
            }
        }
        assert.match(dict["ui.weightedHint"], /0.*5/);
        assert.ok(dict["guide.default"].includes(dict["ui.mode"]), lang);
        assert.ok(dict["calc.no-party"].includes(dict["btn.prophecy"]), lang);
        assert.deepEqual(params(dict["prophecy.blocked"]), ["total"]);
        assert.ok(!dict["ui.original"]);
        assert.ok(dict["calc.no-result"].includes(dict["calc.option.only-owned-all"]), lang);
        assert.ok(dict["cardmanager.description"].includes(dict["btn.only-show-ssr"]), lang);
        assert.ok(dict["cardmanager.description"].includes(dict["btn.copy"]), lang);
        for (const key of ["btn.prophecy", "prophecy.showResults"]) {
            assert.ok(dict["prophecy-special-note"].includes(dict[key]), lang + " " + key);
        }
        assert.match(dict["guide.display"], /30/);
        assert.match(dict["guide.reset"], /0/);
        assert.match(dict["guide.fifth"], /★/);
    }
});

test("localized help keeps card lookup links and the Korean correction address", () => {
    const gamerch = "https://gamerch.com/wizard-promise/117797";
    const fandom = "https://mahoyaku.fandom.com/wiki/Card_List_by_ID";
    const korean = "https://mahoyaku.fandom.com/ko/wiki/카드";
    for (const [lang, url] of Object.entries({ja: gamerch, en: fandom, kr: korean})) {
        for (const key of ["cardmanager.description", "calc-desc-line3"]) {
            assert.ok(dictionaries[lang][key].includes(url), lang + " " + key);
        }
    }
    assert.ok(dictionaries.kr["cardmanager.description"].includes(gamerch));
    const [email] = read("index.html").match(/mailto:[^"']+/);
    for (const key of ["top.korean-notice", "guide.korean-notice"]) {
        assert.match(dictionaries.kr[key], /기계 번역/);
        assert.ok(dictionaries.kr[key].includes(email), key);
    }
});

test("Japanese skill labels keep the rest and interaction bonuses distinct", () => {
    const ja = dictionaries.ja;
    assert.equal(ja["skill.name.成功率-1"], "成功→大成功");
    assert.match(ja["skill.full.成功率-1"], /交流の成功が大成功に変化/);
    assert.equal(ja["skill.name.休息-1"], "「休む」大成功率↑");
    assert.match(ja["skill.full.休息-1"], /休む.*大成功率/);
    assert.match(ja["skill.full.特性-2"], /一緒に交流/);
    assert.match(ja["skill.full.特性-3"], /良好/);
    assert.match(ja["skill.full.特性-4"], /絶好調/);
    assert.match(ja["skill.full.交流效果-2"], /交流タイプ/);
});

test("skill titles distinguish part start, turn start and per-turn recovery", () => {
    const timing = {
        zh: [/轮次开始时/, /回合开始时/, /每回合/, /开始时|结束时/],
        ja: [/パート開始時/, /ターン開始時/, /毎ターン/, /開始時|終了時/],
        en: [/start of (?:a|each) part/i, /start of (?:a|each) turn/i, /each turn/i, /start|end/i],
        kr: [/파트(?: 시작 시|가 시작될 때)/, /턴 시작 시/, /매 턴/, /시작|종료/],
    };
    for (const [lang, dict] of Object.entries(dictionaries)) {
        const [partStart, turnStart, everyTurn, specificTime] = timing[lang];
        assert.match(dict["skill.full.体力-1"], everyTurn);
        assert.doesNotMatch(dict["skill.full.体力-1"], specificTime);
        assert.match(dict["skill.full.体力-2"], turnStart);
        assert.match(dict["skill.full.属性-3"], partStart);
        assert.match(dict["skill.full.特性-1"], partStart);
    }
});

test("the help dialog covers every preset category in all languages", () => {
    const groups = new Set(presets.flatMap(preset => Object.keys(preset)).map(key => key.split("-")[0]));
    for (const [lang, dict] of Object.entries(dictionaries)) {
        const labels = Object.keys(dict).filter(key => key.startsWith("guide.group."));
        assert.deepEqual(labels.sort(), [...groups].map(name => "guide.group." + name).sort(), lang);
    }
});

test("English distinguishes interaction types, parameter bonuses and attributes", () => {
    const en = dictionaries.en;
    assert.doesNotMatch(Object.values(en).join(" "), /\bteams?\b/i);
    assert.doesNotMatch(Object.values(en).join(" "), /\b(?:traits?|stats?|mishaps?|main character|a attribute)\b/i);
    assert.equal(en["skill.name.事件发生率-3"], "All EP");
    assert.equal(en["skill.name.成功率-2"], "failure↓");
    assert.match(en["skill.full.特性-1"], /attribute/i);
    assert.match(en["skill.full.特性-2"], /partner joins an interaction/i);
    assert.match(en["skill.full.交流效果-2"], /interaction type/i);
    assert.doesNotMatch(en["skill.full.交流效果-2"], /partner/i);
    for (const key of ["交流效果-1", "交流效果-3"]) {
        assert.match(en["skill.full." + key], /interaction.*parameter/i, key);
    }
});

test("result counts, scores and page numbers interpolate the calculator fields", () => {
    const fields = {
        count: ["count", "total"], page: ["page", "pages"], score: ["score"],
        results: ["count"], missing: ["count"], hits: ["score"],
    };
    for (const [field, names] of Object.entries(fields)) {
        assert.deepEqual(params(dictionaries.zh["ui." + field]), names, field);
    }
});

test("Korean locale tags and legacy kr preferences load the same dictionary", () => {
    const { languageCode } = runtime(dictionaries.kr);
    for (const tag of ["ko", "ko-KR", "ko_KR", "kr"]) assert.equal(languageCode(tag), "kr");
    for (const tag of ["zh-CN", "en-US", "ja-JP"]) assert.equal(languageCode(tag), tag.slice(0, 2));
});

test("the skill guide uses short and full names without extra descriptions", () => {
    const keys = new Set(presets.flatMap(preset => Object.keys(preset)));
    assert.equal(dictionaries.zh["skill.name.属性-3"], "+50");
    for (const [lang, dict] of Object.entries(dictionaries)) {
        assert.ok(!Object.keys(dict).some(key => /^skill\.(help|effect|stat)\./.test(key)), lang);
        const labels = new Set();
        for (const key of keys) {
            const name = dict["skill.name." + key];
            const full = dict["skill.full." + key];
            assert.ok(name && full, lang + " " + key);
            assert.ok(!labels.has(name), lang + " " + key);
            labels.add(name);
            if (lang !== "zh") assert.doesNotMatch(name + full, /[0-9０-９]/);
        }
    }
});

test("every silver trait label and color matches the source table", () => {
    const source = read("public/data/characteristics_normal.csv").trim().split(/\r?\n/);
    const expected = Object.fromEntries(source.slice(1).map(row => row.split(","))
        .filter(row => row[3] === "3").map(([id, title, color]) => [id, [+color, title]]));
    assert.deepEqual(traits, expected);
    const {traitTags} = runtime(dictionaries.zh);
    for (const [id, [color, name]] of Object.entries(expected)) {
        const html = traitTags([Number(id)], traits);
        assert.ok(html.includes(`class="trait color-${color}"`));
        assert.ok(html.includes(`/${id}.png" alt="${name}"`));
        assert.ok(html.includes(`<span>${name}</span>`));
    }
    const edited = traitTags([7], {7: [5, "A & <B>"]});
    assert.match(edited, /color-5/);
    assert.match(edited, /A &amp; &lt;B&gt;/);
    assert.doesNotMatch(edited, /<B>/);
});

test("stars only mark the leading fifth cards when alternatives score differently", () => {
    for (const dict of Object.values(dictionaries)) {
        const {teamHTML} = runtime(dict);
        for (const mode of ["simple", "weighted"]) {
            const state = {cards, traits, owned: new Set(), options: {mode}};
            const render = (a, best) => teamHTML({
                q: [204, 937, 1243, 1562], a, best, c: [1, 2], t: [7, 19], missing: 1, score: 5
            }, state, 1);
            for (const a of [[71], [71, 167]]) {
                const html = render(a, a);
                assert.doesNotMatch(html, /★/);
                assert.match(html, /class="team-score">[^<]*5/);
            }
            assert.doesNotMatch(render([71, 167], []), /★/);
            const tied = render([71, 167, 480], [71, 480]);
            const marked = tied.split('data-id="').slice(1).filter(card => card.includes("★"));
            assert.deepEqual(marked.map(card => parseInt(card, 10)), [71, 480]);
            for (const card of marked) assert.match(card, /class="best"[^>]*>★<\/span>/);
        }
    }
});

test("result cards only use non-interactive icons and short names in all locales", () => {
    for (const dict of Object.values(dictionaries)) {
        const {skillHTML} = runtime(dict);
        for (const {skills, attribute} of Object.values(cards)) {
            for (const skill of skills) {
                const html = skillHTML(skill, attribute);
                assert.doesNotMatch(html, /<button|<details|title=|aria-expanded|Lv\.5/);
                assert.equal(html.replace(/<[^>]*>/g, ""), dict["skill.name." + skill]);
            }
        }
    }
    assert.doesNotMatch(Object.values(dictionaries.en).join(" "), /\bstats?\b/i);
    for (const key of ["交流效果-1", "交流效果-3"]) {
        assert.match(dictionaries.en["skill.name." + key], /parameter/i);
        assert.match(dictionaries.kr["skill.name." + key], /파라미터/);
    }
    assert.match(dictionaries.kr["skill.name.交流效果-2"], /교류 타입/);
});

test("result icons use the Wiki filename for each card attribute", () => {
    const {teamCard} = runtime(dictionaries.zh);
    const state = {cards, traits, owned: new Set()};
    const colored = new Set(["属性-1", "属性-3", "特性-1", "交流效果-1", "交流效果-2"]);
    const files = new Set(fs.readdirSync(path.join(__dirname, "../public/images/skills")));
    for (const [id, {skills, attribute}] of Object.entries(cards)) {
        const html = teamCard(id, state, false, false);
        const actual = [...html.matchAll(/class="card-skill"><img [^>]*src="public\/images\/skills\/([^"]+)"/g)]
            .map(match => decodeURIComponent(match[1]));
        assert.deepEqual(actual, skills.map(key => {
            if (colored.has(key)) return key + "-" + attribute + ".png";
            if (key.startsWith("事件发生率-")) return "事件发生率.png";
            return key + ".png";
        }), id);
        for (const file of actual) assert.ok(files.has(file), file);
    }
});
