"use strict";

const skillKeys = Object.keys(Solver.presets[0]);
const guide = document.getElementById("skill-guide");
const guideTabs = Array.from(guide.querySelectorAll('[role="tab"]'));

function selectGuideTab(active) {
    for (const tab of guideTabs) {
        const selected = tab === active;
        tab.tabIndex = selected ? 0 : -1;
        tab.setAttribute("aria-selected", String(selected));
        document.getElementById(tab.getAttribute("aria-controls")).hidden = !selected;
    }
    guide.querySelector(".guide-body").scrollTop = 0;
    if (active.id === "skills-tab") showJapaneseSkillNames();
}

function skillPreview(key) {
    return `<img loading="lazy" width="22" height="22" src="public/images/skills/${skillIconName(key)}" alt="">`;
}

// Reuse the calculator's skill order in the glossary.
function setupSkillGuide() {
    guideTabs.forEach((tab, index) => {
        tab.addEventListener("click", () => selectGuideTab(tab));
        tab.addEventListener("keydown", event => {
            const count = guideTabs.length;
            const next = {
                ArrowLeft: (index + count - 1) % count,
                ArrowRight: (index + 1) % count,
                Home: 0, End: count - 1
            }[event.key];
            if (next === undefined) return;
            event.preventDefault();
            selectGuideTab(guideTabs[next]);
            guideTabs[next].focus();
        });
    });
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
                    <small id="help-${key}" data-i18n="skill.full.${key}"></small></dt>
                <dd class="guide-ja" data-key="${key}" lang="ja"></dd>`).join("")}</dl>`;
        guide.querySelector(".guide-groups").append(group);
    }
    const body = guide.querySelector(".guide-body");
    body.addEventListener("toggle", event => {
        const group = event.target;
        if (!guide.open || !group.open || group.classList.contains("guide-intro")) return;
        const bounds = body.getBoundingClientRect();
        const box = group.getBoundingClientRect();
        if (box.bottom > bounds.bottom) {
            body.scrollTop += Math.min(box.top - bounds.top, box.bottom - bounds.bottom);
        }
    }, true);
    guide.addEventListener("click", event => {
        if (event.target === guide) guide.close();
    });
}

// Show the Japanese skill effect alongside the translated text.
async function showJapaneseSkillNames() {
    if (document.documentElement.lang === "ja") return;
    let ja;
    try {
        ja = await getDictionary("ja");
    } catch {
        return; // The current language remains available offline.
    }
    for (const el of guide.querySelectorAll(".guide-ja")) {
        el.textContent = ja["skill.full." + el.dataset.key];
    }
}

function showSkillGuide(mode, active) {
    for (const section of guide.querySelectorAll("[data-mode]")) {
        section.hidden = !section.dataset.mode.split(" ").includes(mode);
    }
    for (const group of guide.querySelectorAll("details")) group.open = group.classList.contains("guide-intro");
    selectGuideTab(active);
    guide.showModal();
    active.focus({preventScroll: true});
}

