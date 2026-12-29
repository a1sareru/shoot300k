"use strict";

const skillKeys = Object.keys(Solver.presets[0]);
const guide = document.getElementById("skill-guide");

// Widget:S3k-v2 uses the white variant in controls. Results use the card's own icon.
const coloredSkills = new Set(["属性-1", "属性-3", "特性-1", "交流效果-1", "交流效果-2"]);
function skillPreview(key) {
    const icon = key.startsWith("事件发生率-") ? "事件发生率" : coloredSkills.has(key) ? key + "-白" : key;
    return `<img loading="lazy" width="22" height="22" src="public/images/skills/${icon}.png" alt="">`;
}

// The calculator and prophecy use the same glossary, labels and skill order.
function setupSkillGuide() {
    const icons = {
        体力: "体力-1", 属性: "属性-2", 特性: "特性-2", 休息: "休息-1",
        交流效果: "交流效果-3", 事件发生率: "事件发生率", 成功率: "成功率-1"
    };
    const categories = new Set(skillKeys.map(key => key.split("-")[0]));
    for (const category of categories) {
        const keys = skillKeys.filter(key => key.startsWith(category + "-"));
        const group = document.createElement("details");
        group.dataset.category = category;
        group.innerHTML = `
            <summary>
                <img loading="lazy" src="public/images/skills/${icons[category]}.png" alt="">
                <b data-i18n="guide.group.${category}"></b>
                <span class="guide-count">${keys.length}</span>
            </summary>
            <dl>${keys.map(key => `
                <dt>${skillPreview(key)}<span data-i18n="skill.name.${key}"></span>
                    <small data-i18n="skill.full.${key}"></small></dt>
                <dd><span id="help-${key}" data-i18n="skill.help.${key}"></span>
                    <small class="guide-original" data-key="${key}" hidden>
                        <a target="_blank" rel="noopener noreferrer"><span data-i18n="ui.original"></span> <b></b></a>
                        <span lang="ja"></span>
                    </small>
                </dd>`).join("")}</dl>`;
        guide.querySelector(".guide-groups").append(group);
        group.addEventListener("toggle", () => {
            if (group.open && guide.open) group.scrollIntoView({block: "nearest"});
        });
    }
    guide.addEventListener("click", event => {
        if (event.target === guide) guide.close();
    });
}

// Reuse the loaded card index. Example values belong to that card, not the whole category.
async function showJapaneseExamples() {
    if (document.documentElement.lang === "ja" || !guide.querySelector(".guide-original[hidden]")) return;
    let cards;
    try {
        cards = await getCards();
    } catch {
        return; // The translated help is still available offline.
    }
    const examples = new Map();
    for (const [id, card] of Object.entries(cards)) {
        for (const skill of card.skills) {
            if (skill.raw && !skill.unverified && !examples.has(skill.key)) {
                examples.set(skill.key, {id, raw: skill.raw});
            }
        }
        if (examples.size === skillKeys.length) break;
    }
    for (const el of guide.querySelectorAll(".guide-original")) {
        const example = examples.get(el.dataset.key);
        if (!example) continue;
        el.querySelector("a").href = "https://wiki.biligame.com/mahoyaku/Card_" + example.id;
        el.querySelector("b").textContent = "#" + example.id;
        el.querySelector('[lang="ja"]').textContent = example.raw;
        el.hidden = false;
    }
}

function showSkillGuide(mode) {
    for (const section of guide.querySelectorAll("[data-mode]")) {
        section.hidden = !section.dataset.mode.split(" ").includes(mode);
    }
    for (const group of guide.querySelectorAll("details")) group.open = false;
    guide.showModal();
    showJapaneseExamples();
    guide.querySelector(".guide-body").scrollTop = 0;
}

