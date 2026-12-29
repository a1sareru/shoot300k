"use strict";

const skillKeys = Object.keys(Solver.presets[0]);
const guide = document.getElementById("skill-guide");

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
                <dt data-i18n="skill.name.${key}"></dt>
                <dd data-i18n="skill.help.${key}"></dd>`).join("")}</dl>`;
        guide.querySelector(".guide-groups").append(group);
        group.addEventListener("toggle", () => {
            if (group.open && guide.open) group.scrollIntoView({block: "nearest"});
        });
    }
    guide.addEventListener("click", event => {
        if (event.target === guide) guide.close();
    });
}

function showSkillGuide(mode) {
    for (const section of guide.querySelectorAll("[data-mode]")) {
        section.hidden = section.dataset.mode !== mode;
    }
    for (const group of guide.querySelectorAll("details")) group.open = false;
    guide.showModal();
    guide.querySelector(".guide-body").scrollTop = 0;
}

function setupCalculator(tab, prophecy) {
    tab.append(document.getElementById("calculator").content.cloneNode(true));
    const find = selector => tab.querySelector(selector);
    const form = find("form");
    const fields = form.elements;
    const input = fields.inventory;
    const storage = prophecy ? "prophecyCardInput" : "cardInput";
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
    find(".missing-note").dataset.i18n = prophecy ? "prophecy-desc-line2" : "calc-desc-line2";
    if (prophecy) find(".only-owned").remove();
    else {
        fields.owned.checked = localStorage.getItem("calcOnlyOwnedAll") === "true";
        fields.owned.onchange = () => localStorage.setItem("calcOnlyOwnedAll", fields.owned.checked);
    }
    input.oninput = () => localStorage.setItem(storage, input.value.trim());
    find(".use-selection").onclick = () => {
        const value = document.getElementById("selected-ids").value.trim();
        if (!value) return showError("alert.no-selection");
        if (!parseOwned(value)) return showError("calc.error.invalid-input");
        input.value = value;
        input.dispatchEvent(new Event("input", {bubbles: true}));
    };

    find(".color-options").innerHTML = colorKeys.map((key, i) => `
        <label class="swatch color-${i + 1}">
            <input type="checkbox" name="color" value="${i + 1}">
            <span data-i18n="${key}"></span>
        </label>`).join("");
    const checkedColors = () => Array.from(form.querySelectorAll('[name="color"]:checked'), el => +el.value);
    find(".color-options").onchange = event => {
        const tooMany = checkedColors().length > 2;
        if (tooMany) event.target.checked = false;
        find(".color-error").hidden = !tooMany;
    };

    find(".skill-grid").innerHTML = skillKeys.map((key, i) => `
        <div class="skill-field">
            <div class="skill-line">
                <input type="checkbox" name="selected" id="${tab.id}-selected-${i}" value="${key}" class="simple">
                <label data-i18n="skill.name.${key}"></label>
                <input type="text" name="weight" id="${tab.id}-weight-${i}" inputmode="numeric" class="weighted"
                    data-key="${key}" data-label="skill.name.${key}" value="${Solver.presets[0][key]}">
            </div>
            <details><summary data-label="ui.details" aria-describedby="${tab.id}-help-${i}">?</summary>
                <span id="${tab.id}-help-${i}" data-i18n="skill.help.${key}"></span>
            </details>
        </div>`).join("");
    const weights = Array.from(fields.weight);
    function setMode() {
        const mode = fields.mode.value;
        help.hidden = mode === "none";
        find(".skill-settings").hidden = mode === "none";
        for (const el of form.querySelectorAll(".simple, .weighted")) {
            el.hidden = !el.classList.contains(mode);
            if (el.matches("input")) el.disabled = el.hidden;
        }
        for (const label of form.querySelectorAll(".skill-field label")) {
            const active = label.parentElement.querySelector("input:enabled");
            if (active) label.htmlFor = active.id;
        }
    }
    for (const radio of fields.mode) radio.onchange = setMode;
    setMode();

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
        if (limit && (!/^[1-9]\d*$/.test(limit) || !Number.isSafeInteger(Number(limit)))) {
            return showError("ui.limitError", fields.limit);
        }
        const mode = fields.mode.value;
        const scores = {};
        if (mode === "weighted") {
            for (const el of weights) {
                if (!/^[0-5]$/.test(el.value.trim())) return showError("ui.weightError", el);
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
        validation.hidden = true;
        form.querySelectorAll("[aria-invalid]").forEach(el => el.removeAttribute("aria-invalid"));
        if (event.target === fields.skills) return;
        // Invalidate a pending calculation and any visible rows with outdated filters.
        ++version;
        if (loading.dataset.i18n === "ui.loading") status("");
        if (state) {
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
    fields.skills.onchange = () => tab.classList.toggle("hide-skills", !fields.skills.checked);
    retry.onclick = () => retrySubmit ? form.requestSubmit() : load();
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
}

setupSkillGuide();
setupCalculator(document.getElementById("calc"), false);
setupCalculator(document.getElementById("prophecy"), true);