function setupCalculator(tab) {
    const find = selector => tab.querySelector(selector);
    const form = find("form");
    const fields = form.elements;
    const input = fields.inventory;
    const settingsKey = "shoot300k." + tab.id + ".settings";
    const results = find(".teams");
    const validation = find(".validation");
    const loading = find(".load-state");
    const retry = find(".retry");
    const submit = find("#submit-calc");
    const predict = find("#submit-prophecy");
    const advanced = find("#advanced-controls");
    const activeMode = () => fields.advanced.checked ? fields.mode.value : "none";
    for (const help of form.querySelectorAll(".open-guide")) {
        help.onclick = () => showSkillGuide(activeMode(), document.getElementById(help.dataset.guide));
    }
    let state;
    let version = 0;
    let retrySubmit;

    // Import the old prophecy tab once, without mixing inventories or overwriting
    // an intentionally empty calculator. Leave the original records untouched.
    const storedInput = localStorage.getItem("cardInput");
    input.value = storedInput ?? localStorage.getItem("prophecyCardInput") ?? "";
    if (storedInput === null) {
        const previousSettings = localStorage.getItem("shoot300k.prophecy.settings");
        if (input.value || previousSettings) {
            try {
                if (previousSettings && !localStorage.getItem(settingsKey) && !localStorage.getItem("calcOnlyOwnedAll")) {
                    localStorage.setItem(settingsKey, previousSettings);
                }
                localStorage.setItem("cardInput", input.value);
            } catch {
                // The old input is still usable if storage is full.
            }
        }
    }
    const display = setupInventoryEditor(input);
    const restore = find("#restore-owned");
    const collectionKey = "shoot300k.collection.v1";
    const draftKey = "shoot300k.trialFor";
    let ownedText = input.value;
    function followCollection(force = false) {
        const raw = localStorage.getItem(collectionKey);
        if (!raw) return;
        let collection;
        try {
            collection = JSON.parse(raw);
            if (typeof collection.ids !== "string" || typeof collection.levels !== "string") return;
        } catch {
            return;
        }
        const last = localStorage.getItem(draftKey);
        ownedText = inventoryText(collection);
        // A level-only update should not overwrite a trial card list.
        if (force || last?.split("|")[0] !== collection.ids || (last !== ownedText && input.value === last)) {
            display(ownedText);
            input.dispatchEvent(new Event("input", { bubbles: true }));
        }
        restore.hidden = input.value === ownedText;
    }
    restore.onclick = () => followCollection(true);
    document.addEventListener("collectionchange", () => followCollection());
    window.addEventListener("storage", event => {
        if (event.key === collectionKey) followCollection();
    });
    input.oninput = () => {
        try {
            if (!localStorage.getItem(collectionKey) && localStorage.getItem("shoot300k.initialCards") === null)
                localStorage.setItem("shoot300k.initialCards", ownedText);
            localStorage.setItem(draftKey, ownedText);
            localStorage.setItem("cardInput", input.value.trim());
            restore.hidden = !localStorage.getItem(collectionKey) || input.value === ownedText;
        } catch {
            // Keep the current calculation usable without persistence.
        }
    };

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
    let availableSkills;
    const validLimit = value => !value || (/^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value)));
    const validWeight = value => /^[0-5]$/.test(value);

    // Keep both modes' preferences. Only the active mode participates in scoring.
    function settings() {
        return {
            onlyOwned: fields.owned.checked,
            advanced: fields.advanced.checked,
            skills: fields.skills.checked,
            paged: fields.paged.checked,
            colors: checkedColors(),
            limit: fields.limit.value.trim(),
            mode: fields.mode.value,
            selected: Array.from(fields.selected).filter(el => el.checked).map(el => el.value),
            weights: Object.fromEntries(weights.map(el => [el.dataset.key, el.value.trim()]))
        };
    }
    const defaults = JSON.stringify(settings());
    function applySettings(saved) {
        fields.owned.checked = saved.onlyOwned === true;
        fields.advanced.checked = saved.advanced === true;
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
        // An incomplete edit must not overwrite the last valid value.
        if (fields.limit.validity.badInput || !validLimit(current.limit)) current.limit = previous.limit;
        for (const key of skillKeys) {
            if (!validWeight(current.weights[key])) current.weights[key] = previous.weights[key];
        }
        previous = current;
        try {
            const serialized = JSON.stringify(current);
            if (serialized === defaults) localStorage.removeItem(settingsKey);
            else localStorage.setItem(settingsKey, serialized);
            localStorage.removeItem("calcOnlyOwnedAll");
        } catch {
            // A storage quota error must not interrupt the calculation.
        }
    }
    function setMode() {
        advanced.hidden = advanced.disabled = !fields.advanced.checked;
        const mode = activeMode();
        find(".skill-actions").hidden = mode === "none";
        skillOptions.hidden = mode === "none" || !availableSkills;
        for (const el of form.querySelectorAll(".simple, .weighted")) {
            const control = el.querySelector("input");
            el.hidden = !el.classList.contains(mode) ||
                (control && availableSkills && !availableSkills.has(control.dataset.key || control.value));
            if (control) control.disabled = el.hidden;
        }
    }
    fields.advanced.oninput = setMode;
    for (const radio of fields.mode) radio.onchange = setMode;
    let saved;
    try {
        saved = JSON.parse(localStorage.getItem(settingsKey));
    } catch {
        // Ignore malformed preferences.
    }
    applySettings(saved || {onlyOwned: localStorage.getItem("calcOnlyOwnedAll") === "true"});
    let previous = settings();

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
        if (fields.limit.validity.badInput || !validLimit(limit)) {
            return showError("ui.limitError", fields.limit);
        }
        const mode = activeMode();
        const scores = {};
        if (mode === "weighted") {
            for (const el of weights) {
                if (el.disabled) continue;
                if (!validWeight(el.value.trim())) return showError("ui.weightError", el);
                scores[el.dataset.key] = Number(el.value);
            }
        }
        return {
            onlyOwned: fields.owned.checked,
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
            const {cards, traits, solve} = await getCalculationData();
            // Use the whole index, including potential loans. Keep SR-only skills
            // in the glossary, but drop obsolete choices from saved filters.
            if (!availableSkills) {
                availableSkills = new Set(Object.values(cards).flatMap(Solver.scoringSkills));
                for (const el of fields.selected) {
                    if (!availableSkills.has(el.value)) el.checked = false;
                }
                setMode();
            }
            if (current !== version) return;
            if (query) {
                // A submission can precede the first successful preload.
                query.options.selected = query.options.selected.filter(key => availableSkills.has(key));
                const result = await solve(query.owned, query.options);
                if (current !== version) return;
                state?.observer?.disconnect();
                state = {...query, cards, traits, page: 1, ...result};
                delete results.dataset.i18n;
                renderPage(tab, state, goToPage);
            }
            status("");
        } catch (error) {
            if (current !== version) return;
            console.warn(error);
            retrySubmit = query && (query.options.predict ? predict : submit);
            status("calc.error.load-failure");
        }
    }

    form.addEventListener("input", event => {
        if (event.target !== input) rememberSettings();
        if (event.target === fields.skills ||
            (event.target === fields.advanced && fields.mode.value === "none")) return;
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
            showResultType(tab);
            for (const nav of tab.querySelectorAll(".pagination")) nav.hidden = true;
        }
    });
    followCollection();
    form.onsubmit = async event => {
        event.preventDefault();
        validation.hidden = true;
        find(".color-error").hidden = true;
        let text = input.value;
        if (text.includes("|") || /^\s*ID:/i.test(text)) {
            try {
                const { splitBackup } = await import("../public/inventory.mjs?v=dev");
                if (text !== input.value) return;
                text = splitBackup(text)?.ids ?? text;
            } catch {
                return showError("calc.error.load-failure", input);
            }
        }
        const owned = parseOwned(text);
        if (!owned) return showError("calc.error.invalid-input", input);
        const options = readOptions();
        if (options) {
            options.predict = event.submitter === predict;
            load({owned, options});
        }
    };
    retry.onclick = () => retrySubmit ? form.requestSubmit(retrySubmit) : load();
    find(".prophecy-blocked button").onclick = () => {
        state.options.predict = false;
        goToPage(1);
    };
    tab.addEventListener("preload", () => { if (!state && !loading.textContent) load(); });
    document.addEventListener("languagechange", () => {
        if (state) renderPage(tab, state, goToPage);
    });
    results.addEventListener("error", event => {
        const img = event.target;
        if (img.tagName !== "IMG") return;
        if (img.classList.contains("portrait")) img.replaceWith(getI18n("ui.imageError"));
        else img.hidden = true;
    }, true);

    // Keep card IDs out of the URL if the calculator fails to initialize.
    submit.disabled = predict.disabled = false;
}

setupSkillGuide();
setupCalculator(document.getElementById("calc"));
