"use strict";

// The browser and the build script both use seven silver traits per color.
// Each card covers at most three of the fourteen traits in a color pair.
function generateGroups(cards, traits) {
    const colors = Array.from({length: 6}, () => []);
    for (const [id, [color]] of Object.entries(traits)) colors[color].push(Number(id));
    if (colors.slice(1).some(tags => tags.length !== 7)) throw Error("Invalid silver trait table");

    const codes = new Map();
    for (let color = 1; color <= 5; color++) {
        colors[color].forEach((tag, i) => codes.set(tag, {color, bit: 1 << i}));
    }
    const byCard = [];
    for (const [id, {tags}] of Object.entries(cards)) {
        const masks = [0, 0, 0, 0, 0, 0];
        for (const tag of tags) {
            const {color, bit} = codes.get(tag);
            masks[color] |= bit;
        }
        // Cards 133 and 134 have only one regular silver trait.
        if (id === "133" || id === "134") continue;
        if (Number(id) > 0xffffffff) throw Error("Card ID exceeds transfer range");
        if (tags.length < 2 || new Set(tags).size !== tags.length) throw Error("Invalid card traits");
        byCard.push({id: Number(id), masks});
    }
    const count = new Uint8Array(1 << 14);
    for (let i = 1; i < count.length; i++) count[i] = 1 + count[i & (i - 1)];
    const groups = [];
    for (let a = 1; a < 5; a++) {
        for (let b = a + 1; b <= 5; b++) {
            addColorPair(groups, [a, b], colors[a].concat(colors[b]), byCard, count);
        }
    }
    if (!groups.length) throw Error("Empty solution table");
    return groups;
}

function addColorPair(groups, colors, tags, byCard, count) {
    const [a, b] = colors;
    const full = (1 << 14) - 1;
    const triples = new Array(full + 1);
    const fifths = new Array(full + 1);
    const masks = [];
    for (const card of byCard) {
        const mask = card.masks[a] | (card.masks[b] << 7);
        if (count[mask] < 2) continue;
        if (count[mask] > 3 || count[card.masks[a]] > 2 || count[card.masks[b]] > 2) {
            throw Error("Unsupported trait distribution");
        }
        if (count[mask] === 3) {
            if (!triples[mask]) {
                triples[mask] = [];
                masks.push(mask);
            }
            triples[mask].push(card.id);
        }
        // Index each possible pair of traits the fifth card could supply.
        for (let x = mask; x; x &= x - 1) {
            for (let y = x & (x - 1); y; y &= y - 1) {
                const pair = (x & -x) | (y & -y);
                (fifths[pair] ??= []).push({id: card.id, extra: mask ^ pair});
            }
        }
    }

    // Two disjoint triples cover six traits. Store pairs of masks together
    // so that we only need to look up the complementary six below.
    const duos = new Array(full + 1);
    const unions = [];
    for (const first of masks) {
        for (const second of masks) {
            if (first >= second || (first & second)) continue;
            const union = first | second;
            if (!duos[union]) {
                duos[union] = [];
                unions.push(union);
            }
            duos[union].push(first, second);
        }
    }

    // Keep the build's priority for the fifth slot: AB, AA, BB, then tag order.
    const priority = new Uint8Array(full + 1);
    const pairs = [];
    for (const [start, end] of [[0, 7], [0, 0], [7, 7]]) {
        for (let i = start; i < start + 7; i++) {
            for (let j = start === end ? i + 1 : end; j < end + 7; j++) {
                const pair = (1 << i) | (1 << j);
                priority[pair] = pairs.length;
                pairs.push({pair, t: [tags[i], tags[j]]});
            }
        }
    }
    for (const {pair, t} of pairs) {
        if (!fifths[pair]) continue;
        for (const union of unions) {
            if (union & pair) continue;
            const left = duos[union], right = duos[full ^ pair ^ union];
            if (!right) continue;
            for (let i = 0; i < left.length; i += 2) {
                for (let j = 0; j < right.length; j += 2) {
                    // One canonical split of four sorted masks into two pairs.
                    if (left[i + 1] >= right[j]) continue;
                    const quad = [left[i], left[i + 1], right[j], right[j + 1]];
                    const choices = [];
                    for (const {id, extra} of fifths[pair]) {
                        // Fifteen traits imply exactly one repeat. Either card
                        // containing it can be fifth; keep the earlier pair.
                        if (extra) {
                            const other = quad.find(mask => mask & extra);
                            if (priority[other ^ extra] < priority[pair]) continue;
                        }
                        choices.push(id);
                    }
                    if (!choices.length) continue;
                    for (const p of triples[quad[0]]) for (const q of triples[quad[1]]) {
                        for (const r of triples[quad[2]]) for (const s of triples[quad[3]]) {
                            groups.push({q: [p, q, r, s].sort((x, y) => x - y), a: choices, c: colors, t});
                        }
                    }
                }
            }
        }
    }
}

if (typeof module !== "undefined") {
    module.exports = generateGroups;
} else {
    importScripts("solver.js" + self.location.search);
    let groups, index;
    self.onmessage = ({data}) => {
        if (data.cards) {
            index = data.cards;
            groups = Solver.orderGroups(generateGroups(index, data.traits));
            self.postMessage({id: data.id, result: groups.length});
        } else {
            const result = Solver.solve(groups, index, data.owned, data.options);
            const {offsets, values} = Solver.packRows(result.rows);
            result.rows = {offsets, values};
            self.postMessage({id: data.id, result}, [offsets.buffer, values.buffer]);
        }
    };
}
