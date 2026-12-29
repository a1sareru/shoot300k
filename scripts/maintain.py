"""Build and validate a complete mahoyaku BWiki snapshot."""
import argparse
import csv
import hashlib
import json
import re
import shutil
import tempfile
from collections import defaultdict
from pathlib import Path

from PIL import Image

from bwiki_client import BWikiError, Client
from skill_index import ATTRIBUTES, build_skill_index, icon_names, skill_record

ROOT = Path(__file__).resolve().parents[1]
DATA = Path("public/data")
IMAGES = Path("public/images")
LOG = Path("scripts/maintain-log")
TRAITS = ("card_give_characteristic.csv", "card_give_characteristic_grow_list.csv")
LEVELS = {1: [35, 45, 55, 70], 2: [35, 45, 55, 70], 3: [15, 40, 65, 75], 4: [30, 55, 75, 100]}
RARITIES = {"N": 1, "R": 2, "SR": 3, "SSR": 4}
COUNTRIES = {"中央": 1, "北": 2, "东": 3, "西": 4, "南": 5}
PERMANENT = {"活动卡池→普通卡池", "普通卡池"}
SILVER_EXCEPTIONS = {129: 2, 130: 2, 131: 2, 132: 2, 133: 1, 134: 1, 177: 3, 378: 4}
FIELDS = "编号 名 稀有度 所属角色 所属角色国别 属性 获取方式 实装活动 持有特性基础 持有特性成长 技能1类型 技能1编号 技能1效果LV5 技能2类型 技能2编号 技能2效果LV5 实装活动顺序编号".split()


def internal(number):
    return number if number <= 336 else number + 19


def fetch_cards(client):
    rows = client.ask(["卡牌" + field for field in FIELDS], page_size=80)
    ids = client.ask([], page_size=500)
    if not rows or len(rows) != len(ids):
        raise ValueError("Incomplete BWiki card list")
    cards = {}
    for n, row in enumerate(rows, 1):
        card = {}
        for field in FIELDS:
            values = row.get("卡牌" + field, [])
            if not isinstance(values, list) or len(values) > 1:
                raise ValueError(f"Card {n}: invalid {field}")
            card[field] = values[0] if values else None
        if str(card["编号"]) != str(n) or ids[n - 1]["卡牌编号"] != row["卡牌编号"]:
            raise ValueError(f"Inconsistent card number at {n}")
        cards[n] = card
    return cards


def read_csv(path):
    with path.open(encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def write_csv(path, rows):
    with path.open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)


def grouped_traits(path):
    rows = read_csv(path)
    by_id = defaultdict(list)
    for row in rows:
        by_id[int(row["card_id"])].append(row)
    return rows, by_id


def trait_ids(card, field, lookup):
    value = card[field]
    if not isinstance(value, str) or not value:
        raise ValueError(f"Card {card['编号']}: missing {field}")
    parts = re.split(r"[/，,\s]", value.strip())
    if "" in parts:
        print(f"Card {card['编号']}: ignored empty separator in {field}")
    return [lookup.get(part, part) for part in parts if part]


def check_silver(n, rarity, tags):
    if rarity >= 3 and len(tags) != SILVER_EXCEPTIONS.get(n, rarity - 1):
        raise ValueError(f"Card {n}: unexpected silver traits {tags}")


