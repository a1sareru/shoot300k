"""Compare all ordered card traits against TSV, without writing to the site or BWiki."""

import argparse
import csv
import json
import re
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path

from build_gold_index import ATTR, ROOT, internal, rows, skill

DATA = ROOT / "public/data"


def read_csv(name):
    with (DATA / name).open(encoding="utf-8-sig") as file:
        yield from csv.DictReader(file)


def slots(items):
    result = defaultdict(dict)
    for card, pos, trait in items:
        if int(pos) in result[int(card)]:
            raise ValueError(f"Duplicate trait slot {card}/{pos}")
        result[int(card)][int(pos)] = trait
    return result


def normalize_skill(text):
    return re.sub(r"[\s、。]", "", unicodedata.normalize("NFKC", text))


def audit(tables, wiki=None):
    traits = {r[0]: r[2] for r in rows(tables, 3) if r[1] == "1"}
    definitions = {r[0]: r for r in rows(tables, 3) if r[1] == "1"}
    for row in read_csv("characteristics_normal.csv"):
        r = definitions[row["id"]]
        if [row[k] for k in ("title", "color", "rarity", "bonus")] != [r[i] for i in (2, 4, 5, 6)]:
            raise ValueError(f"Trait definition mismatch {row['id']}")
    silver = {r[0] for r in rows(tables, 3) if r[1] == "1" and int(r[4]) <= 5 and r[5] == "3"}
    pink_silver = {r[0] for r in rows(tables, 3) if r[1] == "1" and r[4:6] == ["6", "3"]}
    base = slots((r[1], r[2], r[3]) for r in rows(tables, 37) if r[0] == "1")
    growth = [r for r in rows(tables, 6) if r[1] == "1"]
    grow = slots((r[2], r[3], r[5]) for r in growth if r[4] == "2")
    values = slots((r[2], r[3], r[6]) for r in growth if r[4] == "2")
    # SR starts with one skill. The second unlocks via a level-1 skill growth entry.
    unlocks = defaultdict(list)
    for r in growth:
        if r[4] == "3" and r[6] == "1":
            unlocks[int(r[2])].append(r[5])
    desc = {r[0]: r[4] for r in rows(tables, 39) if r[1:3] == ["5", "1"]}
    effects = defaultdict(list)
    for r in rows(tables, 40):
        if r[1] == "1" and r[3] == "5":
            effects[r[2]].append(r[4:7])
    legacy = {int(r["id"]): r for r in read_csv("character_card.csv")}

    def csv_slots(name, key):
        entries = defaultdict(list)
        for r in read_csv(name):
            entries[int(r["card_id"])].append((int(r[key]), r["characteristic_id"]))
        return entries

    csv_base = csv_slots("card_give_characteristic.csv", "No")
    csv_grow = csv_slots("card_give_characteristic_grow_list.csv", "level")
    csv_values = defaultdict(list)
    for r in read_csv("card_give_characteristic_grow_list.csv"):
        csv_values[int(r["card_id"])].append((int(r["level"]), r["value"]))
    old = json.loads((DATA / "card_index.json").read_text())["cards"]
    snapshot = json.loads((ROOT / "gold/game.json").read_text())
    new = {c["id"]: c for c in snapshot["cards"]}
    cards = sorted((r for r in rows(tables, 7) if r[1] == "1"), key=lambda r: int(r[0]))
    ids = {int(r[0]) for r in cards}
    for pool in (legacy, base, grow, csv_base, csv_grow):
        if set(pool) != ids:
            raise ValueError(f"Card ID mismatch {ids.symmetric_difference(pool)}")
    if wiki is not None and set(map(int, wiki)) != set(range(1, len(cards) + 1)):
        raise ValueError("Incomplete Wiki snapshot")
    if set(new) != {n for n, c in enumerate(cards, 1) if c[4] == "4"} or set(map(int, old)) != {
        n for n, c in enumerate(cards, 1) if c[4] in ("3", "4")
    }:
        raise ValueError("Stale planner or 300k index")
    for n, card in enumerate(cards, 1):
        cid = int(card[0])
        assert cid == internal(n)
        rarity = ["", "N", "R", "SR", "SSR"][int(card[4])]
        row = legacy[cid]
        w = wiki[str(n)] if wiki is not None else None

        def diff(source, field, actual, expected):
            if actual != expected:
                if isinstance(actual, list) and Counter(actual) == Counter(expected):
                    field += "（仅顺序）"

                def value(x):
                    return "/".join(map(str, x)) if isinstance(x, list) else x

                yield [
                    n,
                    cid,
                    rarity,
                    card[2],
                    source,
                    field,
                    value(actual),
                    value(expected),
                    w.get("rev", "") if w else "",
                ]

        yield from diff("CSV", "稀有度", row["rarity"], card[4])
        yield from diff("CSV", "标题", row["title"], card[2])
        yield from diff("CSV", "角色", row["character_id"], card[3])
        yield from diff("CSV", "国家", row["country"], card[5])
        yield from diff(
            "CSV",
            "成长值",
            [v for _, v in sorted(csv_values[cid])],
            [values[cid][k] for k in sorted(values[cid])],
        )
        if w is not None:
            yield from diff("BWiki", "编号", str(w["编号"]), str(n))
            yield from diff("BWiki", "稀有度", w["稀有度"], rarity)
            yield from diff("BWiki", "卡名", w["名"], card[2].split("】")[0][1:])
        for label, expected, actual in (
            ("基础", base[cid], csv_base[cid]),
            ("成长", grow[cid], csv_grow[cid]),
        ):
            keys = sorted(expected)
            yield from diff("CSV", label + "位置", sorted(i for i, t in actual), keys)
            names = [traits[expected[k]] for k in keys]
            yield from diff(
                "CSV",
                label,
                [traits.get(t, t) for i, t in sorted(actual, key=lambda pair: pair[0])],
                names,
            )
            if [traits.get(t, t) for i, t in sorted(actual)] == names:
                yield from diff(
                    "CSV", label + "ID", [t for i, t in sorted(actual)], [expected[k] for k in keys]
                )
            if w is not None:
                yield from diff("BWiki", label, w["持有特性" + label].split("/"), names)
        tags = sorted(map(int, (set(base[cid].values()) | set(grow[cid].values())) & silver))
        if rarity in ("SR", "SSR"):
            yield from diff("300k", "银特性", old[str(n)]["tags"], tags)
            skill_ids = card[6].split("#") + (unlocks[cid] if rarity == "SR" else [])
            expected_skills = [skill(desc[i], effects[i]) for i in skill_ids]
            keys = [s[0] for s in expected_skills]
            attr = ATTR[int(card[18])]
            yield from diff("CSV", "技能", [row["skill_1"], row["skill_2"]], keys)
            yield from diff("CSV", "属性", row["attribute"], attr)
            yield from diff("300k", "技能", old[str(n)]["skills"], keys)
            yield from diff("300k", "属性", old[str(n)]["attribute"], attr)
        if rarity == "SSR":
            c = new[n]
            yield from diff("gold", "银特性", list(map(int, c["tags"])), tags)
            pink = (set(base[cid].values()) | set(grow[cid].values())) & pink_silver
            yield from diff("gold", "粉色银特性", c.get("pinkSilver", []), sorted(pink, key=int))
            yield from diff("gold", "成长金", [c["a"], c["b"]], [grow[cid][75], grow[cid][100]])
            yield from diff("gold", "技能", [s[0] for s in c["skills"]], keys)
            yield from diff("gold", "属性", c["attr"], attr)
            if w is not None:
                yield from diff(
                    "BWiki", "技能", [w[f"技能{i}类型"] + "-" + w[f"技能{i}编号"] for i in (1, 2)], keys
                )
                yield from diff("BWiki", "属性", w["属性"], c["attr"])
                for slot, (_, text, _) in enumerate(c["skills"], 1):
                    saved = w[f"技能{slot}效果LV5"]
                    if normalize_skill(saved) != normalize_skill(text):
                        yield from diff("BWiki", f"技能{slot}效果LV5", saved, text)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tables", type=Path, required=True)
    parser.add_argument(
        "--wiki", type=Path, help="JSON keyed by display ID with template fields stripped of 卡牌 prefix"
    )
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    differences = list(audit(args.tables, json.loads(args.wiki.read_text()) if args.wiki else None))
    with args.output.open("w", encoding="utf-8-sig", newline="") as f:
        writer = csv.writer(f, delimiter="\t")
        writer.writerow(["卡号", "内部ID", "稀有度", "卡名", "来源", "字段", "现值", "TSV", "Wiki修订"])
        writer.writerows(differences)
    print(Counter((r[4], r[5]) for r in differences))
