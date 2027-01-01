"""Build the independent planner snapshot from exported master tables and scenarios.

Only the small fields used by the planner are published. No inventory, probability
model, or raw scenario text is included. Run without arguments to validate in CI.
"""

import argparse
import csv
import json
import re
from collections import Counter, defaultdict
from pathlib import Path

from build_index import internal
from skill_index import skill_icon_name
from gold_episodes import parse

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "gold/game.json"
ATTR = ["", "红", "白", "绿", "蓝", "紫"]


def rows(folder, n):
    with (folder / f"table_{n:03}.tsv").open(encoding="utf-8-sig") as f:
        for line in f:
            if line.strip():
                yield line.rstrip("\r\n").split("\t")


def skill(desc, effects):
    # Table 040 uses parameter slots, not the order of the two printed icons.
    kind, first, second = effects[0]
    text = re.sub(r"<1=([^>]+)>", r"\1", desc).replace("#1", first).replace("#2", second)
    if kind == "15":
        key = {("2",): "事件发生率-1", ("4",): "事件发生率-2", ("2", "4"): "事件发生率-3"}[
            tuple(sorted(r[1] for r in effects))
        ]
    elif kind == "13":
        key = "交流效果-3" if first == "7" else "交流效果-1"
    elif kind == "18":
        key = "属性-2" if first == "7" else "属性-1"
    elif kind == "27":
        key = "特性-4" if "絶好調" in text else "特性-3"
    else:
        key = {
            "1": "体力-2",
            "19": "体力-1",
            "23": "体力-4",
            "3": "属性-3",
            "5": "特性-1",
            "6": "交流效果-2",
            "14": "特性-2",
            "11": "成功率-1",
            "12": "成功率-2",
            "17": "休息-1",
        }[kind]
    if "#" in text or "<" in text:
        raise ValueError(f"Unresolved skill: {text}")
    return [key, text]


def external(read, people, gold, scripts):
    # In-game spot IDs differ from the numbered map pages, including two
    # records for the same courtyard. Identify a spot by its Japanese name.
    spots, owners, records = {}, {}, {}
    for r in read(34):
        if r[1] != "1":
            continue
        number = 23 if r[0] == "1000" else min(22, int(r[0]) - 1)
        m = spots.setdefault(r[2], dict(id=number, nameJa=r[2], success=[], episodes=[]))
        if m["id"] != number:
            raise ValueError(r[2])
        records[r[0]] = m
        for field in r[19:21]:
            for episode in field.split("#"):
                if episode:
                    owners[episode] = m
    actions = {r[0]: records[r[2]] for r in read(28) if r[1] == "1"}
    for r in read(29):
        if r[1] == "1" and r[3] in gold:
            tags = actions[r[2]]["success"]
            if gold[r[3]][1] not in tags:
                tags.append(gold[r[3]][1])
    actors = defaultdict(list)
    for r in read(33):
        if r[1] != "1" or r[12] not in ("2", "3", "4"):
            continue
        file = scripts / f"iku_epi_{r[0]}.s4script"
        rewards = []
        for choice, option, tid, *_ in parse(file, gold):
            entry = dict(trait=gold[tid][1])
            if choice:
                entry.update(choice=choice, optionJa=option.replace("#G/私#", "私"))
            rewards.append(entry)
        if rewards:
            target = actors[people[r[13]]] if r[12] == "2" else owners[r[0]]["episodes"]
            target.append(dict(titleJa=r[11], gold=rewards))
    return dict(
        traitIds={v[1]: int(k) for k, v in gold.items()},
        maps=sorted(spots.values(), key=lambda m: m["id"]),
        characters=actors,
    )