def build_tables(root, stage, cards):
    old, out = root / DATA, stage / DATA
    out.mkdir(parents=True)
    characters = {r["first_name_en"]: r for r in read_csv(old / "character.csv")}
    traits = read_csv(old / "characteristics_normal.csv")
    lookup = {r["title"]: r["id"] for r in traits}
    silver = {r["id"] for r in traits if r["rarity"] == "3"}
    table = read_csv(old / "character_card.csv")
    previous = {int(row["id"]): row for row in table}
    checkpoint = root / LOG / "last_card_info_id.txt"
    if checkpoint.is_file() and int(checkpoint.read_text()) > internal(len(cards)):
        raise ValueError("Wiki response ends before the last successful checkpoint")
    if (not cards or list(cards) != list(range(1, len(cards) + 1))
            or len(previous) != len(table) or set(previous) - {internal(n) for n in cards}):
        raise ValueError("Card list shrank, contains duplicates or has gaps")
    sources = [grouped_traits(old / name) for name in TRAITS]
    updates = [{}, {}]
    index = build_skill_index(cards)
    permanent, conflicts = [], []
    for n, card in cards.items():
        cid = internal(n)
        actor = characters.get(card["所属角色"])
        rarity = RARITIES.get(card["稀有度"])
        if (not actor or not rarity or int(actor["country_id"]) != COUNTRIES.get(card["所属角色国别"])
                or not card["名"] or not card["获取方式"] or card["属性"] not in ATTRIBUTES):
            raise ValueError(f"Card {n}: incomplete or unknown card metadata")
        title = f"【{card['名']}】{actor['first_name']}"
        row = previous.get(cid)
        if row is None:
            row = dict(id=str(cid), title=title, character_id=actor["id"], rarity=str(rarity),
                       country=actor["country_id"], character_first_name_en=card["所属角色"].lower().replace(" ", ""),
                       series="unknown", manually_added="1")
            table.append(row)
        elif int(row["rarity"]) != rarity:
            raise ValueError(f"Card {n}: rarity changed, review before updating")
        elif row["title"] != title or row["character_id"] != actor["id"]:
            conflicts.append(n)
        is_permanent = card["获取方式"] in PERMANENT
        if is_permanent:
            permanent.append(cid)

        tags = set()
        for slot, field in enumerate(("持有特性基础", "持有特性成长")):
            ids = trait_ids(card, field, lookup)
            if not ids or len(ids) > 4 or (rarity >= 3 and len(ids) != 4):
                raise ValueError(f"Card {n}: incomplete {field}")
            tags.update(silver.intersection(ids))
            rows = sources[slot][1][cid]
            old_ids = [item["characteristic_id"] for item in rows]
            # Historical event IDs cannot be recovered from Wiki names.
            if rows and (rarity < 3 or (len(rows) == 4 and
                                       silver.intersection(old_ids) == silver.intersection(ids))):
                continue
            replacement = []
            for i, tag in enumerate(ids):
                item = {"card_id": str(cid), "characteristic_id": tag, "manually_added": "1"}
                if slot:
                    item.update(level=str(LEVELS[rarity][i]), value="")
                else:
                    item["No"] = str(i + 1)
                if len(rows) == len(ids):
                    item = dict(rows[i])
                    if tag in lookup.values() or old_ids[i] in silver:
                        item["characteristic_id"] = tag
                replacement.append(item)
            updates[slot][cid] = replacement
        check_silver(n, rarity, tags)
        if n in index:
            index[n].update(title=row["title"], rarity=rarity, series=row["series"],
                            permanent=is_permanent, tags=sorted(map(int, tags)),
                            acquisition=card["获取方式"], event=card["实装活动"],
                            eventId=card.get("实装活动顺序编号"))

    if conflicts:
        print("Preserved local title/character, review Wiki IDs:", *conflicts)
    uncertain = [n for n, card in index.items() if any(s.get("unverified") for s in card["skills"])]
    if uncertain:
        print("Unverified skills (Wiki IDs):", *uncertain)
    write_csv(out / "character_card.csv", sorted(table, key=lambda r: int(r["id"])))
    for name, (rows, _), changes in zip(TRAITS, sources, updates):
        retained = [row for row in rows if int(row["card_id"]) not in changes]
        for replacement in changes.values():
            retained.extend(replacement)
        write_csv(out / name, retained)
    (out / "permanent.txt").write_text(",".join(map(str, permanent)), encoding="utf-8")
    entries = [f'"{n}":' + json.dumps(card, ensure_ascii=False, separators=(",", ":"))
               for n, card in index.items()]
    (out / "card_index.json").write_text("{\n" + ",\n".join(entries) + "\n}\n", encoding="utf-8")
    (stage / LOG).mkdir(parents=True)
    (stage / LOG / "last_card_info_id.txt").write_text(str(internal(len(cards))), encoding="utf-8")
    (stage / LOG / "last_characteristics_mismatch_id.txt").write_text("", encoding="utf-8")
    print(f"{len(cards)} cards, {len(index)} playable, {len(permanent)} permanent")
    return index


def validate_png(path):
    with Image.open(path, formats=["PNG"]) as image:
        image.verify()
    with Image.open(path, formats=["PNG"]) as image:
        image.load()


def image_paths(count, index):
    for i in range(1, count + 1):
        yield IMAGES / "card_icons" / f"Card_icon_{i}.png"
    for name in sorted(icon_names(index)):
        yield IMAGES / "skills" / name


def matches(path, info):
    return (path.is_file() and path.stat().st_size == info["size"]
            and hashlib.sha1(path.read_bytes()).hexdigest() == info["sha1"])


