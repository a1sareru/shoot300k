// Manual regression: node tests/browser.cjs
// Playwright may be supplied via NODE_PATH. TEST_BROWSER selects a Chromium executable.
// Build the solutions first, or point SOLUTIONS_DIR at the matching build.
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const {once} = require("node:events");
const {chromium} = require("playwright");

const root = path.resolve(__dirname, "..");
const solutions = fs.realpathSync(process.env.SOLUTIONS_DIR || path.join(root, "solutions"));
const indexPath = "/public/data/card_index.json";
const solutionPath = "/solutions/full_solution.json";
const cards = require(path.join(root, indexPath));
const corrections = "10,249,732,1214,1643";
const selected = "1643,1214,732,249,10";
const types = {
    ".html": "text/html", ".css": "text/css", ".js": "text/javascript",
    ".json": "application/json", ".webmanifest": "application/manifest+json",
    ".svg": "image/svg+xml", ".png": "image/png", ".gif": "image/gif", ".ico": "image/x-icon"
};

// The development server must never expose the checkout root or follow symlinks.
const server = http.createServer(async (req, res) => {
    try {
        const url = new URL(req.url, "http://localhost");
        const name = decodeURIComponent(url.pathname.slice(1)) || "index.html";
        if (name === "repo-last-update" || name === "data-last-update") {
            return res.end("2026-12-29");
        }
        const [dir, ...parts] = name.split("/");
        const directory = ["js", "css", "public", "lang", "static", "solutions"].includes(dir);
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
    await page.route("**/*", async route => {
        const {origin: host, pathname} = new URL(route.request().url());
        if (host !== origin) return route.abort();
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
    };
    await page.goto(origin);
    assert.equal(await find("#copyright-end").textContent(), await page.evaluate(() => "-" + new Date().getFullYear()));
    await ready(mobile ? "en" : "kr");
    await find("#repo-last-updated").filter({hasText: "2026-12-29"}).waitFor();
    assert.deepEqual(requests.filter(name => name.startsWith("/solutions/")), []);
    return {page, find, count, click, tab, ready, language, width, done, fail, pause};
}

async function skillHelp(browser, mobile) {
    const {page, find, click, tab, language, width, done} = await session(browser, mobile);
    const guide = find("#skill-guide");
    async function checkNotice(container, lang) {
        const notice = container.locator('[data-i18n="guide.korean-notice"]');
        assert.equal(await notice.isVisible(), lang === "kr");
        if (lang === "kr") {
            assert.match(await notice.textContent(), /기계 번역/);
            const mail = await find('#about [data-i18n="contact-us"] a[href^="mailto:"]').getAttribute("href");
            assert.equal(await notice.locator("a").getAttribute("href"), mail);
        }
    }
    const names = Object.keys(require("../js/solver.js").presets[0]);
    const categories = new Set(names.map(key => key.split("-")[0]));
    const previews = new Map();
    for (const {skills} of Object.values(cards)) {
        for (const {key, icon} of skills) {
            if (icon && (!previews.has(key) || icon.endsWith("-白.png"))) previews.set(key, icon);
        }
    }
    const icons = names.map(key => previews.get(key));
    const checkIcons = async images => {
        assert.deepEqual(await images.evaluateAll(async imgs => {
            await Promise.all(imgs.map(img => img.decode()));
            return imgs.map(img => decodeURIComponent(img.src.split("/").pop()));
        }), icons);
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
    for (const id of ["calc", "prophecy"]) {
        await tab(id);
        const trigger = find(`#${id} .open-guide`);
        const mode = value => click(`#${id} [name=mode][value="${value}"]`);
        assert.ok(await trigger.isVisible());
        await trigger.click();
        assert.ok(await guide.locator('[data-mode="none"]').isVisible());
        await guide.locator("button").click();
        const inventory = find(`#${id} [name=inventory]`);
        await inventory.fill(corrections);
        await mode("simple");
        const selectedSkill = find(`#${id} [name=selected][value="属性-3"]`);
        const options = find(`#${id} .skill-options`);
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
            await checkNotice(find("#" + id), lang);
            assert.ok(await find(`#${id} [data-i18n="calc-desc-line1"]`).isVisible());
            assert.ok(await find(`#${id} .missing-note .highlight-border-${id}`).isVisible());
            assert.ok(await find(`#${id} [data-i18n="calc-desc-line3"] .oma-warning`).isVisible());
            if (lang === "kr") {
                const link = find(`#${id} [data-i18n="calc-desc-line3"] a`);
                assert.equal(await link.getAttribute("href"), "https://mahoyaku.fandom.com/ko/wiki/카드");
            }
            assert.ok(await find("#topPage [data-i18n='top.card-annotation-note'] li").count() >= 4);
            assert.ok(await find("#card-manager-description details li").count() >= 3);
            assert.ok(await find("#about [data-i18n='disclaimer.text'] p").count() >= 2);
            assert.deepEqual(await options.locator("label:visible span").allTextContents(),
                names.map(key => dict["skill.name." + key]));
            assert.equal(await options.locator("label:visible").first().getAttribute("title"), dict["skill.help." + names[0]]);
            await trigger.click();
            await guide.waitFor();
            await checkNotice(guide, lang);
            assert.ok(await guide.evaluate(el => el.matches(":modal")));
            assert.equal(await guide.locator("header strong").textContent(), dict["guide.title"]);
            assert.equal(await guide.locator(".guide-intro:visible strong").textContent(), dict["ui.simple"]);
            assert.equal(await guide.locator("details").count(), categories.size);
            assert.deepEqual(await guide.locator("dt img").evaluateAll(imgs =>
                imgs.map(img => decodeURIComponent(img.src.split("/").pop()))), icons);
            assert.deepEqual(await guide.locator("dt span").allTextContents(),
                names.map(key => dict["skill.name." + key]));
            assert.deepEqual(await guide.locator("dt small").allTextContents(),
                names.map(key => dict["skill.full." + key]));
            assert.deepEqual(await guide.locator("dd > span").allTextContents(),
                names.map(key => dict["skill.help." + key]));
            const group = guide.locator('[data-category="属性"]');
            await group.locator("summary").click();
            assert.ok(await group.locator("dd").last().isVisible());
            assert.equal(await group.locator("dd > span").last().textContent(), dict["skill.help.属性-3"]);
            const examples = group.locator(".guide-original");
            if (lang === "ja") assert.ok(await examples.first().isHidden());
            else {
                await examples.last().waitFor();
                for (const {key, href, raw} of await guide.locator(".guide-original").evaluateAll(els =>
                    els.map(el => ({key: el.dataset.key, href: el.querySelector("a").href,
                        raw: el.querySelector('[lang="ja"]').textContent})))) {
                    const card = cards[href.split("Card_")[1]];
                    assert.ok(card.skills.some(s => s.key === key && s.raw === raw && !s.unverified));
                }
            }
            assert.ok(await guide.evaluate(el => {
                const body = el.querySelector(".guide-body");
                const box = el.getBoundingClientRect();
                return body.scrollWidth <= body.clientWidth + 1 && box.top >= 0 && box.bottom <= innerHeight;
            }));
            if (mobile) await guide.locator("button").tap();
            else await page.keyboard.press("Escape");
            await guide.waitFor({state: "hidden"});
            if (!mobile) assert.ok(await trigger.evaluate(el => el === document.activeElement));
            assert.ok(await selectedSkill.isChecked());
            assert.equal(await inventory.inputValue(), corrections);
            await width("help " + lang);
        }
        await mode("weighted");
        await checkIcons(options.locator("label:visible img"));
        assert.ok(await selectedSkill.isDisabled());
        const weight = find(`#${id} [name=weight]`).first();
        await options.locator("label:visible img").first().click();
        assert.ok(await weight.evaluate(el => el === document.activeElement));
        await weight.fill("2");
        await trigger.click();
        await checkNotice(guide, "kr");
        assert.ok(await guide.locator('[data-mode="weighted"]').isVisible());
        assert.ok(await guide.locator('[data-mode="simple"]').isHidden());
        assert.equal(await guide.locator("details[open]").count(), 0);
        await page.mouse.click(4, 4);
        await guide.waitFor({state: "hidden"});
        assert.equal(await weight.inputValue(), "2");
        assert.equal(await find(`#${id} .result-group`).count(), 0);
        await mode("none");
        assert.ok(await trigger.isVisible());
    }
    await done();
    console.log((mobile ? "Mobile" : "Desktop") + ": help in both modes, both tabs and all four languages passed");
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

    // Both tabs should share the same in-flight preload, even on a slow network.
    const release = pause(solutionPath);
    try {
        const started = page.waitForRequest("**" + solutionPath);
        await tab("calc");
        await started;
        await tab("prophecy");
        await tab("calc");
    } finally {
        release();
    }
    assert.equal(await find(".use-selection").count(), 0);
    const inventory = find("#card-input");
    assert.equal(await inventory.inputValue(), "");
    await inventory.fill(await picker.inputValue());
    const results = find("#calc .result-group");
    const submit = () => click("#submit-calc");
    assert.equal(await inventory.inputValue(), selected);
    await submit();
    await results.nth(1).waitFor();
    assert.equal(await results.count(), 2);
    await click("#calc-only-owned-all");
    await submit();
    await results.first().waitFor();
    assert.equal(await results.count(), 1);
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
    await click('#calc [name="mode"][value="simple"]');
    await click('#calc [name="selected"][value="属性-3"]');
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
        assert.ok(!before.includes(cards[71].skills[0].raw));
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
    assert.match(await score.textContent(), /31/);
    await click("#calc-only-owned-all");
    await inventory.fill("204,937,1243,1562,167");
    for (const color of [2, 1, 3]) await click(`#calc [name="color"][value="${color}"]`);
    await find("#calc .color-error").waitFor();
    assert.equal(await find("#calc [name=color]:checked").count(), 2);
    const limit = find("#calc [name=limit]");
    await limit.fill("0");
    await submit();
    await find("#calc .validation[data-i18n='ui.limitError']").waitFor();
    await limit.fill("1");
    await find("#calc [name=weight]").first().fill("6");
    await submit();
    await find("#calc .validation[data-i18n='ui.weightError']").waitFor();
    for (const [preset, expected, best] of [[0, 43, 480], [1, 23, 1624]]) {
        await click(`#calc [data-preset="${preset}"]`);
        await submit();
        await score.waitFor();
        assert.equal(await results.getAttribute("data-colors"), "1,2");
        assert.equal(Number((await score.textContent()).match(/\d+/)[0]), expected);
        await find(`#calc .candidates [data-id="${best}"] .best`).waitFor();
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

    await tab("prophecy");
    assert.ok(!await find("#prophecy [name=skills]").isChecked());
    assert.ok(!await find("#prophecy [name=paged]").isChecked());
    const prophecy = find("#prophecy-card-input");
    assert.equal(await prophecy.inputValue(), "");
    await prophecy.fill(await picker.inputValue());
    assert.equal(await prophecy.inputValue(), selected);
    for (const [ids, missing] of [["71,565,825", 2], ["71,565", 3]]) {
        await prophecy.fill(ids);
        await click("#submit-prophecy-calc");
        await find("#prophecy .result-group").waitFor();
        assert.equal(await find("#prophecy .card-unowned-prophecy").count(), missing);
        assert.equal(await find("#prophecy .weak-note").isVisible(), missing === 3);
    }
    assert.equal(count(indexPath), 1);
    assert.equal(count(solutionPath), 1);
    await tab("selectCards");
    await page.reload();
    await ready("kr");
    await toggle.waitFor();
    assert.equal(await picker.inputValue(), "");
    assert.equal(await find("#card-list .selected").count(), 0);
    await done();
    console.log("Desktop: picker, cache, four languages, skills, ranking, paging and prophecy passed");
}

async function mobile(browser) {
    const {page, find, count, click, tab, width, done, fail, ready, language} = await session(browser, true);
    fail.add(indexPath);
    await tab("selectCards");
    await find("#card-list button[data-i18n='ui.retry']").waitFor();
    fail.delete(indexPath);
    await click("#card-list button[data-i18n='ui.retry']");
    await find("#card-list .card").first().waitFor();
    await width("mobile picker");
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
        if (lang === "kr") {
            for (const id of ["calc", "prophecy"]) {
                const link = find(`#${id} [data-i18n="calc-desc-line3"] a`);
                assert.equal(await link.getAttribute("href"), "https://mahoyaku.fandom.com/ko/wiki/카드");
            }
        }
    }
    await find("#card-input").fill("71,565,825,1004,1214");
    await click("#calc [name=paged]");
    await click("#calc [name=mode][value=simple]");
    await click('#calc [name=selected][value="属性-3"]');
    await click('#calc [name="mode"][value="weighted"]');
    await click('#calc [data-preset="0"]');
    await click("#submit-calc");
    await find("#calc .team-score").first().waitFor();
    await width("mobile weights");
    await click("#calc [data-preset='1']");
    await find("#calc [name=weight]").first().fill("0");
    await find("#calc [name=limit]").fill("7");
    for (const color of [1, 2, 3]) await click(`#calc [name=color][value="${color}"]`);
    await tab("prophecy");
    assert.ok(await find("#prophecy .restore-options").isHidden());
    await find("#prophecy-card-input").fill("71,565,825");
    await click("#prophecy [name=skills]");
    await page.reload();
    await ready("en");
    assert.ok(await find("#prophecy [name=skills]").isChecked());
    assert.ok(!await find("#prophecy [name=paged]").isChecked());
    await click("#submit-prophecy-calc");
    await find("#prophecy .card-skill").first().waitFor();
    await tab("calc");
    for (const name of ["skills", "paged"]) assert.ok(await find(`#calc [name=${name}]`).isChecked());
    assert.equal(await find("#calc [name=mode]:checked").inputValue(), "weighted");
    assert.equal(await find('#calc [name="weight"]').first().inputValue(), "0");
    assert.equal(await find('#calc [name="weight"][data-key="属性-3"]').inputValue(), "5");
    assert.equal(await find("#calc [name=limit]").inputValue(), "7");
    assert.deepEqual(await find("#calc [name=color]:checked").evaluateAll(els => els.map(e => e.value)), ["1","2"]);
    await click("#calc [name=mode][value=simple]");
    assert.ok(await find('#calc [name=selected][value="属性-3"]').isChecked());
    await click("#calc .restore-options");
    await page.reload();
    await ready("en");
    assert.equal(await find("#card-input").inputValue(), "71,565,825,1004,1214");
    assert.ok(await find("#calc .restore-options").isHidden());
    assert.equal(await find("#calc [name=mode]:checked").inputValue(), "none");
    assert.equal(await find("#calc [type=checkbox]:checked").count(), 0);
    assert.equal(await find("#calc [name=limit]").inputValue(), "");
    assert.ok(await find("#prophecy [name=skills]").isChecked());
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
        await desktop(browser);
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
