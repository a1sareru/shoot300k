"""Build Golden Deck from the same card records and silver index as the classic site."""
import csv
import json
from collections import Counter, defaultdict
from pathlib import Path

from skill_index import skill_icon_name

ROOT = Path(__file__).resolve().parents[1]


def read(path):
    with path.open(encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def enrich(index, root=ROOT, stage=None):
    def source(name):
        if stage and (stage / name).is_file():
            return stage / name
        return root / name

    def data(name):
        return json.loads(source(name).read_text(encoding="utf-8"))

    definitions = read(source("public/data/characteristics_normal.csv"))
    gold = {r["id"]: [int(r["color"]), r["title"]] for r in definitions
            if r["rarity"] == "4" and int(r["color"]) in range(1, 6)}
    normal = {r["id"] for r in definitions}
    people = {r["id"]: r["first_name_en"] for r in read(source("public/data/character.csv"))}
    special = data("gold/data/special_traits.json")
    event_ids = {name: key for key, name in special["gold"].items()}
    growth = defaultdict(dict)
    traits = defaultdict(set)
    for r in read(source("public/data/card_give_characteristic.csv")):
        traits[r["card_id"]].add(r["characteristic_id"])
    for r in read(source("public/data/card_give_characteristic_grow_list.csv")):
        cid, level = r["card_id"], int(r["level"])
        if level in growth[cid]:
            raise ValueError(f"Duplicate growth slot {cid}/{level}")
        growth[cid][level] = r["characteristic_id"]
        traits[cid].add(r["characteristic_id"])

    pink = dict(special["silver"])
    rows = read(source("public/data/character_card.csv"))
    for n, r in enumerate(rows, 1):
        if r["rarity"] != "4":
            continue
        card = index["cards"][n]
        cid = r["id"]
        g = growth[cid]
        if sorted(g) != [30, 55, 75, 100]:
            raise ValueError(f"Card {n}: incomplete SSR growth levels")
        for level in (75, 100):
            tag = g[level] = event_ids.get(g[level], g[level])
            if tag in gold:
                continue
            # New event traits are stored by Japanese name until assigned a local ID.
            if not tag or tag in normal or (tag.isdecimal() and tag not in special["gold"]):
                raise ValueError(f"Card {n}: unexpected gold trait {tag!r}")
            if not tag.isdecimal():
                tag = g[level] = "event:" + tag
            pink[tag] = special["gold"].get(tag, tag.removeprefix("event:"))
        extra = sorted(traits[cid].intersection(special["silver"]), key=int)
        text = [[r[f"skill_{i}_lv5"], r[f"skill_{i}_name"]] for i in (1, 2)]
        if not all(field and field.strip() for slot in text for field in slot):
            raise ValueError(f"Card {n}: missing Japanese skill text")
        card.update(name=people[r["character_id"]], gold75=g[75], gold100=g[100], skillText=text)
        if extra:
            card["pinkSilver"] = extra
    index.update(cardCount=len(rows), goldTypes=gold, specialNames=pink, wiki=data("gold/data/episodes.json"))
    return index


def validate(data):
    silver, gold = data["traits"], data["goldTypes"]
    cards = {n: c for n, c in data["cards"].items() if c["rarity"] == 4}
    assert Counter(v[0] for v in silver.values()) == {i: 7 for i in range(1, 6)}
    assert Counter(v[0] for v in gold.values()) == {i: 5 for i in range(1, 6)}
    meta = json.loads((ROOT / "gold/skills.json").read_text())
    images = ROOT / "public/images"
    for n, c in cards.items():
        assert (images / f"card_icons/Card_icon_{n}.png").exists()
        for key in c["skills"]:
            assert key in meta and (images / "skills" / skill_icon_name(key, c["attribute"])).exists()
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
        sum(c["gold75"] in gold and c["gold100"] in gold for c in cards.values()),
        "double gold,",
        count,
        "external rewards",
    )