def stage_icons(client, root, stage, count, index, refresh=False):
    paths = {p.name: p for p in image_paths(count, index)
             if refresh or p.parent.name == "skills" or not (root / p).is_file()}
    metadata = client.imageinfo(paths)
    for name, relative in paths.items():
        info = metadata[name]
        if matches(root / relative, info):
            continue
        dest = stage / relative
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(client.download(info["url"]))
        if not matches(dest, info):
            raise ValueError(f"Image size or hash mismatch for {name}")
        validate_png(dest)


def verify(root, stage):
    def file(path):
        return stage / path if (stage / path).is_file() else root / path

    rows = read_csv(file(DATA / "character_card.csv"))
    index = json.loads(file(DATA / "card_index.json").read_text(encoding="utf-8"))
    permanent = list(map(int, file(DATA / "permanent.txt").read_text().split(",")))
    ids = [internal(n) for n in range(1, len(rows) + 1)]
    if not ids or ids != [int(row["id"]) for row in rows] or permanent != sorted(set(permanent) & set(ids)):
        raise ValueError("Invalid card or permanent IDs")
    if int(file(LOG / "last_card_info_id.txt").read_text()) != ids[-1]:
        raise ValueError("Invalid maintenance checkpoint")
    silver = {r["id"] for r in read_csv(file(DATA / "characteristics_normal.csv")) if r["rarity"] == "3"}
    for tag in silver:
        validate_png(file(IMAGES / "characteristics" / f"{tag}.png"))
    sources = [grouped_traits(file(DATA / name))[1] for name in TRAITS]
    if any(set(groups) - set(ids) for groups in sources):
        raise ValueError("Unlinked trait rows")
    if set(index) != {str(n) for n, row in enumerate(rows, 1) if int(row["rarity"]) >= 3}:
        raise ValueError("Incomplete playable card index")
    for key, card in index.items():
        n = int(key)
        cid, row = internal(n), rows[n - 1]
        tags = {r["characteristic_id"] for source in sources for r in source[cid]} & silver
        check_silver(n, int(row["rarity"]), tags)
        if (any(len(source[cid]) != 4 for source in sources)
                or sorted(map(int, tags)) != card["tags"] or card["title"] != row["title"]
                or int(row["rarity"]) != card["rarity"] or row["series"] != card["series"]
                or card["attribute"] not in ATTRIBUTES or len(card["skills"]) != 2
                or (cid in permanent) != card["permanent"]
                or (card["acquisition"] in PERMANENT) != card["permanent"]):
            raise ValueError(f"Card {n}: inconsistent index")
        for skill in card["skills"]:
            if (not skill["raw"] or not skill["key"]
                    or skill != skill_record(skill["key"], skill["raw"], card["attribute"])):
                raise ValueError(f"Card {n}: inconsistent skill")
    for path in image_paths(len(rows), index):
        validate_png(file(path))
    print("Verified card index, traits, permanent IDs and PNG files")


def publish(root, stage, dry_run):
    changes = []
    for source in sorted(stage.rglob("*")):
        target = root / source.relative_to(stage)
        if source.is_file() and (not target.exists() or source.read_bytes() != target.read_bytes()):
            changes.append((source, target))
    print(f"{len(changes)} changed files" + (" (dry run)" if dry_run else ""))
    if dry_run:
        return
    with tempfile.TemporaryDirectory(dir=root) as backup:
        replaced = []
        try:
            for source, target in changes:
                target.parent.mkdir(parents=True, exist_ok=True)
                copy = Path(backup) / target.relative_to(root)
                if target.exists():
                    copy.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copy2(target, copy)
                source.replace(target)
                replaced.append((target, copy))
        except BaseException:
            for target, copy in reversed(replaced):
                if copy.exists():
                    copy.replace(target)
                else:
                    target.unlink()
            raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--check", action="store_true", help="check the local snapshot offline")
    mode.add_argument("--dry-run", action="store_true", help="fetch and verify without writing files")
    parser.add_argument("--refresh-icons", action="store_true", help="also compare all existing card images")
    args = parser.parse_args()
    if args.check:
        verify(ROOT, ROOT)
        return
    client = Client()
    with tempfile.TemporaryDirectory(dir=ROOT) as directory:
        stage = Path(directory)
        cards = fetch_cards(client)
        index = build_tables(ROOT, stage, cards)
        stage_icons(client, ROOT, stage, len(cards), index, args.refresh_icons)
        verify(ROOT, stage)
        publish(ROOT, stage, args.dry_run)


if __name__ == "__main__":
    try:
        main()
    except (BWikiError, ValueError, OSError, KeyError) as error:
        raise SystemExit(f"Maintenance stopped: {error}") from None