def build(folder, scenarios):
    def read(n):
        return rows(folder, n)

    traits = {r[0]: (int(r[4]), r[2], int(r[5])) for r in read(3) if r[1] == "1"}
    gold = {i: v[:2] for i, v in traits.items() if v[0] <= 5 and v[2] == 4}
    silver = {i: v[:2] for i, v in traits.items() if v[0] <= 5 and v[2] == 3}
    pink_silver = {i for i, v in traits.items() if v[0] == 6 and v[2] == 3}
    people = {r[0]: r[10] for r in read(2)}
    desc = {r[0]: (r[3], r[4]) for r in read(39) if r[1:3] == ["5", "1"]}
    effects, base, grow = defaultdict(list), defaultdict(list), defaultdict(dict)
    for r in read(40):
        if r[1] == "1" and r[3] == "5":
            effects[r[2]].append(r[4:7])
    for r in read(37):
        if r[0] == "1":
            base[r[1]].append(r[3])
    for r in read(6):
        if r[1] == "1" and r[4] == "2":
            if int(r[3]) in grow[r[2]]:
                raise ValueError(f"Duplicate growth {r[2:6]}")
            grow[r[2]][int(r[3])] = r[5]
    cards, other, pink = [], [], {}
    for n, r in enumerate(sorted((x for x in read(7) if x[1] == "1"), key=lambda x: int(x[0])), 1):
        cid = r[0]
        if int(cid) != internal(n):
            raise ValueError(f"Unexpected card number {cid} at {n}")
        if r[4] != "4":
            other.append(n)
            continue
        g = grow[cid]
        if len(base[cid]) != 4 or sorted(g) != [30, 55, 75, 100]:
            raise ValueError(f"Unexpected slots for {n}")
        unlocked = set(base[cid] + [g[30], g[55]])
        tags = sorted(unlocked & silver.keys(), key=int)
        extra_silver = sorted(unlocked & pink_silver, key=int)
        for tag in [g[75], g[100]]:
            if traits[tag][2] != 4:
                raise ValueError(f"Expected gold on {n}: {tag}")
            if tag not in gold:
                pink[tag] = traits[tag][1]
        skills = [skill(desc[i][1], effects[i]) + [desc[i][0]] for i in r[6].split("#")]
        cards.append(
            dict(
                id=n,
                title=r[2],
                name=people[r[3]],
                attr=ATTR[int(r[18])],
                tags=tags,
                **({"pinkSilver": extra_silver} if extra_silver else {}),
                a=g[75],
                b=g[100],
                skills=skills,
            )
        )
    return dict(
        cards=cards,
        other=other,
        silver=silver,
        goldTypes=gold,
        specialNames=pink,
        wiki=external(read, people, gold, scenarios),
    )


def validate(data):
    cards, silver, gold = data["cards"], data["silver"], data["goldTypes"]
    assert Counter(v[0] for v in silver.values()) == {i: 7 for i in range(1, 6)}
    assert Counter(v[0] for v in gold.values()) == {i: 5 for i in range(1, 6)}
    ids = [c["id"] for c in cards] + data["other"]
    assert sorted(ids) == list(range(1, len(ids) + 1))
    meta = json.loads((OUTPUT.parent / "skills.json").read_text())
    images = ROOT / "public/images"
    for c in cards:
        assert set(c["tags"]) <= silver.keys()
        assert c["a"] in gold or c["a"] in data["specialNames"]
        assert c["b"] in gold or c["b"] in data["specialNames"]
        assert (images / f"card_icons/Card_icon_{c['id']}.png").exists()
        assert len(c["skills"]) == 2
        for key, text, name in c["skills"]:
            assert name and "#" not in name
            assert (
                key in meta and text and (images / "skills" / skill_icon_name(key, c["attr"])).exists()
            )
    wiki = data["wiki"]
    assert len(wiki["characters"]) == 21
    assert [m["id"] for m in wiki["maps"]] == list(range(1, 24))
    assert {v[1]: int(k) for k, v in gold.items()} == wiki["traitIds"]
    count = sum(len(m["success"]) for m in wiki["maps"])
    for episodes in [m["episodes"] for m in wiki["maps"]] + list(wiki["characters"].values()):
        for ep in episodes:
            for reward in ep["gold"]:
                assert reward["trait"] in wiki["traitIds"]
                assert not reward.get("choice") or reward["optionJa"]
                count += 1
    assert count == 199, count
    print(
        len(cards),
        "SSR,",
        sum(c["a"] in gold and c["b"] in gold for c in cards),
        "double gold,",
        count,
        "external rewards",
    )
    with (ROOT / "public/data/character_card.csv").open(encoding="utf-8-sig") as f:
        csv_cards = list(csv.DictReader(f))
    if len(csv_cards) != len(ids):
        print("WARNING: Different CSV snapshot. Refresh gold/game.json from the matching TSV export.")
    for c in cards:
        if c["id"] <= len(csv_cards):
            row = csv_cards[c["id"] - 1]
            if [row["skill_1"], row["skill_2"]] != [s[0] for s in c["skills"]]:
                print("Using TSV skill slots for", c["id"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tables", type=Path)
    parser.add_argument("--scenarios", type=Path)
    args = parser.parse_args()
    if bool(args.tables) != bool(args.scenarios):
        parser.error("Provide both --tables and --scenarios to refresh")
    result = build(args.tables, args.scenarios) if args.tables else json.loads(OUTPUT.read_text())
    validate(result)
    if args.tables:
        tmp = OUTPUT.with_suffix(".tmp")
        tmp.write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")) + "\n")
        tmp.replace(OUTPUT)
