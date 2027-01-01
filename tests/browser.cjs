// Manual regression: node tests/browser.cjs
// Playwright may be supplied via NODE_PATH. TEST_BROWSER selects a Chromium executable.
// Build the card index and solutions first. SOLUTIONS_DIR may point at a matching build.
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const {once} = require("node:events");
const {chromium} = require("playwright");

const checkout = path.resolve(__dirname, "..");
const root = process.env.SITE_DIR ? fs.realpathSync(process.env.SITE_DIR) :
    fs.mkdtempSync(path.join(fs.realpathSync(require("node:os").tmpdir()), "shoot300k-test-"));
if (!process.env.SITE_DIR) {
    process.on("exit", () => fs.rmSync(root, {recursive: true, force: true}));
    require("node:child_process").execFileSync("python3", ["-B", "scripts/stage_site.py", root], {cwd: checkout});
}
const solutions = fs.realpathSync(process.env.SOLUTIONS_DIR || path.join(root, "solutions"));
const indexPath = "/public/data/card_index.json";
const solutionPath = "/solutions/full_solution.json";
const workerPath = "/js/generate.js";
const {cards, traits} = require(path.join(root, indexPath));
const corrections = "10,249,732,1214,1643";
const selected = "1643,1214,732,249,10";
const types = {
    ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".mjs": "text/javascript",
    ".json": "application/json", ".webmanifest": "application/manifest+json",
    ".svg": "image/svg+xml", ".png": "image/png", ".gif": "image/gif", ".ico": "image/x-icon"
};