function setupCalculator(tab, prophecy) {
    tab.append(document.getElementById("calculator").content.cloneNode(true));
    const find = selector => tab.querySelector(selector);
    const form = find("form");
    const fields = form.elements;
    const input = fields.inventory;
    const storage = prophecy ? "prophecyCardInput" : "cardInput";
    const settingsKey = "shoot300k." + tab.id + ".settings";
    const restore = find(".restore-options");
    const results = find(".teams");
    const validation = find(".validation");
    const loading = find(".load-state");
    const retry = find(".retry");
    const submit = find(".submit-btn");
    const help = find(".open-guide");
    help.onclick = () => showSkillGuide(fields.mode.value);
    let state;
    let version = 0;
    let retrySubmit = false;

    input.id = prophecy ? "prophecy-card-input" : "card-input";
    input.value = localStorage.getItem(storage) || "";
    results.id = prophecy ? "prophecy-calc-results" : "calc-results";
    results.dataset.i18n = prophecy ? "prophcy-results-original-text" : "calc-results-original-text";
    submit.id = prophecy ? "submit-prophecy-calc" : "submit-calc";
    submit.dataset.i18n = prophecy ? "btn.prophecy" : "btn.calc";
    find(".missing-note").dataset.i18n = prophecy ? "calc-prophecy-line2" : "calc-desc-line2";
    if (prophecy) find(".only-owned").remove();
    input.oninput = () => localStorage.setItem(storage, input.value.trim());

    find(".color-options").innerHTML = colorKeys.map((key, i) => `
        <label class="swatch color-${i + 1}">
            <input type="checkbox" name="color" value="${i + 1}">
            <span data-i18n="${key}"></span>
        </label>`).join("");
    const checkedColors = () => Array.from(form.querySelectorAll('[name="color"]:checked'), el => +el.value);
    find(".color-options").oninput = event => {
        const tooMany = checkedColors().length > 2;
        if (tooMany) event.target.checked = false;
        find(".color-error").hidden = !tooMany;
    };

    const skillOptions = find(".skill-options");
    skillOptions.innerHTML = skillKeys.map(key => {
        const name = `${skillPreview(key)}<span data-i18n="skill.name.${key}"></span>`;
        return `
            <label class="simple">
                <input type="checkbox" name="selected" value="${key}" aria-describedby="help-${key}">
                ${name}
            </label>
            <label class="weighted">
                ${name}
                <input type="text" name="weight" inputmode="numeric" aria-describedby="help-${key}"
                    data-key="${key}" value="${Solver.presets[0][key]}">
            </label>`;
    }).join("");
    const weights = Array.from(fields.weight);
    const validLimit = value => !value || (/^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value)));
    const validWeight = value => /^[0-5]$/.test(value);

    // Keep both modes' preferences. Only the active mode participates in scoring.
    function settings() {
        return {
            onlyOwned: Boolean(fields.owned?.checked),
            skills: fields.skills.checked,
            paged: fields.paged.checked,
            colors: checkedColors(),
            limit: fields.limit.value.trim(),
            mode: fields.mode.value,
            selected: Array.from(fields.selected).filter(el => el.checked).map(el => el.value),
            weights: Object.fromEntries(weights.map(el => [el.dataset.key, el.value.trim()]))
        };
    }
    const defaults = settings();
    function applySettings(saved) {
        if (fields.owned) fields.owned.checked = saved.onlyOwned === true;
        fields.skills.checked = saved.skills === true;
        fields.paged.checked = saved.paged === true;
        const colors = Array.isArray(saved.colors) ? saved.colors : [];
        for (const el of fields.color) el.checked = colors.length <= 2 && colors.includes(+el.value);
        fields.limit.value = typeof saved.limit === "string" && validLimit(saved.limit) ? saved.limit : "";
        fields.mode.value = ["simple", "weighted"].includes(saved.mode) ? saved.mode : "none";
        for (const el of fields.selected) {
            el.checked = Array.isArray(saved.selected) && saved.selected.includes(el.value);
        }
        for (const el of weights) {
            const value = saved.weights?.[el.dataset.key];
            el.value = typeof value === "string" && validWeight(value) ? value : el.defaultValue;
        }
        setMode();
    }
    function rememberSettings() {
        const current = settings();
        restore.hidden = JSON.stringify(current) === JSON.stringify(defaults);
        // An incomplete edit must not overwrite the last valid value.
        if (!validLimit(current.limit)) current.limit = previous.limit;
        for (const key of skillKeys) {
            if (!validWeight(current.weights[key])) current.weights[key] = previous.weights[key];
        }
        previous = current;
        try {
            if (restore.hidden) localStorage.removeItem(settingsKey);
            else localStorage.setItem(settingsKey, JSON.stringify(current));
            if (!prophecy) localStorage.removeItem("calcOnlyOwnedAll");
        } catch {
            // A storage quota error must not interrupt the calculation.
        }
    }
    function setMode() {
        const mode = fields.mode.value;
        skillOptions.hidden = find(".skill-actions").hidden = mode === "none";
        for (const el of form.querySelectorAll(".simple, .weighted")) {
            el.hidden = !el.classList.contains(mode);
            const control = el.querySelector("input");
            if (control) control.disabled = el.hidden;
        }
    }
    for (const radio of fields.mode) radio.onchange = setMode;
    let saved;
    try {
        saved = JSON.parse(localStorage.getItem(settingsKey));
    } catch {
        // Ignore malformed preferences.
    }
    applySettings(saved || {onlyOwned: localStorage.getItem("calcOnlyOwnedAll") === "true"});
    let previous = settings();
    restore.hidden = JSON.stringify(previous) === JSON.stringify(defaults);
    restore.onclick = () => {
        applySettings(defaults);
        find(".color-error").hidden = true;
        form.dispatchEvent(new Event("input"));
        submit.focus({preventScroll: true});
    };

    function preset(index) {
        for (const el of weights) el.value = index == null ? "0" : Solver.presets[index][el.dataset.key];
        form.dispatchEvent(new Event("input"));
    }
    for (const el of form.querySelectorAll("[data-preset]")) {
        el.onclick = () => preset(Number(el.dataset.preset));
    }
    find(".reset-skills").onclick = () => {
        for (const el of fields.selected) el.checked = false;
        preset(null);
    };

    function showError(key, el) {
        validation.dataset.i18n = key;
        validation.textContent = getI18n(key);
        validation.hidden = false;
        if (el) {
            el.setAttribute("aria-invalid", "true");
            el.focus();
        }
    }

    function readOptions() {
        const limit = fields.limit.value.trim();
        if (!validLimit(limit)) {
            return showError("ui.limitError", fields.limit);
        }
        const mode = fields.mode.value;
        const scores = {};
        if (mode === "weighted") {
            for (const el of weights) {
                if (!validWeight(el.value.trim())) return showError("ui.weightError", el);
                scores[el.dataset.key] = Number(el.value);
            }
        }
        return {
            prophecy, onlyOwned: Boolean(fields.owned?.checked),
            limit: Number(limit), colors: checkedColors(), mode, weights: scores,
            selected: Array.from(fields.selected).filter(el => el.checked && !el.disabled).map(el => el.value)
        };
    }

    function goToPage(page) {
        state.page = page;
        renderPage(tab, state, goToPage);
        find(".result-heading").scrollIntoView({block: "start"});
    }

    function status(key) {
        loading.dataset.i18n = key;
        loading.textContent = getI18n(key);
        retry.hidden = key !== "calc.error.load-failure";
    }

    async function load(query) {
        const current = ++version;
        status("ui.loading");
        try {
            const {cards, groups} = await getCalculationData();
            if (current !== version) return;
            if (query) {
                state?.observer?.disconnect();
                state = {...query, cards, page: 1, ...Solver.solve(groups, cards, query.owned, query.options)};
                delete results.dataset.i18n;
                renderPage(tab, state, goToPage);
            }
            status("");
        } catch (error) {
            if (current !== version) return;
            console.warn(error);
            retrySubmit = Boolean(query);
            status("calc.error.load-failure");
        }
    }

    form.addEventListener("input", event => {
        if (event.target !== input) rememberSettings();
        if (event.target === fields.skills) return;
        if (event.target === fields.paged) {
            if (state) {
                state.page = 1;
                renderPage(tab, state, goToPage);
            }
            return;
        }
        validation.hidden = true;
        form.querySelectorAll("[aria-invalid]").forEach(el => el.removeAttribute("aria-invalid"));
        // Invalidate a pending calculation and any visible rows with outdated filters.
        ++version;
        if (loading.dataset.i18n === "ui.loading") status("");
        if (state) {
            state.observer?.disconnect();
            state = null;
            results.replaceChildren();
            find(".result-count").textContent = "";
            find(".weak-note").hidden = true;
            for (const nav of tab.querySelectorAll(".pagination")) nav.hidden = true;
        }
    });
    form.onsubmit = event => {
        event.preventDefault();
        validation.hidden = true;
        find(".color-error").hidden = true;
        const owned = parseOwned(input.value);
        if (!owned) return showError("calc.error.invalid-input", input);
        const options = readOptions();
        if (options) load({owned, options});
    };
    retry.onclick = () => retrySubmit ? form.requestSubmit() : load();
    tab.addEventListener("preload", () => { if (!state && !loading.textContent) load(); });
    document.addEventListener("languagechange", () => {
        for (const label of skillOptions.querySelectorAll("label")) {
            const description = label.querySelector("input").getAttribute("aria-describedby");
            label.title = document.getElementById(description).textContent;
        }
        if (state) renderPage(tab, state, goToPage);
    });
    results.addEventListener("error", event => {
        const img = event.target;
        if (img.tagName !== "IMG") return;
        if (img.classList.contains("portrait")) img.replaceWith(getI18n("ui.imageError"));
        else img.hidden = true;
    }, true);
}

setupSkillGuide();
setupCalculator(document.getElementById("calc"), false);
setupCalculator(document.getElementById("prophecy"), true);
