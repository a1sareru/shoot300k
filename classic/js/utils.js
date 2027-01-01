const mahopaIds19 = [
    // #1
    397, 398, 399, 400, 464, 465, 466, 467, 468, 507, 508, 509, 510, 546,
    547, 548, 549, 578, 579, 580, 581,
    // #2
    844, 845, 846, 847, 909, 910, 911, 912, 931, 932, 933, 934, 953, 954,
    955, 956, 974, 975, 976, 977, 978
];

// Format a banner code for display.
function formatBannerText(banner, id_19 = 0) {
    let formattedBanner = `<br><span class="card-banner`;
    let bannerText = banner;
    if (!/^[a-z0-9_+]+$/.test(bannerText)) return "";

    // Strip the adult_ prefix before matching.
    if (bannerText.startsWith("adult_")) {
        bannerText = bannerText.substring(6);
    }

    /* Match the banner category. */
    // Permanent pool
    if (bannerText === "kojo") {
        formattedBanner += ` card-banner-kojo">`;
        formattedBanner += `<i class='oma oma-rock'></i> <span data-i18n="card.banner.kojo">${getI18n("card.banner.kojo")}</span>`;
    }
    // Special events
    else if (bannerText.startsWith("sanrio_")) { // sanrio (note: the season event should be excluded)
        formattedBanner += ` card-banner-special">`;
        formattedBanner += `<i class='oma oma-ribbon'></i> <span data-i18n="card.banner.sanrio">${getI18n("card.banner.sanrio")}</span>`;
    } else if (bannerText.startsWith("rensen")) { // rensen
        formattedBanner += ` card-banner-special">`;
        formattedBanner += `<i class='oma oma-seedling'></i> <span data-i18n="card.banner.caulis">${getI18n("card.banner.caulis")}</span>`;
    } else if (bannerText == "pajamas+"|| bannerText === "robe" || mahopaIds19.includes(id_19)) { // mahopa
        formattedBanner += ` card-banner-special">`;
        formattedBanner += `<i class='oma oma-partying-face'></i> <span data-i18n="card.banner.mahopa">${getI18n("card.banner.mahopa")}</span>`;
    } else if (bannerText === "sonatine+") { // sonatine+
        formattedBanner += ` card-banner-special">`;
        formattedBanner += `<i class='oma oma-violin'></i> <span data-i18n="card.banner.sonatine">${getI18n("card.banner.sonatine")}</span>`;
    }
    // Recurring events
    else if (bannerText === "1st"
        || bannerText === "2nd"
        || bannerText === "3rd"
        || bannerText === "4th"
        || bannerText === "5th"
        || bannerText === "6th"
        || bannerText === "7th"
        || bannerText === "8th"
        || bannerText === "9th"
        || bannerText === "10th"
        // Extend this list when the game reaches its 11th anniversary.
    ) { // anniversary
        let year_id = bannerText.substring(0, bannerText.length - 2);
        formattedBanner += ` card-banner-special">`;
        formattedBanner += `<i class="oma oma-balloon"></i> ${year_id}<span data-i18n="card.banner.anniv">${getI18n("card.banner.anniv")}</span>`;
    } else if (bannerText.startsWith("bd_")) { // BD
        // example: bd_201912
        let year_full = bannerText.substring(3, 7);
        let year = year_full.substring(2, 4);
        let month = bannerText.substring(7, 9);
        let year_id = year_full - 2019;
        if (month === "12") {
            year_id += 1;
        }
        formattedBanner += ` card-banner-special">`;
        formattedBanner += `<i class='oma oma-birthday-cake'></i> ${year}'<span data-i18n="card.banner.birthday">${getI18n("card.banner.birthday")}</span>`;
        formattedBanner += `<br><span data-i18n="card.banner.roundIndex" data-i18n-params='{"n": ${year_id}}'>${getI18n("card.banner.roundIndex", { n: year_id })}</span>`;
    } else if (bannerText.startsWith("vd_")) { // VD
        let year = bannerText.substring(5, 7);
        let year_id = year - 19;
        formattedBanner += ` card-banner-special">`;
        formattedBanner += `<i class='oma oma-chocolate-bar'></i> ${year}'<span data-i18n="card.banner.valentine">${getI18n("card.banner.valentine")}</span>`;
        formattedBanner += `<br><span data-i18n="card.banner.roundIndex" data-i18n-params='{"n": ${year_id}}'>${getI18n("card.banner.roundIndex", { n: year_id })}</span>`;
    } else if (bannerText.startsWith("wd_")) { // WD
        let year = bannerText.substring(5, 7);
        let year_id = year - 19;
        formattedBanner += ` card-banner-special">`;
        formattedBanner += `<i class='oma oma-candy'></i> ${year}'<span data-i18n="card.banner.whiteday">${getI18n("card.banner.whiteday")}</span>`;
        formattedBanner += `<br><span data-i18n="card.banner.roundIndex" data-i18n-params='{"n": ${year_id}}'>${getI18n("card.banner.roundIndex", { n: year_id })}</span>`;
    } else if (bannerText.startsWith("af_")) { // AF
        let year = bannerText.substring(5, 7);
        let year_id = year - 19;
        formattedBanner += ` card-banner-special">`;
        formattedBanner += `<i class='oma oma-clown-face'></i> ${year}'<span data-i18n="card.banner.aprilfool">${getI18n("card.banner.aprilfool")}</span>`;
        formattedBanner += `<br><span data-i18n="card.banner.roundIndex" data-i18n-params='{"n": ${year_id}}'>${getI18n("card.banner.roundIndex", { n: year_id })}</span>`;
    } else if (bannerText.startsWith("warupurugis_")) { // warupurugis
        let year = bannerText.substring(14, 16);
        let year_id = year - 19;
        formattedBanner += ` card-banner-special">`;
        formattedBanner += `<i class='oma oma-woman-mage'></i> ${year}'<span data-i18n="card.banner.walpurugis">${getI18n("card.banner.walpurugis")}</span>`;
        formattedBanner += `<br><span data-i18n="card.banner.roundIndex" data-i18n-params='{"n": ${year_id}}'>${getI18n("card.banner.roundIndex", { n: year_id })}</span>`;
    } else if (bannerText.startsWith("jb_")) { // JB
        let year = bannerText.substring(5, 7);
        let year_id = year - 19;
        formattedBanner += ` card-banner-special">`;
        formattedBanner += `<i class='oma oma-ring'></i> ${year}'<span data-i18n="card.banner.propose">${getI18n("card.banner.propose")}</span>`;
        formattedBanner += `<br><span data-i18n="card.banner.roundIndex" data-i18n-params='{"n": ${year_id}}'>${getI18n("card.banner.roundIndex", { n: year_id })}</span>`;
    } else if (bannerText.startsWith("propose_")) { // JB -propose
        let year = bannerText.substring(10, 12);
        let year_id = year - 19;
        formattedBanner += ` card-banner-special">`;
        formattedBanner += `<i class='oma oma-ring'></i> ${year}'<span data-i18n="card.banner.propose">${getI18n("card.banner.propose")}</span>`;
        formattedBanner += `<br><span data-i18n="card.banner.roundIndex" data-i18n-params='{"n": ${year_id}}'>${getI18n("card.banner.roundIndex", { n: year_id })}</span>`;
    } else if (bannerText.startsWith("tanabata_")) { // tanabata
        let year = bannerText.substring(11, 13);
        let year_id = year - 19;
        formattedBanner += ` card-banner-special">`;
        formattedBanner += `<i class='oma oma-tanabata-tree'></i> ${year}'<span data-i18n="card.banner.tanabata">${getI18n("card.banner.tanabata")}</span>`;
        formattedBanner += `<br><span data-i18n="card.banner.roundIndex" data-i18n-params='{"n": ${year_id}}'>${getI18n("card.banner.roundIndex", { n: year_id })}</span>`;
    } else if (bannerText.startsWith("summer_")) { // summer
        let year = bannerText.substring(9, 11);
        let year_id = year - 19;
        formattedBanner += ` card-banner-special">`;
        formattedBanner += `<i class='oma oma-umbrella-on-ground'></i> ${year}'<span data-i18n="card.banner.summer">${getI18n("card.banner.summer")}</span>`;
        formattedBanner += `<br><span data-i18n="card.banner.roundIndex" data-i18n-params='{"n": ${year_id}}'>${getI18n("card.banner.roundIndex", { n: year_id })}</span>`;
    } else if (bannerText.startsWith("halloween_")) { // halloween
        let year = bannerText.substring(12, 14);
        let year_id = year - 19;
        formattedBanner += ` card-banner-special">`;
        formattedBanner += `<i class='oma oma-jack-o-lantern'></i> ${year}'<span data-i18n="card.banner.halloween">${getI18n("card.banner.halloween")}</span>`;
        formattedBanner += `<br><span data-i18n="card.banner.roundIndex" data-i18n-params='{"n": ${year_id}}'>${getI18n("card.banner.roundIndex", { n: year_id })}</span>`;
    } else {
        return "";
    }
    return formattedBanner + `</span>`;
}

