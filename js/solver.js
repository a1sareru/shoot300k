(function () {
    "use strict";

    // BWiki Widget:S3k-v2 order. Skill keys are independent of language and level.
    const presets = Object.freeze([
        Object.freeze({
            "体力-1": 4, "体力-2": 3, "体力-4": 4,
            "属性-1": 1, "属性-2": 1, "属性-3": 1,
            "特性-1": 4, "特性-2": 5, "特性-3": 4, "特性-4": 4,
            "休息-1": 1,
            "交流效果-1": 1, "交流效果-2": 1, "交流效果-3": 1,
            "事件发生率-1": 3, "事件发生率-2": 3, "事件发生率-3": 4,
            "成功率-1": 5, "成功率-2": 4
        }),
        Object.freeze({
            "体力-1": 4, "体力-2": 3, "体力-4": 4,
            "属性-1": 4, "属性-2": 5, "属性-3": 5,
            "特性-1": 1, "特性-2": 1, "特性-3": 1, "特性-4": 1,
            "休息-1": 3,
            "交流效果-1": 2, "交流效果-2": 2, "交流效果-3": 2,
            "事件发生率-1": 1, "事件发生率-2": 1, "事件发生率-3": 1,
            "成功率-1": 5, "成功率-2": 2
        })
    ]);

    function pair(value, max = Number.MAX_SAFE_INTEGER) {
        if (typeof value !== "string" || !/^[1-9]\d*,[1-9]\d*$/.test(value)) {
            throw new Error("Expected two positive integers");
        }
        const [a, b] = value.split(",").map(Number);
        if (a === b || a > max || b > max) throw new Error("Invalid solution pair");
        return [a, b];
    }

    // Only the build artifacts use internal card IDs. No conversion in solve().
    function prepare(json, cards) {
        if (!json || typeof json !== "object" || Array.isArray(json)) {
            throw new Error("Invalid solution table");
        }
        const keys = Object.keys(json);
        if (!keys.length) throw new Error("Empty solution table");

        function displayId(id) {
            if (!Number.isSafeInteger(id) || id < 1 || (id >= 337 && id <= 355)) {
                throw new Error("Invalid internal card ID: " + id);
            }
            const display = id >= 356 ? id - 19 : id;
            if (!cards[display]) throw new Error("Unknown card ID: " + display);
            return display;
        }

        return keys.map((key, i) => {
            const group = json[key];
            if (key !== String(i) || !Array.isArray(group?.q) || group.q.length !== 4 ||
                !Array.isArray(group.a) || !group.a.length) {
                throw new Error("Invalid solution group: " + key);
            }
            const q = group.q.map(displayId);
            const a = group.a.map(displayId);
            if (new Set(q.concat(a)).size !== q.length + a.length) {
                throw new Error("Duplicate card in group: " + key);
            }
            return { q, a, c: pair(group.c, 5).sort((x, y) => x - y), t: pair(group.t) };
        });
    }

    // Both generators emit tag pairs in build order. Use display IDs to break
    // ties within each run, independent of Python set or JS traversal order.
    function orderGroups(groups) {
        const byId = (a, b) => a - b;
        const byQuad = (a, b) => a.q[0] - b.q[0] || a.q[1] - b.q[1] ||
            a.q[2] - b.q[2] || a.q[3] - b.q[3];
        for (let start = 0; start < groups.length;) {
            const {c, t} = groups[start];
            let end = start;
            while (end < groups.length) {
                const group = groups[end];
                if (group.c[0] !== c[0] || group.c[1] !== c[1] ||
                    group.t[0] !== t[0] || group.t[1] !== t[1]) break;
                group.a.sort(byId);
                end++;
            }
            const sorted = groups.slice(start, end).sort(byQuad);
            for (let i = start; i < end; i++) groups[i] = sorted[i - start];
            start = end;
        }
        return groups;
    }

    // Trait count affects party formation, not a card's actual rarity.
    function scoringSkills(card) {
        return card.rarity === 4 ? card.skills : [];
    }

    // A skill counts once per card, even if both slots have the same key.
    function cardScores(cards, mode, selected, weights) {
        if (mode === "none" || (mode === "simple" && !selected.length)) return null;
        const points = mode === "simple"
            ? new Map(selected.map(key => [key, 1]))
            : new Map(Object.entries(weights));
        for (const weight of points.values()) {
            if (!Number.isInteger(weight) || weight < 0 || weight > 5) {
                throw new RangeError("Skill weights must be integers from 0 to 5");
            }
        }
        const scores = Object.create(null);
        for (const [id, card] of Object.entries(cards)) {
            const keys = new Set(scoringSkills(card));
            scores[id] = 0;
            for (const key of keys) scores[id] += points.get(key) || 0;
        }
        return scores;
    }

    function solve(groups, cards, owned, options = {}) {
        const {
            onlyOwned = false, predict = false, colors = [], limit = 0,
            mode = "none", selected = [], weights = presets[0]
        } = options;
        if (!Array.isArray(colors) || colors.length > 2 ||
            colors.some(color => !Number.isInteger(color) || color < 1 || color > 5)) {
            throw new RangeError("Expected zero to two colors");
        }
        if (!Number.isSafeInteger(limit) || limit < 0) throw new RangeError("Invalid color limit");
        if (!["none", "simple", "weighted"].includes(mode)) throw new Error("Invalid skill mode");
        const scores = cardScores(cards, mode, selected, weights);
        const matches = mode === "simple" && scores ? id => scores[id] > 0 : null;
        // Filter first. An owned fifth card takes precedence over a borrowed
        // alternative, even when only the latter would match the skill filter.
        function findTeams(maxMissing) {
            const rows = [];
            for (const {q, a, c, t} of groups) {
                if (!colors.every(color => c.includes(color))) continue;
                let available, candidates;
                if (matches && !q.some(matches)) {
                    if (!a.some(matches)) continue;
                    available = a.filter(id => owned.has(id));
                    candidates = (available.length ? available : a).filter(matches);
                    if (!candidates.length) continue;
                }

                // A fifth card cannot make up for too many missing fixed cards.
                let missing = 0;
                for (const id of q) {
                    if (!owned.has(id)) missing++;
                    if (missing > maxMissing) break;
                }
                if (missing > maxMissing) continue;
                available ??= a.filter(id => owned.has(id));
                if (!available.length) missing++;
                if (missing > maxMissing) continue;
                candidates ??= available.length ? available : a;
                rows.push({q, a: candidates, c, t, missing, score: 0, best: []});
            }
            return rows;
        }

        // Both buttons check ordinary parties first. A successful check also
        // supplies the rows for the "Show results" action without a second solve.
        let ranked = findTeams(onlyOwned ? 0 : 1);
        if (predict && !onlyOwned && !ranked.length) {
            ranked = findTeams(2);
            if (!ranked.length) ranked = findTeams(3);
        }
        const prophecy = ranked.length > 0 && ranked[0].missing >= 2;
        const weak = prophecy && ranked[0].missing === 3;

        if (scores) {
            for (const row of ranked) {
                let highest = 0;
                for (const id of row.a) {
                    if (scores[id] > highest) {
                        highest = scores[id];
                        row.best.length = 0;
                    }
                    if (scores[id] === highest) row.best.push(id);
                }
                row.score = row.q.reduce((sum, id) => sum + scores[id], highest);
            }
        }
        // Stable sort preserves the original order on ties. Cap each pair afterwards.
        if (scores) ranked.sort((a, b) => b.score - a.score);
        const counts = new Map();
        const visible = !limit ? ranked : ranked.filter(row => {
            const key = row.c.join(",");
            const count = counts.get(key) || 0;
            if (count >= limit) return false;
            counts.set(key, count + 1);
            return true;
        });
        return { total: ranked.length, rows: visible, prophecy, weak };
    }

    // Transfer two buffers instead of cloning thousands of nested objects.
    // Each row contains 4 fixed IDs, 2 colors, 2 traits, missing count, score,
    // candidate count, then all candidate IDs followed by the best IDs.
    function packRows(rows) {
        const offsets = new Uint32Array(rows.length + 1);
        for (let i = 0; i < rows.length; i++) {
            offsets[i + 1] = offsets[i] + 11 + rows[i].a.length + rows[i].best.length;
        }
        const values = new Uint32Array(offsets[rows.length]);
        for (let i = 0; i < rows.length; i++) {
            const {q, c, t, missing, score, a, best} = rows[i];
            let pos = offsets[i];
            for (const id of q) values[pos++] = id;
            for (const color of c) values[pos++] = color;
            for (const tag of t) values[pos++] = tag;
            values[pos++] = missing;
            values[pos++] = score;
            values[pos++] = a.length;
            for (const id of a) values[pos++] = id;
            for (const id of best) values[pos++] = id;
        }
        return {offsets, values};
    }

    // The renderer only reads the length and the current batch of rows.
    function rowView({offsets, values}) {
        const length = offsets.length - 1;
        const read = (start, end) => Array.from(values.subarray(start, end));
        function slice(start = 0, end = length) {
            const batch = [];
            for (let i = start; i < Math.min(end, length); i++) {
                const pos = offsets[i];
                const best = pos + 11 + values[pos + 10];
                batch.push({
                    q: read(pos, pos + 4), c: read(pos + 4, pos + 6), t: read(pos + 6, pos + 8),
                    missing: values[pos + 8], score: values[pos + 9],
                    a: read(pos + 11, best), best: read(best, offsets[i + 1])
                });
            }
            return batch;
        }
        return {length, slice};
    }

    const solver = Object.freeze({ prepare, solve, presets, scoringSkills, orderGroups, packRows, rowView });
    if (typeof self !== "undefined") self.Solver = solver;
    if (typeof module !== "undefined" && module.exports) module.exports = solver;
})();
