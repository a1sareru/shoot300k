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
            const keys = new Set((card.skills || []).map(skill => skill.key));
            scores[id] = 0;
            for (const key of keys) scores[id] += points.get(key) || 0;
        }
        return scores;
    }

    function solve(groups, cards, owned, options = {}) {
        const {
            prophecy = false, onlyOwned = false, colors = [], limit = 0,
            mode = "none", selected = [], weights = presets[0]
        } = options;
        if (!Array.isArray(colors) || colors.length > 2 ||
            colors.some(color => !Number.isInteger(color) || color < 1 || color > 5)) {
            throw new RangeError("Expected zero to two colors");
        }
        if (!Number.isSafeInteger(limit) || limit < 0) throw new RangeError("Invalid color limit");
        if (!["none", "simple", "weighted"].includes(mode)) throw new Error("Invalid skill mode");
        const scores = cardScores(cards, mode, selected, weights);
        const rows = [];
        const fallback = [];
        let hasNormal = false;

        for (const group of groups) {
            const { q, c, t } = group;
            if (!colors.every(color => c.includes(color))) continue;

            // The fifth slot contributes at most one card, with owned choices first.
            const fixed = q.reduce((count, id) => count + Number(owned.has(id)), 0);
            if (fixed < (prophecy ? 1 : onlyOwned ? 4 : 3)) continue;
            const available = group.a.filter(id => owned.has(id));
            const missing = 5 - fixed - Number(available.length > 0);
            if (prophecy) {
                if (missing > 3 || (missing === 3 && (hasNormal || rows.length))) continue;
            } else if (missing > (onlyOwned ? 0 : 1)) continue;

            let a = available.length ? available : group.a;
            const fixedScore = scores ? q.reduce((sum, id) => sum + scores[id], 0) : 0;
            if (scores && mode === "simple" && !fixedScore) {
                a = a.filter(id => scores[id] > 0);
                if (!a.length) continue;
            }
            // A normal solution blocks the fallback, but never hides missing-two rows.
            if (prophecy && missing < 2) {
                hasNormal = true;
                continue;
            }

            let highest = 0;
            const best = [];
            if (scores) {
                for (const id of a) {
                    if (scores[id] > highest) {
                        highest = scores[id];
                        best.length = 0;
                    }
                    if (scores[id] === highest) best.push(id);
                }
            }
            const result = { q, a, c, t, score: fixedScore + highest, best, missing };
            if (missing === 3) fallback.push(result);
            else rows.push(result);
        }

        const weak = !hasNormal && !rows.length && fallback.length > 0;
        const ranked = weak ? fallback : rows;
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
        return { total: ranked.length, rows: visible, weak };
    }

    const solver = Object.freeze({ prepare, solve, presets });
    if (typeof window !== "undefined") window.Solver = solver;
    if (typeof module !== "undefined" && module.exports) module.exports = solver;
})();