// The development server must never expose the checkout root or follow symlinks.
const server = http.createServer(async (req, res) => {
    try {
        const url = new URL(req.url, "http://localhost");
        const pathname = url.pathname.replace(/^\/shoot300k\//, "/");
        const name = pathname === "/gold/" ? "gold/index.html" : decodeURIComponent(pathname.slice(1)) || "index.html";
        if (name === "repo-last-update" || name === "data-last-update") {
            return res.end("2026-12-29");
        }
        const [dir, ...parts] = name.split("/");
        const directory = ["js", "css", "public", "lang", "static", "solutions", "gold"].includes(dir);
        if ((!directory && !["index.html", "site.webmanifest"].includes(name)) ||
            parts.some(part => !part || part.startsWith(".") || part.includes("\\"))) {
            return res.writeHead(404).end();
        }
        const file = dir === "solutions" ? path.join(solutions, ...parts) : path.join(root, name);
        const mime = types[path.extname(file)];
        if (!mime || await fs.promises.realpath(file) !== file) return res.writeHead(404).end();
        const bytes = await fs.promises.readFile(file);
        res.writeHead(200, {"Content-Type": mime}).end(bytes);
    } catch {
        res.writeHead(404).end();
    }
});

async function session(browser, mobile) {
    const origin = "http://127.0.0.1:" + server.address().port;
    const page = await browser.newPage({
        locale: mobile ? "en-US" : "ko-KR",
        viewport: mobile ? {width: 375, height: 812} : {width: 1280, height: 900},
        isMobile: mobile, hasTouch: mobile
    });
    page.setDefaultTimeout(10000);
    const requests = [];
    const assetVersions = new Set();
    const errors = [];
    const fail = new Set();
    const paused = new Map();
    const pause = name => {
        let release;
        paused.set(name, new Promise(resolve => { release = resolve; }));
        return () => { paused.delete(name); release(); };
    };
    page.on("pageerror", e => errors.push(e.message));
    page.on("response", response => {
        if (response.status() === 404) errors.push("Missing asset " + response.url());
    });
    await page.context().route("**/*", async route => {
        const {origin: host, pathname, searchParams} = new URL(route.request().url());
        if (host !== origin) return route.abort();
        if (/\.(css|js)$/.test(pathname) || pathname === indexPath || pathname === solutionPath ||
            pathname.startsWith("/lang/")) assetVersions.add(searchParams.get("v"));
        requests.push(pathname);
        if (fail.has(pathname)) return route.fulfill({status: 503, body: "offline"});
        if (paused.has(pathname)) await paused.get(pathname);
        return route.continue();
    });
    const find = selector => page.locator(selector);
    const count = name => requests.filter(p => p === name).length;
    const click = selector => find(selector).click();
    const tab = id => click(`.nav-item[data-target="${id}"]`);
    const ready = lang => find(`.lang-text.active[data-lang="${lang}"]`).waitFor({state: "attached"});
    const language = async lang => {
        await click("#lang-switcher summary");
        const menu = await find(".language-list").boundingBox();
        const nav = await find(".navbar").boundingBox();
        assert.ok(menu.y >= nav.y + nav.height, "language choices must clear the navigation");
        const button = find(`.lang-text[data-lang="${lang}"]`);
        await button.click();
        await ready(lang);
        assert.ok(await button.isHidden());
        assert.equal(await find("#lang-switcher summary").textContent(), "🌐");
        assert.equal(await button.getAttribute("aria-pressed"), "true");
    };
    const width = async label => assert.ok(await page.evaluate(() =>
        document.documentElement.scrollWidth <= innerWidth + 1), label + " overflows viewport");
    const done = async () => {
        await page.close();
        assert.deepEqual(errors, []);
        assert.match([...assetVersions][0] || "", /^[0-9a-f]{16}$/);
        assert.equal(assetVersions.size, 1, "Styles, scripts, workers and index must share a cache version");
        assert.ok(!requests.some(name => name.endsWith(".csv") || name.endsWith("/permanent.txt")));
    };
    await page.goto(origin);
    assert.equal(await find("#copyright-end").textContent(), await page.evaluate(() => "-" + new Date().getFullYear()));
    await ready(mobile ? "en" : "kr");
    await find("#repo-last-updated").filter({hasText: "2026-12-29"}).waitFor();
    assert.deepEqual(requests.filter(name => name.startsWith("/solutions/")), []);
    assert.equal(count(workerPath), 0);
    return {page, find, count, click, tab, ready, language, width, done, fail, pause};
}

async function home(browser, mobile) {
    const {page, find, click, tab, ready, language, width, done} = await session(browser, mobile);
    const notice = find(".gold-announcement");
    for (const section of ["selectCards", "calc", "topPage"]) {
        await tab(section);
        assert.ok(await notice.isVisible());
        assert.equal(await notice.getAttribute("href"), "./gold/");
        assert.equal(await notice.getAttribute("target"), "_blank");
    }
    for (const w of mobile ? [320, 375] : [601, 731, 768, 900, 1280]) {
        await page.setViewportSize({width: w, height: mobile ? 812 : 900});
        assert.ok(await notice.evaluate(el => {
            const box = el.getBoundingClientRect();
            return box.top >= document.querySelector(".navbar").getBoundingClientRect().bottom &&
                el.scrollWidth <= el.clientWidth + 1 && el.innerText.includes("35") &&
                getComputedStyle(el.querySelector(".destination")).borderInlineStartWidth === "0px";
        }), "Announcement should fit on one line below the navbar at " + w);
    }
    assert.equal(await find(".gold-invite a").getAttribute("href"), "./gold/");
    const outline = find(".gold-invite rect");
    assert.ok((await outline.boundingBox()).height > 20);
    assert.equal(await outline.evaluate(el => getComputedStyle(el).animationName), "invite-dashes");
    await page.emulateMedia({reducedMotion: "reduce"});
    assert.equal(await outline.evaluate(el => getComputedStyle(el).animationName), "none");
    await page.emulateMedia({reducedMotion: "no-preference"});
    assert.ok(await find('.gold-invite + [data-i18n="top.h2-usage"]').isVisible());
    const about = find("dialog#about");
    const notes = find("#topPage > details#notes");
    const algorithm = find("#topPage > details#algorithm:last-child");
    assert.deepEqual(await find(".nav-item").evaluateAll(items => items.map(el => el.dataset.target)),
        ["topPage", "selectCards", "calc"]);
    assert.equal(await find(".tab-content").count(), 3);
    assert.equal(await find("#topPage .language-hints").count(), 0);
    assert.equal((await algorithm.locator("summary h2").textContent()).trim(), "Algorithm");
    assert.equal((await notes.locator("summary h2").textContent()).trim(), "LOG");
    assert.ok(await notes.locator("p").first().isHidden());
    await notes.locator("summary").click();
    assert.ok(await notes.locator("p").first().isVisible());
    assert.ok(await algorithm.locator("h3").first().isHidden());
    await notes.locator("summary").click();
    await page.evaluate(() => window.scrollTo(0, 0));
    assert.equal(await find("h2").filter({hasText: /Furthermore|站点导航|Contact us/}).count(), 0);
    for (const lang of ["zh", "ja", "en", "kr"]) {
        await language(lang);
        const dict = require(path.join(root, "lang", lang + ".json"));
        assert.equal(await find(".gold-invite > span").innerText(), dict["top.gold-intro"]);
        assert.ok((await notice.innerText()).includes(dict["top.gold-external"]));
        assert.ok((await notice.innerText()).includes(dict[mobile ? "top.gold-short" : "top.gold-announcement"]));
        if (mobile) {
            await page.setViewportSize({width: 320, height: 812});
            assert.ok(await notice.evaluate(el => el.scrollWidth <= el.clientWidth + 1), lang);
            await page.setViewportSize({width: 375, height: 812});
        }
        await page.evaluate(() => window.scrollTo(0, 0));
        if (lang === "ja" && process.env.GOLD_SHOTS)
            await page.screenshot({path: path.join(process.env.GOLD_SHOTS, "gold-legacy-" + (mobile ? "375" : "1280") + ".png")});
        assert.ok(await find('[data-i18n="top.image-notice"]').textContent().then(text => text.includes("coly")));
        assert.equal(await find('[data-i18n="top.h2-caution-content"] hr').count(), 0);
        assert.equal(await find('[data-i18n="top.h2-caution-content"] .oma-woman-bowing').count(), 0);
        assert.equal(await find('[data-i18n="top.h2-caution-content"] .oma-heart-hands').count(), 1);
        const open = find("#topPage #open-about");
        assert.equal((await open.textContent()).trim(), dict["top.about"].replace(/<[^>]+>/g, "").trim());
        await open.click();
        assert.ok(await about.evaluate(el => el.matches(":modal")));
        assert.equal(await about.locator("h2").first().textContent(), dict["about.credits"]);
        assert.equal(await about.locator("h2").last().textContent(), dict["about.disclaimer"]);
        assert.match(await about.locator(".guide-body > :first-child").textContent(), /^Contact: /);
        const mail = about.locator('a[href^="mailto:"]');
        assert.ok(await mail.isVisible());
        assert.equal(await about.locator(".language-hints [lang]").count(), 4);
        const koreanHint = about.locator('.language-hints p[lang="ko"]');
        assert.equal(await koreanHint.locator("br").count(), 0);
        assert.match(await koreanHint.textContent(), /지구본.*기계 번역.*이메일/);
        assert.ok(await about.locator('a[href="https://openmoji.org"]').isVisible());
        assert.ok(await about.locator('[data-i18n="disclaimer.text"] p').count() >= 2);
        assert.ok(await about.locator(".guide-body").evaluate(el => {
            if (el.scrollTop || el.scrollWidth > el.clientWidth + 1) return false;
            el.scrollTop = el.scrollHeight;
            return true;
        }));
        if (mobile) await about.locator("form button").tap();
        else await page.keyboard.press("Escape");
        assert.ok(await about.isHidden());
        await click('#topPage a[href="#algorithm"]');
        assert.ok(await algorithm.locator("h3").first().isVisible());
        assert.ok(await notes.locator("p").first().isHidden());
        await width(lang + " algorithm");
        await algorithm.locator("summary").click();
        assert.ok(await algorithm.locator("h3").first().isHidden());
    }
    await page.evaluate(() => localStorage.setItem("activeTab", "about"));
    await page.reload();
    await ready("kr");
    assert.ok(await find("#topPage").isVisible());
    assert.ok(await about.isHidden());
    assert.equal(await page.evaluate(() => localStorage.getItem("activeTab")), "topPage");
    await done();
    console.log((mobile ? "Mobile" : "Desktop") + ": home, About and Algorithm passed");
}

async function skillHelp(browser, mobile) {
    const {page, find, click, tab, language, width, done} = await session(browser, mobile);
    const guide = find("#skill-guide");
    async function checkNotice(container, lang) {
        const notice = container.locator('[data-i18n="guide.korean-notice"]');
        assert.equal(await notice.isVisible(), lang === "kr");
        if (lang === "kr") {
            assert.match(await notice.textContent(), /기계 번역/);
            const mail = await find('#about a[href^="mailto:"]').getAttribute("href");
            assert.equal(await notice.locator("a").getAttribute("href"), mail);
        }
    }
    const names = Object.keys(require("../classic/js/solver.js").presets[0]);
    const eligible = new Set(Object.values(cards).filter(card => card.rarity === 4).flatMap(card => card.skills));
    const filters = names.filter(key => eligible.has(key));
    const categories = new Set(names.map(key => key.split("-")[0]));
    const icons = names.map(key => {
        if (key.startsWith("事件发生率-")) return "事件发生率.png";
        const white = key + "-白.png";
        return fs.existsSync(path.join(root, "public/images/skills", white)) ? white : key + ".png";
    });
    const checkIcons = async images => {
        assert.deepEqual(await images.evaluateAll(async imgs => {
            await Promise.all(imgs.map(img => img.decode()));
            return imgs.map(img => decodeURIComponent(img.src.split("/").pop()));
        }), icons.filter((_, i) => eligible.has(names[i])));
    };
    if (mobile) {
        const tools = find("#view-options");
        const box = await tools.boundingBox();
        const main = await find(".container").boundingBox();
        assert.ok(box.x + box.width <= main.x && box.height > box.width);
        await page.evaluate(() => window.scrollBy(0, 350));
        assert.deepEqual(await tools.boundingBox(), box);
        await page.evaluate(() => window.scrollTo(0, 0));
    }
    await click("#lang-switcher summary");
    await page.keyboard.press("Escape");
    assert.ok(await find(".language-list").isHidden());
    await click("#lang-switcher summary");
    const theme = await find("html").getAttribute("data-theme");
    await click("#toggle-theme");
    assert.ok(await find(".language-list").isHidden());
    assert.notEqual(await find("html").getAttribute("data-theme"), theme);
    await click("#toggle-theme");
    assert.equal(await find("html").getAttribute("data-theme"), theme);
    await tab("calc");
    const displayOptions = find('#calc .filter-panel .display-options input[type="checkbox"]');
    assert.deepEqual(await displayOptions.evaluateAll(items => items.map(el => el.name)), ["owned", "skills", "paged"]);
    assert.equal(await find("#calc .display-options input:checked").count(), 0);
    const trigger = find("#calc .inventory-line .open-guide");
    const shortcut = find("#calc .advanced-toggle .open-guide");
    assert.equal(await find('#calc [data-i18n="guide.open"]').count(), 1);
    assert.equal(await shortcut.innerText(), "?");
    const advanced = find("#calc [name=advanced]");
    assert.ok(!await advanced.isChecked());
    assert.ok(await find("#advanced-controls").isHidden());
    const resetHelp = guide.locator('[data-i18n="guide.reset"]');
    const usage = guide.locator("#usage-tab");
    const skills = guide.locator("#skills-tab");
    const close = guide.locator("form button");
    const summary = name => guide.locator(`summary[data-i18n="guide.${name}Title"]`);
    const mode = value => click(`#calc [name=mode][value="${value}"]`);
    const checkFifthHelp = async (activeMode, dict) => {
        await summary("fifth").click();
        const visible = guide.locator('#guide-usage p[data-i18n^="guide.fifth"]:visible');
        const expected = activeMode === "none" ? [] : [
            dict[activeMode === "simple" ? "guide.fifthSimple" : "guide.fifthWeighted"],
            dict["guide.fifth"]
        ];
        assert.deepEqual(await visible.allTextContents(), expected);
    };
    assert.ok(await trigger.isVisible());
    await trigger.click();
    assert.equal(await guide.locator("#calc-tab").getAttribute("aria-selected"), "true");
    await close.click();
    await shortcut.click();
    assert.ok(!await advanced.isChecked());
    assert.ok(await guide.locator('strong[data-mode="none"]').isVisible());
    assert.equal(await usage.getAttribute("aria-selected"), "true");
    await checkFifthHelp("none");
    assert.ok(await guide.locator('[data-i18n="guide.candidates"]').isVisible());
    await summary("display").click();
    assert.ok(await resetHelp.isHidden());
    await summary("limit").click();
    assert.ok(await guide.locator('[data-i18n="guide.limit"]').isVisible());
    await usage.focus();
    await page.keyboard.press("ArrowRight");
    assert.equal(await skills.getAttribute("aria-selected"), "true");
    assert.ok(await skills.evaluate(el => el === document.activeElement));
    await page.keyboard.press("ArrowLeft");
    assert.equal(await usage.getAttribute("aria-selected"), "true");
    await close.click();
    const inventory = find(`#calc [name=inventory]`);
    await inventory.fill(corrections);
    await advanced.check();
    await mode("simple");
    const selectedSkill = find(`#calc [name=selected][value="属性-3"]`);
    const options = find(`#calc .skill-options`);
    await selectedSkill.waitFor();
    assert.deepEqual(await options.locator("input:visible").evaluateAll(items => items.map(el => el.value)), filters);
    await checkIcons(options.locator("label:visible img"));
    assert.ok(await options.evaluate(el => {
        const widths = [...el.querySelectorAll("label:not([hidden])")].map(label => label.offsetWidth);
        return new Set(widths).size > 1 && el.scrollWidth <= el.clientWidth + 1;
    }), "skill labels should wrap at their natural widths");
    await options.locator('label:has([value="属性-3"]) img').click();
    assert.ok(await selectedSkill.isChecked());
    for (const lang of ["zh", "ja", "en", "kr"]) {
        await language(lang);
        const dict = require(path.join(root, "lang", lang + ".json"));
        assert.ok(await find("#calc .filter-panel").evaluate(panel => {
            const bounds = panel.getBoundingClientRect();
            return [...panel.querySelectorAll(".display-options label")].every(label => {
                const box = label.getBoundingClientRect();
                return box.width > 0 && box.left >= bounds.left && box.right <= bounds.right &&
                    box.top >= bounds.top && box.bottom <= bounds.bottom;
            });
        }), lang + " checkboxes must fit inside the filter panel");
        await checkNotice(find("#calc"), lang);
        assert.ok(await find(`#calc [data-i18n="calc-desc-line1"]`).isVisible());
        assert.equal(await find("#general-title").textContent(), dict["ui.general"]);
        assert.equal(await find("#advanced-label").textContent(), dict["ui.mode"]);
        const limit = find('#calc .color-heading [name="limit"]');
        assert.equal(await limit.getAttribute("type"), "number");
        assert.equal(await limit.getAttribute("placeholder"), dict["ui.limitExample"]);
        assert.equal(await limit.inputValue(), "");
        assert.ok(await find(".color-heading").evaluate(el => {
            const [title, field] = el.children;
            return title.offsetTop + title.clientHeight > field.offsetTop;
        }), lang + " pair limit fits next to colors");
        assert.equal(await find('#calc [data-i18n="calc-desc-line3"]').count(), 0);
        assert.equal(await trigger.getAttribute("aria-label"), dict["guide.open"]);
        await trigger.click();
        assert.equal(await guide.locator("#calc-tab").getAttribute("aria-selected"), "true");
        assert.ok(await guide.locator(".highlight-border-calc").isVisible());
        assert.ok(await guide.locator(".highlight-border-prophecy").isVisible());
        assert.ok(await guide.locator('[data-i18n="calc-desc-line3"] .oma-warning').isVisible());
        const rule = guide.locator('[data-i18n="prophecy-special-note"]');
        assert.ok(await rule.isVisible());
        const instructions = await rule.textContent();
        assert.equal(instructions, dict["prophecy-special-note"].replace(/<[^>]+>/g, ""));
        assert.ok(await rule.locator("strong:first-child").isVisible());
        for (const selector of ["#submit-calc", "#submit-prophecy", ".prophecy-blocked button", ".only-owned span"]) {
            const label = (await find("#calc " + selector).textContent()).trim();
            assert.ok(label && instructions.includes(label), lang + " help must match " + selector);
        }
        assert.ok(await guide.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
        if (lang === "kr") {
            const link = guide.locator('[data-i18n="calc-desc-line3"] a');
            assert.equal(await link.getAttribute("href"), "https://mahoyaku.fandom.com/ko/wiki/카드");
        }
        await close.click();
        await shortcut.click();
        assert.ok(await find("#topPage [data-i18n='top.card-annotation-note'] li").count() >= 4);
        assert.deepEqual(await options.locator("label:visible span").allTextContents(),
            filters.map(key => dict["skill.name." + key]));
        assert.equal(await options.locator("label[title]").count(), 0);
        assert.deepEqual(await options.locator("input").evaluateAll(inputs => inputs.map(input =>
            document.getElementById(input.getAttribute("aria-describedby")).textContent)),
            names.flatMap(key => [dict["skill.full." + key], dict["skill.full." + key]]));
        await checkNotice(guide, lang);
        assert.ok(await guide.evaluate(el => el.matches(":modal")));
        assert.equal(await guide.getAttribute("aria-label"), dict["guide.title"]);
        assert.equal(await guide.locator(".guide-intro strong:visible").textContent(), dict["ui.simple"]);
        assert.deepEqual(await guide.locator(".guide-intro p:visible").allTextContents(),
            [dict["guide.eligibility"], dict["ui.simpleHint"], dict["guide.example"]]);
        assert.equal(await usage.textContent(), dict["guide.filters"]);
        assert.ok(await guide.locator("header").evaluate(el => el.scrollWidth <= el.clientWidth + 1));
        assert.equal(await skills.textContent(), dict["guide.categories"]);
        assert.equal(await usage.getAttribute("aria-selected"), "true");
        assert.ok(await guide.locator("#guide-skills").isHidden());
        await checkFifthHelp("simple", dict);
        assert.equal(await summary("display").textContent(), dict["guide.displayTitle"]);
        await summary("display").click();
        assert.ok(await resetHelp.isVisible());
        assert.equal(await resetHelp.textContent(), dict["guide.reset"]);
        assert.equal(await guide.locator('[data-i18n="guide.saveImage"]').innerText(), dict["guide.saveImage"]);
        if (mobile) await skills.tap();
        else await skills.click();
        assert.equal(await skills.getAttribute("aria-selected"), "true");
        assert.ok(await guide.locator("#guide-usage").isHidden());
        assert.equal(await guide.locator(".guide-body").evaluate(el => el.scrollTop), 0);
        assert.equal(await guide.locator(".guide-groups details").count(), categories.size);
        assert.deepEqual(await guide.locator("dt img").evaluateAll(imgs =>
            imgs.map(img => decodeURIComponent(img.src.split("/").pop()))), icons);
        assert.deepEqual(await guide.locator("dt span").allTextContents(),
            names.map(key => dict["skill.name." + key]));
        assert.deepEqual(await guide.locator("dt small").allTextContents(),
            names.map(key => dict["skill.full." + key]));
        assert.equal(await guide.locator("dd:not(.guide-ja), dd > *").count(), 0);
        assert.equal(await guide.locator('[data-i18n="guide.details"]').textContent(), dict["guide.details"]);
        for (const category of categories) {
            const section = guide.locator('[data-category="' + category + '"]');
            await section.locator("summary").click();
            assert.ok(await section.locator("dt small").last().isVisible());
            if (lang !== "ja") await section.locator(".guide-ja").last().waitFor();
            if (category === "休息" || category === "成功率") {
                const lines = await section.locator("dt small").last().innerText();
                assert.match(lines, /^SSR.*\nSR/);
            }
            assert.ok(await guide.locator(".guide-body").evaluate(el => el.scrollWidth <= el.clientWidth + 1),
                lang + " " + category);
            await section.locator("summary").click();
        }
        const group = guide.locator('[data-category="属性"]');
        await group.locator("summary").click();
        assert.ok(await group.locator("dt small").last().isVisible());
        assert.equal(await guide.locator("#guide-skills a").count(), 0);
        const japanese = group.locator(".guide-ja");
        if (lang === "ja") assert.ok(await japanese.first().isHidden());
        else {
            await japanese.last().waitFor();
            const ja = require("../classic/lang/ja.json");
            assert.deepEqual(await guide.locator(".guide-ja").allTextContents(),
                names.map(key => ja["skill.full." + key]));
        }
        assert.ok(await guide.evaluate(el => {
            const body = el.querySelector(".guide-body");
            const box = el.getBoundingClientRect();
            return body.scrollWidth <= body.clientWidth + 1 && box.top >= 0 && box.bottom <= innerHeight;
        }));
        if (mobile) await close.tap();
        else await page.keyboard.press("Escape");
        await guide.waitFor({state: "hidden"});
        if (!mobile) assert.ok(await shortcut.evaluate(el => el === document.activeElement));
        assert.ok(await selectedSkill.isChecked());
        assert.equal(await inventory.inputValue(), corrections);
        await mode("weighted");
        await shortcut.click();
        assert.deepEqual(await guide.locator(".guide-intro p:visible").allTextContents(),
            [dict["guide.eligibility"], dict["ui.weightedHint"], dict["guide.presets"]]);
        await checkFifthHelp("weighted", dict);
        await close.click();
        await mode("none");
        await shortcut.click();
        assert.deepEqual(await guide.locator(".guide-intro p:visible").allTextContents(),
            [dict["guide.eligibility"], dict["guide.default"]]);
        await close.click();
        await mode("simple");
        await width("help " + lang);
    }
    await mode("weighted");
    await checkIcons(options.locator("label:visible img"));
    assert.deepEqual(await options.locator("input:visible").evaluateAll(items => items.map(el => el.dataset.key)), filters);
    assert.ok(await selectedSkill.isDisabled());
    const weight = find(`#calc [name=weight]`).first();
    await options.locator("label:visible img").first().click();
    assert.ok(await weight.evaluate(el => el === document.activeElement));
    await weight.fill("2");
    await shortcut.click();
    await checkNotice(guide, "kr");
    assert.ok(await guide.locator('strong[data-mode="weighted"]').isVisible());
    assert.ok(await guide.locator('strong[data-mode="simple"]').isHidden());
    assert.equal(await guide.locator("details[open]:not(.guide-intro)").count(), 0);
    await summary("display").click();
    assert.ok(await resetHelp.isVisible());
    await page.mouse.click(4, 4);
    await guide.waitFor({state: "hidden"});
    assert.equal(await weight.inputValue(), "2");
    assert.equal(await find(`#calc .result-group`).count(), 0);
    await mode("none");
    assert.ok(await trigger.isVisible());
    await tab("selectCards");
    await find("#card-list .picker-toggle").first().waitFor();
    await find("#card-list .picker-toggle").first().click();
    const selected = await find("#selected-ids").inputValue();
    const pickerGuide = find("#picker-guide");
    await find("#picker-search").fill(" #1643 ");
    for (const lang of ["zh", "ja", "en", "kr"]) {
        await language(lang);
        const dictionary = require("../classic/lang/" + lang + ".json");
        assert.equal(await find("#picker-search").getAttribute("placeholder"), dictionary["cardmanager.search"]);
        assert.equal(await find("#picker-count").textContent(), dictionary["cardmanager.selected"].replace("{count}", "1"));
        assert.equal(await find("#card-list .card:visible").count(), 1);
        const help = find('#selectCards [aria-controls="picker-guide"]');
        assert.ok(await pickerGuide.isHidden());
        if (mobile) await help.tap();
        else await help.click();
        assert.ok(await pickerGuide.evaluate(el => el.matches(":modal")));
        assert.equal(await pickerGuide.locator("li").count(), 3);
        assert.equal(await pickerGuide.locator("details").count(), 0);
        const body = pickerGuide.locator(".guide-body");
        assert.ok(await body.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
        await pickerGuide.locator("form button").click();
        assert.equal(await find("#selected-ids").inputValue(), selected);
    }
    await done();
    console.log((mobile ? "Mobile" : "Desktop") + ": help in all modes and all four languages passed");
}

async function sharedInventory(browser) {
    const {page, tab, find, click, done} = await session(browser, false);
    await page.evaluate(() => {
        localStorage.setItem("cardInput", "84,4");
        localStorage.setItem("shoot300k.gold.skipHelp", "1");
    });
    async function openGold() {
        const opened = page.waitForEvent("popup");
        await click(".gold-announcement");
        const popup = await opened;
        popup.setDefaultTimeout(6000);
        await popup.locator("#gh-out").waitFor();
        return popup;
    }
    // Build a valid legacy Gold snapshot, then simulate two pre-sharing inventories.
    const legacy = await openGold();
    assert.equal(await legacy.locator("#gh-out").inputValue(), "84,4|-");
    await legacy.locator("#gh-out").fill("84,560|95:84");
    await legacy.locator("#gh-apply").click();
    await legacy.close();
    await page.evaluate(() => {
        localStorage.removeItem("shoot300k.collection.v1");
        localStorage.setItem("cardInput", "84,4");
    });
    const gold = await openGold();
    const ids = gold.locator("#gh-out");
    await ids.waitFor();
    assert.equal(await ids.inputValue(), "84,560,4|95:84");
    await ids.fill("84,4");
    await gold.locator("#gh-apply").click();
    await tab("selectCards");
    await find("#card-list .card").first().waitFor();
    const picker = find("#selected-ids");
    assert.equal(await picker.inputValue(), "84,4|95:84");
    assert.equal(await find("#selectCards .level-glow span").textContent(), "95:84");
    await page.evaluate(() => {
        Object.defineProperty(navigator, "clipboard", {value: {
            writeText: async value => { window.backup = value; }
        }});
    });
    await picker.fill("84,560");
    await click("#copy-backup");
    assert.equal(await page.evaluate(() => window.backup), "84,560|95:84");
    assert.equal(await ids.inputValue(), "84,4|95:84");
    for (const [value, expected] of [["560,4", ""], ["560,84,4", "95:84"], ["84,4|100:84", "100:84"]]) {
        await picker.fill(value);
        await click("#apply-selection");
        const combined = value.split("|")[0] + "|" + (expected || "-");
        await gold.waitForFunction(v => document.querySelector("#gh-out").value === v, combined);
    }
    await tab("calc");
    assert.equal(await find("#card-input").inputValue(), "84,4|100:84");
    assert.equal(await find("#calc .level-glow span").textContent(), "100:84");
    await find("#card-input").fill("560");
    assert.equal(await find("#calc .level-glow span").textContent(), "");
    await gold.reload();
    await ids.waitFor();
    assert.equal(await ids.inputValue(), "84,4|100:84");
    await ids.fill("84,4,560");
    await gold.locator("#gh-apply").click();
    await page.waitForFunction(() => document.querySelector("#selected-ids").value === "84,4,560|100:84");
    assert.equal(await ids.inputValue(), "84,4,560|100:84");
    const longList = Array.from({length: 750}, (_, i) => i + 1).join(",") + "|80:84;100:560";
    await ids.fill(longList);
    await gold.locator("#gh-apply").click();
    await gold.close();
    const reopened = await openGold();
    assert.equal(await reopened.locator("#gh-out").inputValue(), longList);
    assert.equal(await reopened.locator(".level-glow span").textContent(), "80:84;100:560");
    for (const width of [1240, 390, 820]) {
        await reopened.setViewportSize({width, height: 920});
        await reopened.waitForFunction(() => {
            const input = document.querySelector("#gh-out"), glow = document.querySelector(".level-glow");
            return input.scrollTop > 0 && Math.abs(input.scrollTop + input.clientHeight - input.scrollHeight) <= 1 &&
                Math.abs(input.scrollTop - glow.scrollTop) <= 1 && glow.clientWidth === input.clientWidth;
        });
    }
    await reopened.close();
    for (const width of [1240, 390]) {
        await page.setViewportSize({width, height: 920});
        for (const [view, field] of [["selectCards", "#selected-ids"], ["calc", "#card-input"]]) {
            await tab(view);
            assert.equal(await find(field).inputValue(), longList);
            await page.waitForFunction(selector => {
                const input = document.querySelector(selector), glow = input.nextElementSibling;
                return glow.querySelector("span").textContent === "80:84;100:560" &&
                    input.scrollTop > 0 && Math.abs(input.scrollTop + input.clientHeight - input.scrollHeight) <= 1 &&
                    Math.abs(input.scrollTop - glow.scrollTop) <= 1 && glow.clientWidth === input.clientWidth;
            }, field);
        }
    }
    await done();
    console.log("Shared inventory and SSR level round trips passed");
}

async function desktop(browser) {
    const {page, find, count, click, tab, ready, language, width, done, pause} = await session(browser, false);
    assert.equal(await find("html").getAttribute("lang"), "ko");
    await tab("selectCards");
    const picker = find("#selected-ids");
    const toggle = find('#card-list [data-id="1643"] .picker-toggle');
    await toggle.waitFor();
    assert.equal(await find("#card-list .card").count(), Object.keys(cards).length);
    assert.equal(await toggle.locator("img").getAttribute("loading"), "lazy");
    await toggle.press("Space");
    assert.equal(await picker.inputValue(), "1643");
    const search = find("#picker-search");
    const visible = find("#card-list .card:visible");
    await search.fill("彼が眠っている理由");
    assert.equal(await visible.getAttribute("data-id"), "4");
    await visible.locator(".picker-toggle").click();
    assert.equal(await picker.inputValue(), "1643,4");
    await search.fill("  wHiTe  ");
    const matches = await visible.count();
    assert.ok(matches > 1);
    assert.ok(await toggle.isVisible());
    assert.equal(await toggle.getAttribute("aria-pressed"), "true");
    await search.fill("ホワイト");
    assert.equal(await visible.count(), matches);
    await search.fill("怀特");
    assert.match(await find("#picker-count").textContent(), /2/);
    assert.ok(await find("#picker-empty").isVisible());
    await search.fill("＃１６４３");
    assert.equal(await visible.getAttribute("data-id"), "1643");
    await search.fill("彼が眠っている理由");
    await click("#filter-ssr");
    assert.ok(await find("#picker-empty").isVisible());
    assert.equal(await picker.inputValue(), "1643,4");
    await click("#filter-ssr");
    await visible.locator(".picker-toggle").click();
    await search.fill("");
    assert.equal(await picker.inputValue(), "1643");
    assert.equal(await visible.count(), Object.keys(cards).length);
    await click("#toggle-sr");
    assert.equal(await find("#card-list .selected.silver-border").count(),
        Object.values(cards).filter(card => card.rarity === 3).length);
    await click("#toggle-sr");
    assert.equal(await picker.inputValue(), "1643");
    await picker.fill("10,,249");
    await click("#apply-selection");
    await find("#card-manager-error").waitFor();
    assert.equal(await toggle.getAttribute("aria-pressed"), "true");
    await picker.fill(corrections + ",10");
    await click("#apply-selection");
    assert.equal(await picker.inputValue(), selected);
    await click("#filter-ssr");
    assert.equal(await find("#card-list .silver-border:visible").count(), 0);
    assert.ok(await find("#toggle-sr").isDisabled());
    assert.equal(count(solutionPath), 0);

    // Reopening the calculator should reuse the in-flight preload.
    const release = pause(workerPath);
    try {
        const started = page.context().waitForEvent("request", req => new URL(req.url()).pathname === workerPath);
        await tab("calc");
        await started;
        await tab("selectCards");
        await tab("calc");
    } finally {
        release();
    }
    assert.equal(await find(".use-selection").count(), 0);
    const inventory = find("#card-input");
    assert.equal(await inventory.inputValue(), selected);
    await inventory.fill(await picker.inputValue());
    const results = find("#calc .result-group");
    const blocked = find("#calc .prophecy-blocked");
    const predict = () => click("#submit-prophecy");
    const submit = () => click("#submit-calc");
    assert.equal(await inventory.inputValue(), selected);
    await submit();
    await results.nth(1).waitFor();
    assert.equal(await results.count(), 2);
    const save = results.first().locator(".save-team").last();
    const fixed = await results.first().locator(".team-card").evaluateAll(cards => cards.slice(0, 4).map(c => c.dataset.id));
    await require("./teamImage.cjs")(page, save, [...fixed, await save.getAttribute("data-fifth")]);
    assert.ok(await blocked.isHidden());
    await click("#calc-only-owned-all");
    assert.ok(await blocked.isHidden());
    await submit();
    await results.first().waitFor();
    assert.equal(await results.count(), 1);
    assert.ok(await blocked.isHidden());
    assert.equal(await find("#calc .card-unowned-calc").count(), 0);
    await tab("selectCards");
    assert.equal(await picker.inputValue(), selected);
    assert.equal(await toggle.getAttribute("aria-pressed"), "true");
    await click("#filter-ssr");
    await find('#card-list [data-id="10"].selected').waitFor();
    await tab("calc");
    await results.first().waitFor();

    const skillCase = "71,565,825,1004,1214";
    await inventory.fill(skillCase);
    await click("#calc [name=advanced]");
    await click('#calc [name="mode"][value="simple"]');
    await click('#calc [name="selected"][value="属性-3"]');
    await submit();
    await find("#calc .result-count").filter({hasText: /0/}).waitFor();
    assert.equal(await results.count(), 0, "card 71 is SR and cannot match the skill filter");
    await click('#calc [name="selected"][value="休息-1"]');
    await submit();
    const skill = find('#calc [data-id="71"] .card-skill').first();
    await skill.waitFor({state:"attached"});
    assert.equal(await results.count(), 1);
    assert.ok(!await find('#calc [name="skills"]').isChecked());
    assert.ok(await skill.isHidden());
    await click('#calc [name="skills"]');
    assert.ok(await skill.isVisible());
    for (const lang of ["zh", "ja", "en", "kr"]) {
        await language(lang);
        const dict = require(path.join(root, "lang", lang + ".json"));
        assert.equal(await inventory.inputValue(), skillCase);
        // Teams use content-visibility:auto. Off-screen innerText can be empty.
        assert.equal(await find("#calc .team-score").textContent(), dict["ui.hits"].replace("{score}", "1"));
        const card = find('#calc [data-id="71"]').first();
        assert.equal(await card.locator(".team-tags .attribute").count(), 0);
        assert.equal(await card.locator("figcaption .attribute").count(), 1);
        assert.doesNotMatch(await card.locator("figcaption").textContent(), /\|/);
        const name = await skill.locator("span").textContent();
        assert.equal(name, dict["skill.name.属性-3"]);
        if (lang !== "zh") assert.doesNotMatch(name, /\d/);
        assert.equal(await card.locator(".card-skill").count(), 2);
        assert.equal(await card.locator(".card-skills :is(button, details, [title], [aria-expanded])").count(), 0);
        assert.equal(await card.locator(".skill-detail").count(), 0);
        const before = await card.locator(".card-skills").innerHTML();
        await skill.click();
        assert.equal(await card.locator(".card-skills").innerHTML(), before);
        assert.deepEqual(await card.locator(".card-skill").allTextContents(),
            cards[71].skills.map(key => dict["skill.name." + key]));
        assert.deepEqual(await card.locator(".trait > span").allTextContents(),
            cards[71].tags.map(id => traits[id][1]));
        assert.ok(await card.locator(".trait img").first().isVisible());
        assert.ok(await card.locator(".trait > span").first().isHidden());
        await width(lang);
    }

    await click('#calc [name="mode"][value="weighted"]');
    await click('#calc [data-preset="0"]');
    assert.equal(await find('#calc [name="mode"]:checked').inputValue(), "weighted");
    assert.equal(await find('#calc [name=weight][data-key="属性-3"]').inputValue(), "1");
    await submit();
    const score = find("#calc .team-score");
    assert.match(await score.textContent(), /25/);
    assert.equal(await results.locator(".best").count(), 0);
    await click("#calc-only-owned-all");
    await inventory.fill("204,937,1243,1562,167");
    for (const color of [2, 1, 3]) await click(`#calc [name="color"][value="${color}"]`);
    await find("#calc .color-error").waitFor();
    assert.equal(await find("#calc [name=color]:checked").count(), 2);
    const limit = find("#calc [name=limit]");
    for (const value of ["0", "-1", "1.5"]) {
        await limit.fill(value);
        await submit();
        await find("#calc .validation[data-i18n='ui.limitError']").waitFor();
    }
    await limit.fill("");
    await limit.press("-");
    await submit();
    await find("#calc .validation[data-i18n='ui.limitError']").waitFor();
    await limit.press("Backspace");
    await limit.press("ArrowUp");
    assert.equal(await limit.inputValue(), "1");
    await find("#calc [name=weight]").first().fill("6");
    await submit();
    await find("#calc .validation[data-i18n='ui.weightError']").waitFor();
    for (const [preset, expected, best] of [[0, 43, 480], [1, 23, 1624]]) {
        await click(`#calc [data-preset="${preset}"]`);
        await submit();
        await score.waitFor();
        assert.equal(await results.getAttribute("data-colors"), "1,2");
        assert.equal(Number((await score.textContent()).match(/\d+/)[0]), expected);
        const star = find(`#calc .candidates [data-id="${best}"] .best`);
        await star.waitFor();
        assert.equal(await star.textContent(), "★");
        assert.deepEqual((await find("#calc .result-count").innerText()).match(/\d+/g), ["2", "1"]);
    }

    await click('#calc [name="mode"][value="none"]');
    await limit.fill("");
    await click('#calc [name=color][value="2"]');
    await inventory.fill(Object.keys(cards).join(","));
    await submit();
    await results.nth(29).waitFor({state:"attached"});
    assert.ok(!await find("#calc [name=paged]").isChecked());
    assert.equal(await find("#calc .pagination:visible").count(), 0);
    await results.nth(29).scrollIntoViewIfNeeded();
    await results.nth(30).waitFor({state:"attached"});
    assert.equal(await results.nth(30).locator("header b").textContent(), "#31");
    await language("ja");
    assert.equal(await results.nth(30).locator("header b").textContent(), "#31");
    await language("kr");
    await click("#calc [name=paged]");
    await find("#calc .pagination .next").first().click();
    assert.equal(await results.count(), 30);
    assert.equal(await results.first().locator("header b").textContent(), "#31");
    assert.ok((await results.evaluateAll(rows => rows.map(row => row.dataset.colors)))
        .every(pair => pair.split(",").includes("1")));
    await find("#calc .pagination .prev").first().click();
    assert.equal(await results.first().locator("header b").textContent(), "#1");
    await click("#calc [name=paged]");
    assert.equal(await find("#calc .pagination:visible").count(), 0);
    await inventory.fill("167,71,297");
    await submit();
    await find("#calc .result-count").filter({hasText: /0/}).waitFor();
    assert.equal(await results.count(), 0);

    assert.equal(await find('[data-target="prophecy"], #prophecy').count(), 0);
    const heading = find('#calc [data-i18n="prophecy.title"]');
    assert.ok(await blocked.isHidden());
    for (const [ids, missing] of [["71,565,825", 2], ["71,565", 3]]) {
        await inventory.fill(ids);
        assert.ok(await heading.isHidden());
        await submit();
        await find("#calc .result-count").filter({hasText: /0/}).waitFor();
        assert.ok(await heading.isHidden());
        assert.equal(await results.count(), 0);
        await predict();
        await results.first().waitFor();
        assert.ok(await heading.isVisible());
        assert.ok(await blocked.isHidden());
        assert.equal(await find("#calc .card-unowned-prophecy").count(), missing);
        assert.equal(await find("#calc .weak-note").isVisible(), missing === 3);
    }
    await click("#calc-only-owned-all");
    await submit();
    await find("#calc .result-count").filter({hasText: /0/}).waitFor();
    assert.ok(await heading.isHidden());
    assert.ok(await blocked.isHidden());
    assert.equal(await results.count(), 0);
    await click("#calc-only-owned-all");
    await inventory.fill(selected);
    await predict();
    await blocked.waitFor();
    assert.ok(await heading.isVisible());
    assert.equal(await results.count(), 0);
    assert.equal(await find("#calc .pagination:visible").count(), 0);
    assert.equal(await blocked.locator("p").textContent(), require("../classic/lang/kr.json")["prophecy.blocked"].replace("{total}", "2"));
    await blocked.locator("button").click();
    await results.nth(1).waitFor();
    assert.equal(await results.count(), 2);
    assert.ok(await heading.isHidden());
    assert.ok(await blocked.isHidden());
    assert.equal(await find("#calc .card-unowned-prophecy").count(), 0);

    // A skill filter can remove every ordinary result. Closing advanced
    // options preserves the selected skill without applying it to either action.
    await click('#calc [name=mode][value=simple]');
    await click('#calc .reset-skills');
    const recovery = find('#calc [name=selected][value="体力-4"]');
    await recovery.check();
    await predict();
    await find("#calc .card-unowned-prophecy").first().waitFor();
    assert.ok(await blocked.isHidden());
    await click("#calc [name=advanced]");
    assert.ok(await recovery.isChecked());
    assert.ok(await recovery.isDisabled());
    await predict();
    await blocked.waitFor();
    assert.equal(await results.count(), 0);
    await submit();
    await results.nth(1).waitFor();
    assert.ok(await blocked.isHidden());
    assert.equal(count(indexPath), 1);
    assert.equal(count(workerPath), 1);
    assert.equal(count(solutionPath), 0);
    await tab("selectCards");
    await page.reload();
    await ready("kr");
    await toggle.waitFor();
    assert.equal(await picker.inputValue(), selected);
    assert.equal(await find("#card-list .selected").count(), selected.split(",").length);
    await done();
    console.log("Desktop: picker, cache, four languages, skills, ranking, paging and prophecy passed");
}

async function missingCalculator(browser) {
    const {page, find, tab, fail, ready, done} = await session(browser, true);
    fail.add("/js/calc.js");
    await page.reload();
    await ready("en");
    await tab("calc");
    assert.ok(await find("#submit-calc").isDisabled());
    assert.ok(await find("#submit-prophecy").isDisabled());
    const originalURL = page.url();
    await find("#card-input").fill(selected);
    await find("#calc [name=limit]").press("Enter");
    assert.equal(page.url(), originalURL);
    fail.delete("/js/calc.js");
    await page.reload();
    await ready("en");
    assert.ok(await find("#submit-calc").isEnabled());
    assert.ok(await find("#submit-prophecy").isEnabled());
    await done();
    console.log("Calculator buttons stay disabled until the script loads");
}

async function mobile(browser) {
    const {page, find, count, click, tab, width, done, fail, ready, language} = await session(browser, true);
    fail.add(indexPath);
    await tab("selectCards");
    await find("#card-list button[data-i18n='ui.retry']").waitFor();
    assert.ok(await find("#picker-search").isDisabled());
    fail.delete(indexPath);
    await click("#card-list button[data-i18n='ui.retry']");
    await find("#card-list .card").first().waitFor();
    await find("#picker-search").fill("oz");
    await find('#card-list [data-id="4"] .picker-toggle').tap();
    await find("#picker-search").fill("アーサー");
    assert.equal(await find("#selected-ids").inputValue(), "4");
    await width("mobile picker");
    await find("#picker-search").fill("");
    fail.add(workerPath);
    fail.add(solutionPath);
    await tab("calc");
    await find("#calc .retry").waitFor();
    await find("#card-input").fill("71,565,825,1004,1214");
    await click("#submit-calc");
    await find("#calc .retry").waitFor();
    fail.delete(solutionPath);
    await click("#calc .retry");
    await find("#calc .result-group").first().waitFor();
    assert.equal(count(indexPath), 2);
    assert.equal(count(solutionPath), 3);
    await width("mobile results");
    const row = find("#calc .team-grid").first();
    assert.ok(await row.locator(".trait > span").first().isVisible());
    assert.ok(await row.locator(".trait img").first().isHidden());
    const scrollsHorizontally = el => {
        el.scrollLeft = el.scrollWidth;
        return el.scrollLeft > 0 && el.firstElementChild.offsetTop === el.lastElementChild.offsetTop;
    };
    assert.ok(await row.evaluate(scrollsHorizontally));
    assert.ok(await row.locator(".card-skills").first().isHidden());
    await click("#calc [name=skills]");
    assert.ok(await row.locator(".card-skills").first().isVisible());
    await find("#card-input").fill("204,937,1243,1562,167");
    await click("#submit-calc");
    const candidates = find("#calc .candidates").first();
    await candidates.waitFor();
    for (const lang of ["zh", "ja", "kr", "en"]) {
        await language(lang);
        await width(lang + " mobile candidates");
        assert.ok(await candidates.evaluate(scrollsHorizontally));
        assert.ok(await candidates.locator(".card-skills").first().isVisible());
        assert.ok(await find("#advanced-controls").isHidden());
    }
    await find("#card-input").fill("71,565,825,1004,1214");
    await click("#calc [name=paged]");
    await click("#calc [name=advanced]");
    await click("#calc [name=mode][value=simple]");
    await click('#calc [name=selected][value="属性-3"]');
    await click('#calc [name="mode"][value="weighted"]');
    await click('#calc [data-preset="0"]');
    await click("#calc-only-owned-all");
    await click("#submit-calc");
    await find("#calc .team-score").first().waitFor();
    assert.equal(await find("#calc .team-score").textContent(), require("../classic/lang/en.json")["ui.score"].replace("{score}", "25"));
    await click("#calc-only-owned-all");
    await click("#submit-calc");
    await find("#calc .team-score").first().waitFor();
    await width("mobile weights");
    await click("#calc [data-preset='1']");
    await find("#calc [name=weight]").first().fill("0");
    await find("#calc [name=limit]").fill("7");
    for (const color of [1, 2, 3]) await click(`#calc [name=color][value="${color}"]`);
    await find("#card-input").fill("71,565,825");
    await page.reload();
    await ready("en");
    assert.ok(await find("#calc [name=advanced]").isChecked());
    await click("#submit-prophecy");
    await find("#calc .card-unowned-prophecy .card-skill").first().waitFor();
    for (const lang of ["zh", "ja", "kr", "en"]) {
        await language(lang);
        const dict = require(path.join(root, "lang", lang + ".json"));
        assert.equal(await find("#calc .result-heading strong:visible").textContent(), dict["prophecy.title"]);
        assert.equal(await find("#calc .card-unowned-prophecy").count(), 2);
        await width(lang + " mobile prophecy");
    }
    for (const name of ["skills", "paged"]) assert.ok(await find(`#calc [name=${name}]`).isChecked());
    assert.equal(await find("#calc [name=mode]:checked").inputValue(), "weighted");
    assert.equal(await find('#calc [name="weight"]').first().inputValue(), "0");
    assert.equal(await find('#calc [name="weight"][data-key="属性-3"]').inputValue(), "5");
    assert.equal(await find("#calc [name=limit]").inputValue(), "7");
    assert.deepEqual(await find("#calc [name=color]:checked").evaluateAll(els => els.map(e => e.value)), ["1","2"]);
    await click("#calc [name=mode][value=simple]");
    assert.ok(await find('#calc [name=selected][value="属性-3"]').isChecked());
    await click("#calc [name=advanced]");
    assert.ok(await find("#advanced-controls").isHidden());
    await page.reload();
    await ready("en");
    assert.ok(await find("#advanced-controls").isHidden());
    await click("#calc [name=advanced]");
    assert.ok(await find('#calc [name=selected][value="属性-3"]').isChecked());
    assert.equal(await find("#calc .restore-options").count(), 0);
    assert.equal(await find("#card-input").inputValue(), "71,565,825");
    // A saved SR-only filter must not discard every result on the first submit.
    const retired = Object.keys(require("../classic/js/solver.js").presets[0]).filter(key =>
        !Object.values(cards).some(card => card.rarity === 4 && card.skills.includes(key)));
    if (retired.length) {
        await page.evaluate(keys => {
            localStorage.setItem("cardInput", "71,565,825,1004,1214");
            localStorage.setItem("shoot300k.calc.settings", JSON.stringify({
                mode: "simple", advanced: true, selected: keys, onlyOwned: true
            }));
        }, retired);
        await page.reload();
        await ready("en");
        await click("#submit-calc");
        await find('#calc [data-id="71"]').waitFor();
        assert.equal(await find("#calc [name=selected]:checked").count(), 0);
        assert.equal(await find("#calc .team-score").textContent(), "");
    }
    // Simulate a legacy user with only a prophecy inventory and saved filters.
    await page.evaluate(() => {
        localStorage.setItem("activeTab", "prophecy");
        localStorage.removeItem("cardInput");
        localStorage.removeItem("shoot300k.calc.settings");
        localStorage.setItem("prophecyCardInput", "71,565");
        localStorage.setItem("shoot300k.prophecy.settings", JSON.stringify({skills: true, limit: "8"}));
    });
    await page.reload();
    await ready("en");
    assert.ok(await find("#calc").isVisible());
    assert.equal(await find("#card-input").inputValue(), "71,565");
    assert.equal(await find("#calc [name=limit]").inputValue(), "8");
    assert.ok(await find("#calc [name=skills]").isChecked());
    await find("#calc [name=limit]").fill("");
    await find("#calc [name=skills]").uncheck();
    await find("#card-input").fill("");
    await page.reload();
    await ready("en");
    assert.equal(await find("#card-input").inputValue(), "");
    assert.equal(await find("#calc [name=limit]").inputValue(), "");
    assert.ok(!await find("#calc [name=skills]").isChecked());
    assert.equal(await page.evaluate(() => localStorage.getItem("prophecyCardInput")), "71,565");
    await done();
    console.log("Mobile: card index and solution failures, retry and 375px layout passed");
}

(async () => {
    fs.accessSync(path.join(solutions, "full_solution.json"), fs.constants.R_OK);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    let browser;
    try {
        browser = await chromium.launch({executablePath: process.env.TEST_BROWSER || undefined});
        if (process.env.GOLD_STRESS) {
            await require("./gold.stress.cjs")(browser, "http://127.0.0.1:" + server.address().port, cards);
            return;
        }
        await sharedInventory(browser);
        for (const width of (process.env.GOLD_WIDTHS || "1240,390").split(",").map(Number)) {
            await require("./gold.browser.cjs")(browser, "http://127.0.0.1:" + server.address().port, width);
        }
        if (process.env.GOLD_ONLY) return;
        await home(browser, false);
        await home(browser, true);
        await desktop(browser);
        await missingCalculator(browser);
        await mobile(browser);
        await skillHelp(browser, false);
        await skillHelp(browser, true);
    } finally {
        await browser?.close();
        server.close();
    }
})().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
