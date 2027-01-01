let currentLangDict = {};
const dictionaries = new Map();
let languageRequest = 0;

function getI18n(key, params = {}, fallback = "") {
    const template = currentLangDict[key] || fallback;
    return template.replace(/\{(\w+)\}/g, (_, k) => params[k] ?? "");
}

function languageCode(value) {
    const code = (value || "").toLowerCase().split(/[-_]/)[0];
    if (code === "ko") return "kr";
    return ["zh", "ja", "en", "kr"].includes(code) ? code : null;
}

function translatePage() {
    // data-i18n HTML comes only from our dictionaries. Card data is escaped separately.
    for (const el of document.querySelectorAll("[data-i18n]")) {
        const value = getI18n(el.dataset.i18n, JSON.parse(el.dataset.i18nParams || "{}"));
        if (!value) continue;
        if ("placeholder" in el) el.placeholder = value;
        else el.innerHTML = value;
    }
    for (const el of document.querySelectorAll("[data-label]")) {
        el.setAttribute("aria-label", getI18n(el.dataset.label));
    }
    document.dispatchEvent(new Event("languagechange"));
}

function getDictionary(lang) {
    if (!dictionaries.has(lang)) {
        dictionaries.set(lang, fetchJSON("lang/" + lang + ".json?v=dev").catch(error => {
            dictionaries.delete(lang);
            throw error;
        }));
    }
    return dictionaries.get(lang);
}

async function loadLanguage(lang) {
    const request = ++languageRequest;
    const error = document.getElementById("language-error");
    error.hidden = true;
    let dict;
    try {
        dict = await getDictionary(lang);
    } catch {
        if (request !== languageRequest) return;
        error.hidden = false;
        error.textContent = getI18n("ui.retry", {}, "重试 / 再試行 / Retry / 재시도");
        error.onclick = () => loadLanguage(lang);
        return;
    }
    if (request !== languageRequest) return;
    currentLangDict = dict;
    document.documentElement.lang = lang === "kr" ? "ko" : lang;
    localStorage.setItem("lang", lang);
    for (const el of document.querySelectorAll(".lang-text")) {
        const active = el.dataset.lang === lang;
        el.classList.toggle("active", active);
        el.setAttribute("aria-pressed", String(active));
    }
    translatePage();
    for (const control of document.querySelectorAll("#view-options [data-label]")) {
        control.title = getI18n(control.dataset.label);
    }
}

document.addEventListener("DOMContentLoaded", () => {
    const lang = languageCode(localStorage.getItem("lang")) || languageCode(navigator.language) || "zh";
    const picker = document.getElementById("lang-switcher");
    const toggle = picker.querySelector("summary");
    function closePicker() {
        picker.open = false;
        toggle.focus({preventScroll: true});
    }
    picker.addEventListener("click", event => {
        const button = event.target.closest("[data-lang]");
        if (!button) return;
        closePicker();
        loadLanguage(button.dataset.lang);
    });
    document.addEventListener("keydown", event => {
        if (event.key === "Escape" && picker.open) closePicker();
    });
    for (const type of ["pointerdown", "focusin"]) {
        document.addEventListener(type, event => {
            if (picker.open && !picker.contains(event.target)) picker.open = false;
        });
    }
    loadLanguage(lang);
});
