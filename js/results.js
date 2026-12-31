"use strict";

const colorNames = ["白", "红", "绿", "蓝", "紫"];
const colorKeys = ["white", "red", "green", "blue", "purple"].map(name => "result.filter." + name);

function skillHTML(skill) {
    const name = getI18n("skill.name." + skill.key, {}, getI18n("skill.unknown"));
    const icon = skill.icon
        ? `<img loading="lazy" src="public/images/skills/${encodeURIComponent(skill.icon)}" alt="">` : "";
    return `<span class="card-skill">${icon}<span>${escapeHTML(name)}</span></span>`;
}

// Keep the fixed 35 silver traits available without another request. Tested against characteristics_normal.csv.
const silverTraits = {
    7: [1, "信念"], 8: [1, "祝福"], 9: [1, "純粋"], 179: [1, "貫禄"], 180: [1, "指導力"], 334: [1, "栄誉"], 335: [1, "理想"],
    19: [2, "希望"], 20: [2, "情熱"], 21: [2, "熱血"], 185: [2, "絢爛"], 186: [2, "審美眼"], 340: [2, "独創"], 341: [2, "豪奢"],
    31: [3, "堅実"], 32: [3, "古風"], 33: [3, "楽観"], 191: [3, "愛着"], 192: [3, "親密"], 346: [3, "朴訥"], 347: [3, "柔和"],
    43: [4, "知性"], 44: [4, "忠実"], 45: [4, "自由"], 197: [4, "感傷"], 198: [4, "質実"], 352: [4, "謙虚"], 353: [4, "几帳面"],
    55: [5, "意地悪"], 56: [5, "芸術"], 57: [5, "奔放"], 203: [5, "強靭"], 204: [5, "執着"], 358: [5, "君臨"], 359: [5, "鮮烈"]
};

function traitTags(tags) {
    return tags.map(id => {
        const [color, name] = silverTraits[id] || [0, "#" + id];
        return `<span class="trait color-${color}" lang="ja">
            <img loading="lazy" width="54" height="21" src="public/images/characteristics/${id}.png" alt="${name}">
            <span>${name}</span></span>`;
    }).join("");
}

function teamCard(id, state, best, candidate) {
    const card = state.cards[id];
    const missing = state.owned.has(id) ? "" : state.prophecy ? "card-unowned-prophecy" : "card-unowned-calc";
    const attr = colorNames.indexOf(card.attribute);
    const attribute = attr < 0 ? undefined : ` <img class="attribute" loading="lazy"
        src="public/images/skills/Card_${colorNames[attr]}.png" alt="${getI18n(colorKeys[attr])}"> `;
    return `<div class="team-card rarity-${card.rarity} ${missing}" data-id="${id}">
        <figure>
            <a href="https://wiki.biligame.com/mahoyaku/Card_${id}" target="_blank" rel="noopener noreferrer">
                <img class="portrait" width="80" height="80" loading="lazy" decoding="async"
                    src="public/images/card_icons/Card_icon_${id}.png" alt="${escapeHTML(card.title)}">
            </a>
            <figcaption>${formatCardCaption(card, id, attribute)}</figcaption>
        </figure>
        ${candidate ? "" : `<div class="team-tags">${traitTags(card.tags)}</div>`}
        ${best ? `<span class="best" role="img" aria-label="${escapeHTML(getI18n("ui.best"))}">★</span>` : ""}
        <div class="card-skills">${card.skills.map(skillHTML).join("")}</div>
    </div>`;
}

