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

// Use the same language detection and skill formatter as the browser.
function runtime(dict) {
    const context = vm.createContext({ document: { addEventListener() {} }, dict });
    vm.runInContext(read("js/i18n.js") + "\ncurrentLangDict = dict;", context);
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
    const keys = new Set(["calc-prophecy-line2", "info.repo-last-failure", "info.data-last-fail",
        "calc-desc-line2", "prophcy-results-original-text", "calc-results-original-text",
        "skill.unknown", "skill.unverified"]);
    for (const match of read("index.html").matchAll(/data-(?:i18n|label)=["']([^"']+)["']/g)) {
        keys.add(match[1]);
    }
    for (const script of fs.readdirSync(path.join(__dirname, "../js")).filter(f => f.endsWith(".js"))) {
        const literals = /["']((?:ui|guide|alert|btn|cardmanager|card\.banner|calc|prophecy)\.[\w.-]+)["']/g;
        for (const match of read("js/" + script).matchAll(literals)) keys.add(match[1]);
    }
    for (const key of keys) assert.ok(dictionaries.zh[key], key);
});

test("the help dialog covers every preset category in all languages", () => {
    const groups = new Set(presets.flatMap(preset => Object.keys(preset)).map(key => key.split("-")[0]));
    for (const [lang, dict] of Object.entries(dictionaries)) {
        const labels = Object.keys(dict).filter(key => key.startsWith("guide.group."));
        assert.deepEqual(labels.sort(), [...groups].map(name => "guide.group." + name).sort(), lang);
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

test("Lv.5 translations consume the actual effect parameters including conditional variants", () => {
    const skills = Object.values(cards).flatMap(card => card.skills);
    for (const [lang, dict] of Object.entries(dictionaries)) {
        const { skillDescription } = runtime(dict);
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
            const text = skillDescription(skill);
            assert.notEqual(text, dict["skill.unknown"]);
            assert.doesNotMatch(text, /[{}]|undefined/);
            for (const [name, value] of Object.entries(values)) {
                let expected = String(value);
                if (name === "target") {
                    expected = kind === "特性-1"
                        ? dict["result.filter." + colors[value]] : dict["skill.stat." + value];
                }
                assert.ok(expected && text.includes(expected), lang + " " + key + " " + name);
            }
        }
        assert.equal(skillDescription({ effect: { kind: "unknown" } }), dict["skill.unknown"]);
    }
});