// Look up a character's English name by Japanese name.
function fromNamaeGetName(namae) {
    switch (namae) {
        case "オズ": return "Oz";
        case "アーサー": return "Arthur";
        case "カイン": return "Cain";
        case "リケ": return "Riquet";
        case "スノウ": return "Snow";
        case "ホワイト": return "White";
        case "ミスラ": return "Mithra";
        case "オーエン": return "Owen";
        case "ブラッドリー": return "Bradley";
        case "ファウスト": return "Faust";
        case "シノ": return "Shino";
        case "ヒースクリフ": return "Heathcliff";
        case "ネロ": return "Nero";
        case "シャイロック": return "Shylock";
        case "ムル": return "Murr";
        case "クロエ": return "Chloe";
        case "ラスティカ": return "Rustica";
        case "フィガロ": return "Figaro";
        case "ルチル": return "Rutile";
        case "レノックス": return "Lennox";
        case "ミチル": return "Mitile";
        default: return null;
    }
}

function escapeHTML(value) {
    return String(value).replace(/[&<>"']/g, s => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[s]);
}

function formatCardCaption(card, id, separator = " | ") {
    const [title, actor] = card.title.replace(/^【/, "").split("】");
    const name = fromNamaeGetName(actor) || actor || "";
    const series = card.permanent ? "kojo" : card.series.replace(/^(adult_)?kojo$/, "");
    const banner = formatBannerText(series, id > 336 ? id + 19 : id) ||
        '<br><span class="card-banner card-banner-special"><i class="oma oma-red-question-mark"></i> ' +
        '<span data-i18n="card.banner.not-kojo">' + getI18n("card.banner.not-kojo") + "</span></span>";
    return '<a href="https://wiki.biligame.com/mahoyaku/Card_' + id +
        '" target="_blank" rel="noopener noreferrer"><strong class="card-title">' +
        escapeHTML(title) + "</strong></a><br>" + escapeHTML(name) + separator + id + banner;
}

function inventoryText({ids, levels}) {
    return levels ? ids + "|" + levels : ids;
}

// Keep the native textarea editable. Only paint the level suffix over it.
function setupInventoryEditor(input) {
    const glow = input.parentElement.querySelector(".level-glow");
    const prefix = document.createTextNode("");
    const levels = document.createElement("span");
    glow.append(prefix, levels);

    function syncScroll() {
        glow.scrollTop = input.scrollTop;
        glow.scrollLeft = input.scrollLeft;
    }
    function paint() {
        const split = input.value.indexOf("|") + 1;
        prefix.data = split ? input.value.slice(0, split) : "";
        levels.textContent = split ? input.value.slice(split) : "";
        syncScroll();
    }
    function showEnd() {
        input.scrollTop = input.scrollHeight;
        syncScroll();
    }
    input.addEventListener("input", paint);
    input.addEventListener("scroll", syncScroll, {passive: true});
    new ResizeObserver(() => {
        const style = getComputedStyle(input);
        glow.style.width = input.clientWidth + "px";
        glow.style.height = input.clientHeight + "px";
        glow.style.padding = style.padding;
        glow.style.fontSize = style.fontSize;
        glow.style.wordBreak = style.wordBreak;
        if (document.activeElement !== input) showEnd();
        else syncScroll();
    }).observe(input);
    paint();
    return value => {
        input.value = value;
        paint();
        showEnd();
    };
}

function parseOwned(text) {
    if (!/^\s*\d+(?:\s*,\s*\d+)*\s*$/.test(text)) return null;
    const ids = text.split(",").map(Number);
    return ids.every(id => Number.isSafeInteger(id) && id > 0) ? new Set(ids) : null;
}

async function fetchJSON(path) {
    const response = await fetch(path, {cache: "no-cache"});
    if (!response.ok) throw new Error(path + " HTTP " + response.status);
    return response.json();
}

const colorNames = ["白", "红", "绿", "蓝", "紫"];

function validateCardIndex(index) {
    const {cards, traits} = index || {};
    const validId = id => /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id));
    if (!traits || Array.isArray(traits)) throw new Error("Missing silver traits");
    const counts = colorNames.map(() => 0);
    for (const [id, trait] of Object.entries(traits)) {
        if (!validId(id) || !Array.isArray(trait) || trait.length !== 2 ||
            !Number.isInteger(trait[0]) || trait[0] < 1 || trait[0] > counts.length ||
            typeof trait[1] !== "string" || !trait[1].trim()) {
            throw new Error("Invalid silver trait: " + id);
        }
        counts[trait[0] - 1]++;
    }
    if (counts.some(count => count !== 7)) throw new Error("Expected seven silver traits per color");
    const entries = Object.entries(cards || {});
    if (Array.isArray(cards) || !entries.length) throw new Error("Empty card index");
    const knownSkills = new Set(Object.keys(Solver.presets[0]));
    for (const [id, card] of entries) {
        if (!validId(id) || ![3, 4].includes(card?.rarity) || !colorNames.includes(card.attribute) ||
            typeof card.title !== "string" || !card.title.trim() || typeof card.series !== "string" ||
            typeof card.permanent !== "boolean" || !Array.isArray(card.tags) || !card.tags.length ||
            new Set(card.tags).size !== card.tags.length ||
            !card.tags.every(tag => Number.isSafeInteger(tag) && Array.isArray(traits[tag])) ||
            !Array.isArray(card.skills) || card.skills.length !== 2 ||
            !card.skills.every(key => knownSkills.has(key))) {
            throw new Error("Invalid card: " + id);
        }
    }
    return index;
}

