"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const vm = require("node:vm");
const { presets } = require("../js/solver.js");
const cards = require("../public/data/card_index.json");

const dictionaries = Object.fromEntries(["zh", "ja", "en", "kr"]
    .map(lang => [lang, require("../lang/" + lang + ".json")]));
const read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const params = text => [...text.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();
const colors = { 白: "white", 红: "red", 绿: "green", 蓝: "blue", 紫: "purple" };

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
    const keys = new Set(["info.repo-last-failure", "info.data-last-fail", "skill.unknown", "skill.unverified"]);
    for (const match of read("index.html").matchAll(/data-(?:i18n|label)=["']([^"']+)["']/g)) {
        keys.add(match[1]);
    }
    for (const script of fs.readdirSync(path.join(__dirname, "../js")).filter(f => f.endsWith(".js"))) {
        const literals = /["']((?:ui|guide|alert|btn|cardmanager|card\.banner|calc|prophecy)\.[\w.-]+)["']/g;
        for (const match of read("js/" + script).matchAll(literals)) keys.add(match[1]);
    }
    for (const key of keys) assert.ok(dictionaries.zh[key], key);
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

test("Japanese help distinguishes trigger conditions in the verified card text", () => {
    const ja = dictionaries.ja;
    assert.equal(ja["skill.name.成功率-1"], "成功→大成功");
    assert.match(ja["skill.help.成功率-1"], /「成功」が「大成功」に変わ/);
    assert.equal(ja["skill.name.休息-1"], "「休む」大成功率↑");
    assert.match(ja["skill.help.休息-1"], /休む.*大成功率/);
    const skills = Object.values(cards).flatMap(c => c.skills).filter(s => !s.unverified);
    const conditions = [/一緒に交流/, /パート開始時/, /ターン開始時/, /ターン終了時/, /良好/, /絶好調/, /交流タイプ/];
    for (const {key, raw, example = raw} of skills) {
        const help = dictionaries.ja["skill.help." + key];
        for (const condition of conditions) {
            assert.equal(condition.test(help), condition.test(example), key + " " + example);
        }
    }
    for (const key of ["休息-1", "成功率-2"]) {
        const effects = skills.filter(skill => skill.key === key);
        assert.deepEqual(new Set(effects.map(s => !!s.effect.conditional)), new Set([true, false]));
        assert.match(dictionaries.ja["skill.help." + key], /毎回.*一定の確率/);
        assert.match(dictionaries.kr["skill.help." + key], /매번.*일정 확률/);
    }
});

test("skill titles, help and effects distinguish part start, turn start and per-turn recovery", () => {
    const timing = {
        zh: [/轮次开始时/, /回合开始时/, /每回合/, /开始时|结束时/],
        ja: [/パート開始時/, /ターン開始時/, /毎ターン/, /開始時|終了時/],
        en: [/start of (?:a|each) part/i, /start of (?:a|each) turn/i, /each turn/i, /start|end/i],
        kr: [/파트(?: 시작 시|가 시작될 때)/, /턴 시작 시/, /매 턴/, /시작|종료/],
    };
    const lowStamina = {zh: /体力较低/, ja: /スタミナが少な/, en: /running low|low on stamina/i, kr: /스태미나가 낮/};
    for (const [lang, dict] of Object.entries(dictionaries)) {
        const [partStart, turnStart, everyTurn, specificTime] = timing[lang];
        for (const field of ["help", "effect"]) {
            assert.match(dict[`skill.${field}.体力-2`], lowStamina[lang], lang + " " + field);
        }
        for (const field of ["full", "help", "effect"]) {
            assert.match(dict[`skill.${field}.体力-1`], everyTurn);
            assert.doesNotMatch(dict[`skill.${field}.体力-1`], specificTime);
            for (const key of ["属性-3", "特性-1", "体力-2"]) {
                const label = `skill.${field}.${key}`;
                assert.match(dict[label], key === "体力-2" ? turnStart : partStart, lang + " " + label);
            }
        }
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
    assert.match(en["skill.help.特性-1"], /attribute.*rarity/i);
    assert.match(en["skill.help.体力-2"], /main partner/i);
    assert.match(en["skill.help.交流效果-2"], /interaction type/i);
    assert.doesNotMatch(en["skill.help.交流效果-2"], /partner/i);
    for (const key of ["特性-2", "交流效果-1", "交流效果-3", "成功率-1", "成功率-2"]) {
        assert.match(en["skill.help." + key], /partner joins an interaction/i, key);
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

test("each preset skill has a name and help independent of the exact boost", () => {
    const keys = new Set(presets.flatMap(preset => Object.keys(preset)));
    assert.equal(dictionaries.zh["skill.name.属性-3"], "+50");
    for (const [lang, dict] of Object.entries(dictionaries)) {
        const labels = new Set();
        for (const key of keys) {
            const name = dict["skill.name." + key];
            const full = dict["skill.full." + key];
            const help = dict["skill.help." + key];
            assert.ok(name && full && help && dict["skill.effect." + key], lang + " " + key);
            assert.ok(!labels.has(name), lang + " " + key);
            labels.add(name);
            if (lang !== "zh") assert.doesNotMatch(name + full + help, /[0-9０-９]/);
        }
    }
});

test("every silver trait label and color matches the source table", () => {
    const source = read("public/data/characteristics_normal.csv").trim().split(/\r?\n/);
    const expected = Object.fromEntries(source.slice(1).map(row => row.split(","))
        .filter(row => row[3] === "3").map(([id, title, color]) => [id, [+color, title]]));
    const actual = vm.runInContext("JSON.stringify(silverTraits)", runtime(dictionaries.zh));
    assert.deepEqual(JSON.parse(actual), expected);
});

test("stars only mark the leading fifth cards when alternatives score differently", () => {
    for (const dict of Object.values(dictionaries)) {
        const {teamHTML} = runtime(dict);
        for (const mode of ["simple", "weighted"]) {
            const state = {cards, owned: new Set(), options: {mode}};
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
        for (const {skills} of Object.values(cards)) {
            for (const skill of skills) {
                const html = skillHTML(skill);
                assert.doesNotMatch(html, /<button|<details|title=|aria-expanded|Lv\.5/);
                assert.equal(html.replace(/<[^>]*>/g, ""), dict["skill.name." + skill.key] || dict["skill.unknown"]);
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

test("Lv.5 translations consume the actual effect parameters including conditional variants", () => {
    const skills = Object.values(cards).flatMap(card => card.skills);
    for (const [lang, dict] of Object.entries(dictionaries)) {
        const { getI18n } = runtime(dict);
        for (const [color, suffix] of Object.entries(colors)) {
            assert.ok(dict["result.filter." + suffix] && dict["skill.stat." + color]);
        }
        for (const skill of skills) {
            const { kind, conditional, ...values } = skill.effect;
            if (kind === "unknown") {
                assert.ok(skill.unverified);
                continue;
            }
            const key = "skill.effect." + kind + (conditional ? ".conditional" : "");
            assert.ok(dict[key], lang + " " + key);
            assert.deepEqual(params(dict[key]), Object.keys(values).sort(), lang + " " + key);
            if (values.target) values.target = kind === "特性-1"
                ? dict["result.filter." + colors[values.target]] : dict["skill.stat." + values.target];
            const text = getI18n(key, values);
            assert.notEqual(text, dict["skill.unknown"]);
            assert.doesNotMatch(text, /[{}]|undefined/);
            for (const [name, value] of Object.entries(values)) {
                const expected = String(value);
                assert.ok(expected && text.includes(expected), lang + " " + key + " " + name);
            }
        }
    }
});
