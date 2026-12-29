"use strict";

const colorNames = ["白", "红", "绿", "蓝", "紫"];
const colorKeys = ["white", "red", "green", "blue", "purple"].map(name => "result.filter." + name);

function skillDescription(skill) {
    const effect = skill.effect;
    const target = effect.kind === "特性-1"
        ? colorKeys[colorNames.indexOf(effect.target)] : "skill.stat." + effect.target;
    const template = "skill.effect." + effect.kind + (effect.conditional ? ".conditional" : "");
    return getI18n(template, {...effect, target: getI18n(target)}, getI18n("skill.unknown"));
}

function skillHTML(skill) {
    const name = getI18n("skill.name." + skill.key, {}, getI18n("skill.unknown"));
    const icon = skill.icon
        ? `<img loading="lazy" src="public/images/skills/${encodeURIComponent(skill.icon)}" alt="">` : "";
    const japanese = document.documentElement.lang === "ja" || skill.effect.kind === "unknown";
    const effect = japanese ? skill.raw : skillDescription(skill);
    return `<button type="button" class="card-skill" aria-expanded="false" title="${escapeHTML(effect)}">
        ${icon}<span>${escapeHTML(name)}${skill.unverified ? " ⚠" : ""}</span>
    </button>
    <div class="skill-detail" hidden>
        ${skill.unverified ? `<b class="unverified">${getI18n("skill.unverified")}</b>` : ""}
        Lv.5 · <span${japanese ? ' lang="ja"' : ""}>${escapeHTML(effect)}</span>
    </div>`;
}

function tagImages(tags) {
    return tags.map(id => `<img loading="lazy" width="25" height="25"
        src="public/images/characteristics/${id}.png" alt="#${id}">`).join("");
}

function teamCard(id, state, best, candidate) {
    const card = state.cards[id];
    const missing = state.owned.has(id) ? "" : state.options.prophecy ? "card-unowned-prophecy" : "card-unowned-calc";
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
        ${candidate ? "" : `<div class="team-tags">${tagImages(card.tags)}</div>`}
        ${best ? `<span class="best">★ ${getI18n("ui.best")}</span>` : ""}
        <div class="card-skills">${card.skills.map(skillHTML).join("")}</div>
    </div>`;
}

function teamHTML(row, state, rank) {
    const colors = row.c.map(i => `<span class="swatch color-${i}">${getI18n(colorKeys[i - 1])}</span>`).join("");
    const missing = row.missing ? getI18n("ui.missing", {count: row.missing}) : getI18n("ui.owned");
    const score = row.best.length ? getI18n(state.options.mode === "simple" ? "ui.hits" : "ui.score", row) : "";
    const fixed = row.q.map(id => teamCard(id, state, false, false)).join("");
    const choice = row.a.length > 1;
    const candidates = row.a.map(id => teamCard(id, state, row.best.includes(id), choice)).join("");
    const choices = choice ? `<div class="candidate-label">${tagImages(row.t)} ${getI18n("ui.candidates")}</div>
        <div class="team-grid candidates">${candidates}</div>` : "";
    return `<article class="result-group" data-colors="${row.c.join(",")}">
        <header><b>#${rank}</b> ${colors}<span>${missing}</span><strong class="team-score">${score}</strong></header>
        <div class="team-grid ${choice ? "fixed-four" : ""}">${fixed}${choice ? "" : candidates}</div>
        ${choices}
    </article>`;
}

function renderPage(tab, state, goToPage) {
    const {total, rows, weak, page, options} = state;
    const size = 30;
    const pages = Math.ceil(rows.length / size);
    const offset = (page - 1) * size;
    tab.querySelector(".result-count").textContent = getI18n(options.limit ? "ui.count" : "ui.results",
        {count: rows.length, total});
    tab.querySelector(".weak-note").hidden = !weak;
    for (const nav of tab.querySelectorAll(".pagination")) {
        nav.hidden = pages < 2;
        nav.innerHTML = `<button type="button" class="prev" ${page === 1 ? "disabled" : ""}>${getI18n("ui.prev")}</button>
            <span>${getI18n("ui.page", {page, pages})}</span>
            <button type="button" class="next" ${page === pages ? "disabled" : ""}>${getI18n("ui.next")}</button>`;
        nav.querySelector(".prev").onclick = () => goToPage(page - 1);
        nav.querySelector(".next").onclick = () => goToPage(page + 1);
    }
    const teams = tab.querySelector(".teams");
    if (!rows.length) {
        teams.textContent = getI18n(options.prophecy ? "prophecy.no-result" : "calc.no-result");
        return;
    }
    teams.innerHTML = rows.slice(offset, offset + size)
        .map((row, index) => teamHTML(row, state, offset + index + 1)).join("");
}