// Cache promises from the first request. Failed reads must be retryable.
let cardRequest;
let calculationRequest;
function getCardIndex() {
    return cardRequest ??= fetchJSON("public/data/card_index.json?v=dev")
        .then(validateCardIndex)
        .catch(error => {
            cardRequest = null;
            throw error;
        });
}

async function getCards() {
    return (await getCardIndex()).cards;
}

// Keep the full table in a dedicated worker. Only matching rows cross back
// to the page, and requests from successive clicks cannot swap responses.
function startSolverWorker() {
    if (typeof Worker === "undefined") return null;
    let worker;
    try {
        worker = new Worker("js/generate.js?v=dev");
    } catch {
        return null;
    }
    const pending = new Map();
    let next = 0;
    function stop() {
        if (!worker) return;
        worker.terminate();
        worker = null;
        for (const task of pending.values()) {
            clearTimeout(task.timer);
            task.reject(new Error("Calculation worker unavailable"));
        }
        pending.clear();
    }
    worker.onerror = event => {
        event.preventDefault();
        stop();
    };
    worker.onmessageerror = stop;
    worker.onmessage = ({data}) => {
        const task = pending.get(data?.id);
        if (!task || !data.result) return stop();
        clearTimeout(task.timer);
        pending.delete(data.id);
        task.resolve(data.result);
    };
    function request(payload) {
        return new Promise((resolve, reject) => {
            if (!worker) return reject(new Error("Calculation worker stopped"));
            const id = ++next;
            pending.set(id, {resolve, reject, timer: setTimeout(stop, 10000)});
            try {
                worker.postMessage({id, ...payload});
            } catch {
                stop();
            }
        });
    }
    return {request, stop};
}