function teamHTML(row, state, rank) {
    const colors = row.c.map(i => `<span class="swatch color-${i}">${getI18n(colorKeys[i - 1])}</span>`).join("");
    const missing = row.missing ? getI18n("ui.missing", {count: row.missing}) : getI18n("ui.owned");
    const score = row.best.length ? getI18n(state.options.mode === "simple" ? "ui.hits" : "ui.score", row) : "";
    const fixed = row.q.map(id => teamCard(id, state, false, false)).join("");
    const choice = row.a.length > 1;
    const hasScoreGap = row.best.length > 0 && row.best.length < row.a.length;
    const candidates = row.a.map(id => teamCard(id, state, hasScoreGap && row.best.includes(id), choice)).join("");
    const choices = choice ? `<div class="candidate-label">${traitTags(row.t)} <span>${getI18n("ui.candidates")}</span></div>
        <div class="team-grid candidates">${candidates}</div>` : "";
    return `<article class="result-group" data-colors="${row.c.join(",")}">
        <header><b>#${rank}</b> ${colors}<span>${missing}</span><strong class="team-score">${score}</strong></header>
        <div class="team-grid ${choice ? "fixed-four" : ""}">${fixed}${choice ? "" : candidates}</div>
        ${choices}
    </article>`;
}

function showResultType(tab, state) {
    const predict = state?.options.predict;
    const blocked = predict && !state.prophecy && state.total > 0;
    tab.querySelector('[data-i18n="calc-results-title"]').hidden = !!predict;
    tab.querySelector('[data-i18n="prophecy.title"]').hidden = !predict;
    tab.querySelector(".weak-note").hidden = !state?.weak;
    const notice = tab.querySelector(".prophecy-blocked");
    notice.hidden = !blocked;
    if (blocked) notice.querySelector("p").textContent = getI18n("prophecy.blocked", {total: state.total});
    return blocked;
}

function renderPage(tab, state, goToPage) {
    state.observer?.disconnect();
    state.observer = null;
    const paged = tab.querySelector('[name="paged"]').checked;
    const {total, rows, page, options} = state;
    const teams = tab.querySelector(".teams");
    const count = tab.querySelector(".result-count");
    if (showResultType(tab, state)) {
        count.textContent = "";
        teams.replaceChildren();
        for (const nav of tab.querySelectorAll(".pagination")) nav.hidden = true;
        return;
    }
    const size = 30;
    const pages = Math.ceil(rows.length / size);
    const offset = (page - 1) * size;
    count.textContent = getI18n(options.limit ? "ui.count" : "ui.results",
        {count: rows.length, total});
    for (const nav of tab.querySelectorAll(".pagination")) {
        nav.hidden = !paged || pages < 2;
        if (nav.hidden) {
            nav.replaceChildren();
            continue;
        }
        nav.innerHTML = `<button type="button" class="prev" ${page === 1 ? "disabled" : ""}>${getI18n("ui.prev")}</button>
            <span>${getI18n("ui.page", {page, pages})}</span>
            <button type="button" class="next" ${page === pages ? "disabled" : ""}>${getI18n("ui.next")}</button>`;
        nav.querySelector(".prev").onclick = () => goToPage(page - 1);
        nav.querySelector(".next").onclick = () => goToPage(page + 1);
    }
    if (!rows.length) {
        teams.textContent = getI18n(options.onlyOwned ? "calc.no-result" :
            options.predict ? "prophecy.no-result" : "calc.no-party");
        return;
    }
    teams.replaceChildren();
    let next = paged ? offset : 0;
    function appendBatch(count = size) {
        const batch = rows.slice(next, next + count);
        teams.insertAdjacentHTML("beforeend", batch.map((row, i) => teamHTML(row, state, next + i + 1)).join(""));
        next += batch.length;
        state.loadedRows = paged ? 0 : next;
        if (next < rows.length) state.observer?.observe(teams.lastElementChild);
    }
    if (!paged && pages > 1 && "IntersectionObserver" in window) {
        state.observer = new IntersectionObserver(([entry], observer) => {
            if (!entry.isIntersecting || entry.target !== teams.lastElementChild) return;
            observer.unobserve(entry.target);
            appendBatch();
        }, {rootMargin: "800px 0px"});
    }
    // A language change should keep all batches the user has already reached.
    appendBatch(paged ? size : state.loadedRows || size);
    if (!paged && !state.observer) {
        while (next < rows.length) appendBatch();
    }
}
