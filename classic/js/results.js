"use strict";

const colorKeys = ["white", "red", "green", "blue", "purple"].map(name => "result.filter." + name);

// BWiki uses a white preview for color-specific skills and the actual attribute on cards.
const coloredSkills = new Set(["属性-1", "属性-3", "特性-1", "交流效果-1", "交流效果-2"]);
function skillIconName(key, attribute = "白") {
    if (key.startsWith("事件发生率-")) return "事件发生率.png";
    return coloredSkills.has(key) ? `${key}-${attribute}.png` : `${key}.png`;
}

function skillHTML(key, attribute) {
    const name = getI18n("skill.name." + key, {}, getI18n("skill.unknown"));
    const icon = encodeURIComponent(skillIconName(key, attribute));
    return `<span class="card-skill"><img loading="lazy" src="public/images/skills/${icon}" alt=""><span>${escapeHTML(name)}</span></span>`;
}

function traitTags(tags, traits) {
    return tags.map(id => {
        const [color, name] = traits[id] || [0, "#" + id];
        const label = escapeHTML(name);
        return `<span class="trait color-${color}" lang="ja">
            <img loading="lazy" width="54" height="21" src="public/images/characteristics/${id}.png" alt="${label}">
            <span>${label}</span></span>`;
    }).join("");
}

function saveButton(id) {
    return `<button type="button" class="save-team" data-fifth="${id}">${getI18n("ui.saveImage")}</button>`;
}

async function saveTeam(button, state) {
    button.disabled = true;
    try {
        const group = button.closest(".result-group");
        const fixed = Array.from(group.querySelectorAll(".team-grid:first-of-type .team-card"), el => Number(el.dataset.id));
        const members = [...fixed.slice(0, 4), Number(button.dataset.fifth)].map(id => {
            const card = state.cards[id];
            const missing = !state.owned.has(id);
            return {
                id, name: card.title, image: `public/images/card_icons/Card_icon_${id}.png`,
                traits: card.tags.map(tag => {
                    const [color, name] = state.traits[tag] || [0, "#" + tag];
                    return {name, tone: "color-" + color};
                }),
                status: missing ? getI18n("ui.unowned") : "", highlight: missing,
            };
        });
        const count = members.filter(m => m.highlight).length;
        const title = group.dataset.colors.split(",").map(i => getI18n(colorKeys[i - 1])).join(" × ");
        const summary = count ? getI18n("ui.missing", {count}) : getI18n("ui.owned");
        const {saveTeamImage} = await import("../public/teamImage.mjs?v=dev");
        await saveTeamImage({title, summary, members});
    } catch (error) {
        console.error(error);
        alert(getI18n("ui.saveImageError"));
    } finally {
        button.disabled = false;
    }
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
        ${candidate ? "" : `<div class="team-tags">${traitTags(card.tags, state.traits)}</div>`}
        ${best ? `<span class="best" role="img" aria-label="${escapeHTML(getI18n("ui.best"))}">★</span>` : ""}
        <div class="card-skills">${card.skills.map(key => skillHTML(key, card.attribute)).join("")}</div>
        ${candidate ? saveButton(id) : ""}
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
    const choices = choice ? `<div class="candidate-label">${traitTags(row.t, state.traits)} <span>${getI18n("ui.candidates")}</span></div>
        <div class="team-grid candidates">${candidates}</div>` : "";
    return `<article class="result-group" data-colors="${row.c.join(",")}">
        <header><b>#${rank}</b> ${colors}<span>${missing}</span><strong class="team-score">${score}</strong>${choice ? "" : saveButton(row.a[0])}</header>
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
    teams.onclick = event => {
        const button = event.target.closest(".save-team");
        if (button) saveTeam(button, state);
    };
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