async function createCalculator() {
    const worker = startSolverWorker();
    let cards, traits;
    try {
        ({cards, traits} = await getCardIndex());
    } catch (error) {
        worker?.stop();
        throw error;
    }

    // Fall back once per page session, including failures after initialization.
    // A valid response with zero matches is a result, not a failure.
    let backup;
    function fallback() {
        worker?.stop();
        return backup ??= fetchJSON("solutions/full_solution.json?v=dev").then(json => {
            let groups;
            try {
                groups = Solver.orderGroups(Solver.prepare(json, cards));
            } catch (error) {
                cardRequest = null; // The index and table could have different versions.
                throw error;
            }
            return {cards, traits, groups, solve: (owned, options) => Solver.solve(groups, cards, owned, options)};
        }).catch(error => {
            calculationRequest = null;
            throw error;
        });
    }

    if (!worker) return fallback();
    try {
        const index = {};
        for (const [id, {tags, skills, rarity}] of Object.entries(cards)) {
            index[id] = {tags, skills, rarity};
        }
        await worker.request({cards: index, traits});
    } catch {
        return fallback();
    }
    return {
        cards,
        traits,
        async solve(owned, options) {
            if (!backup) {
                try {
                    const result = await worker.request({owned, options});
                    result.rows = Solver.rowView(result.rows);
                    return result;
                } catch {
                    // Retry this query against the build artifact below.
                }
            }
            return (await fallback()).solve(owned, options);
        }
    };
}

function getCalculationData() {
    return calculationRequest ??= createCalculator().catch(error => {
        calculationRequest = null;
        throw error;
    });
}
