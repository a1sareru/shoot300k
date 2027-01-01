"""Build and validate a complete mahoyaku BWiki snapshot."""
import argparse
import csv
import hashlib
import json
import os
import re
import shutil
import tempfile
from collections import defaultdict
from pathlib import Path

from PIL import Image

from bwiki_client import API, BWikiError, Client
from build_index import DATA, DEFINITIONS, TRAITS, build_index, check_silver, internal
from build_gold_index import enrich
from skill_index import icon_names, wiki_skills

ROOT = Path(__file__).resolve().parents[1]
IMAGES = Path("public/images")
LOG = Path("scripts/maintain-log")
LEVELS = {1: [35, 45, 55, 70], 2: [15, 30, 55, 70], 3: [15, 40, 65, 75], 4: [30, 55, 75, 100]}
RARITIES = {"N": 1, "R": 2, "SR": 3, "SSR": 4}
COUNTRIES = {"中央": 1, "北": 2, "东": 3, "西": 4, "南": 5}
PERMANENT = {"活动卡池→普通卡池", "普通卡池"}
FIELDS = "编号 名 稀有度 所属角色 所属角色国别 获取方式 持有特性基础 持有特性成长 属性 技能1类型 技能1编号 技能2类型 技能2编号".split()
PLAYABLE_FIELDS = {"属性", "技能1类型", "技能1编号", "技能2类型", "技能2编号"}
PAGE_SIZE = 80
MODIFIED = "修改日期"
CACHE = Path("local_bwiki_cache")


class SourceChanged(BWikiError):
    """Do not combine printouts from different versions of the card list."""


def version(row, n):
    name = row.get("卡牌名")
    dates = row.get(MODIFIED)
    if (row.get("卡牌编号") not in ([n], [str(n)])
            or not isinstance(name, list) or len(name) != 1 or not isinstance(name[0], str)
            or not name[0].strip() or not isinstance(dates, list) or len(dates) != 1
            or not isinstance(dates[0], dict) or not re.fullmatch(r"[1-9][0-9]*", str(dates[0].get("timestamp")))):
        raise ValueError(f"Card {n}: invalid name, ID or modification date")
    return name[0], str(dates[0]["timestamp"])


def source_versions(client):
    rows = client.ask(["卡牌名", MODIFIED], page_size=500)
    if not rows:
        raise ValueError("Empty BWiki version list")
    return [version(row, n) for n, row in enumerate(rows, 1)]


def checkpoint_digest(versions, cards):
    # Bind even an incomplete prefix to the entire source, field set and schema.
    data = [1, API, FIELDS, PAGE_SIZE, versions, cards]
    return hashlib.sha256(json.dumps(data, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def load_checkpoint(path, versions):
    if path is None or not path.is_file():
        return []
    try:
        saved = json.loads(path.read_text(encoding="utf-8"))
        cards = saved["cards"]
        if (isinstance(cards, list) and 0 < len(cards) <= len(versions)
                and saved["digest"] == checkpoint_digest(versions, cards)
                and all(isinstance(c, dict) and c.keys() == set(FIELDS)
                        and str(c["编号"]) == str(n) and c["名"] == versions[n - 1][0]
                        for n, c in enumerate(cards, 1))):
            print(f"Resuming after {len(cards)} verified cards")
            return cards
    except (ValueError, KeyError, TypeError):
        pass
    print("Checkpoint invalid or source changed, starting at card 1")
    path.unlink()
    return []


def save_checkpoint(path, versions, cards):
    # Store only normalized, allowlisted printouts, never API responses or cookies.
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    saved = {"cards": cards, "digest": checkpoint_digest(versions, cards)}
    tmp = tempfile.NamedTemporaryFile("w", dir=path.parent, encoding="utf-8", delete=False)
    pending = Path(tmp.name)
    try:
        with tmp:
            json.dump(saved, tmp, ensure_ascii=False, separators=(",", ":"))
            tmp.flush()
            os.fsync(tmp.fileno())
        pending.replace(path)
    finally:
        pending.unlink(missing_ok=True)


def verified_through(root):
    """Last contiguous display ID verified manually."""
    marker = root / LOG / "verified_through.txt"
    # A missing checkpoint must not silently unprotect the entire collection.
    return int(marker.read_text(encoding="utf-8"))


def fetch_cards(client, versions, root, checkpoint=None):
    verified = verified_through(root)
    cards = load_checkpoint(checkpoint, versions)
    characters = {r["first_name_en"]: r for r in read_csv(root / DATA / "character.csv")}
    lookup = {r["title"]: r["id"] for r in read_csv(root / DATA / DEFINITIONS)
              if r["rarity"] == "3"}
    silver = set(lookup.values())
    fields = ["卡牌" + field for field in FIELDS] + [MODIFIED]
    for page in client.ask_pages(fields, page_size=PAGE_SIZE, start=len(cards)):
        batch = {}
        for n, row in enumerate(page, len(cards) + 1):
            if n > len(versions) or version(row, n) != versions[n - 1]:
                raise SourceChanged(f"BWiki card {n} changed during import")
            card = {}
            for field in FIELDS:
                # One paged Ask query serves all rarities. Discard N/R skill data.
                if field in PLAYABLE_FIELDS and card["稀有度"] in ("N", "R"):
                    card[field] = None
                    continue
                values = row.get("卡牌" + field, [])
                if (not isinstance(values, list) or len(values) > 1
                        or (values and type(values[0]) not in (str, int))):
                    raise ValueError(f"Card {n}: invalid {field}")
                card[field] = values[0] if values else None
            _, rarity = card_metadata(n, card, characters)
            if n <= verified:
                batch[n] = card
                continue
            wiki_skills(n, card)
            tags = set()
            for field in ("持有特性基础", "持有特性成长"):
                ids = trait_ids(card, field, lookup, quiet=True)
                tags.update(silver.intersection(ids))
            check_silver(n, rarity, tags)
            batch[n] = card
        cards.extend(batch.values())
        if checkpoint:
            save_checkpoint(checkpoint, versions, cards)
    if len(cards) != len(versions):
        raise SourceChanged("Incomplete BWiki card list")
    return dict(enumerate(cards, 1))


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


def card_metadata(n, card, characters):
    actor = characters.get(card["所属角色"])
    rarity = RARITIES.get(card["稀有度"])
    if (not actor or not rarity or int(actor["country_id"]) != COUNTRIES.get(card["所属角色国别"])
            or any(not isinstance(card[f], str) or not card[f].strip() for f in ("名", "获取方式"))):
        raise ValueError(f"Card {n}: incomplete or unknown card metadata")
    return actor, rarity


def trait_ids(card, field, lookup, quiet=False):
    value = card[field]
    if not isinstance(value, str) or not value:
        raise ValueError(f"Card {card['编号']}: missing {field}")
    parts = re.split(r"[/，,\s]", value.strip())
    if "" in parts and not quiet:
        print(f"Card {card['编号']}: ignored empty separator in {field}")
    ids = [lookup.get(part, part) for part in parts if part]
    if not ids or len(ids) > 4 or (RARITIES[card["稀有度"]] >= 3 and len(ids) != 4):
        raise ValueError(f"Card {card['编号']}: incomplete {field}")
    return ids


def build_tables(root, stage, cards):
    old, out = root / DATA, stage / DATA
    out.mkdir(parents=True)
    characters = {r["first_name_en"]: r for r in read_csv(old / "character.csv")}
    traits = read_csv(old / DEFINITIONS)
    lookup = {r["title"]: r["id"] for r in traits}
    silver = {r["id"] for r in traits if r["rarity"] == "3"}
    table = read_csv(old / "character_card.csv")
    previous = {int(row["id"]): row for row in table}
    verified = verified_through(root)
    if not 0 <= verified <= len(previous):
        raise ValueError("Invalid verification range against existing card list")
    checkpoint = root / LOG / "last_card_info_id.txt"
    if checkpoint.is_file() and int(checkpoint.read_text()) > internal(len(cards)):
        raise ValueError("Wiki response ends before the last successful checkpoint")
    if (not cards or list(cards) != list(range(1, len(cards) + 1))
            or len(previous) != len(table) or set(previous) - {internal(n) for n in cards}):
        raise ValueError("Card list shrank, contains duplicates or has gaps")
    sources = [grouped_traits(old / name) for name in TRAITS]
    updates = [{}, {}]
    conflicts = []
    for n, card in cards.items():
        cid = internal(n)
        actor, rarity = card_metadata(n, card, characters)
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
        row["permanent"] = "1" if card["获取方式"] in PERMANENT else "0"

        for i in (1, 2):
            row.setdefault(f"skill_{i}_name", "")
            row.setdefault(f"skill_{i}_lv5", "")
        # Wiki still maintains availability and images for verified cards.
        # Never replace verified slots with a differently ordered Wiki template.
        if n <= verified:
            continue
        row["attribute"], row["skill_1"], row["skill_2"] = wiki_skills(n, card)
        tags = set()
        for slot, field in enumerate(("持有特性基础", "持有特性成长")):
            ids = trait_ids(card, field, lookup)
            tags.update(silver.intersection(ids))
            rows = sources[slot][1][cid]
            old_ids = [item["characteristic_id"] for item in rows]
            # Historical event IDs cannot be recovered from Wiki names.
            if rows and (rarity < 3 or (rarity == 3 and len(rows) == 4 and
                                       silver.intersection(old_ids) == silver.intersection(ids))):
                continue
            if old_ids == ids:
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
                    if rarity == 4 or tag in lookup.values() or old_ids[i] in silver:
                        item["characteristic_id"] = tag
                replacement.append(item)
            updates[slot][cid] = replacement
        check_silver(n, rarity, tags)

    if conflicts:
        print("Preserved local title/character, review Wiki IDs:", *conflicts)
    write_csv(out / "character_card.csv", sorted(table, key=lambda r: int(r["id"])))
    for name, (rows, _), changes in zip(TRAITS, sources, updates):
        retained = [row for row in rows if int(row["card_id"]) not in changes]
        for replacement in changes.values():
            retained.extend(replacement)
        write_csv(out / name, retained)
    (stage / LOG).mkdir(parents=True)
    (stage / LOG / "last_card_info_id.txt").write_text(str(internal(len(cards))), encoding="utf-8")
    (stage / LOG / "last_characteristics_mismatch_id.txt").write_text("", encoding="utf-8")
    index = build_index(out, old / DEFINITIONS)["cards"]
    print(f"{len(cards)} cards, {len(index)} playable")
    return index


def stage_skill_text(client, root, stage, cards):
    verified = verified_through(root)
    numbers = [n for n, card in cards.items() if n > verified and card["稀有度"] == "SSR"]
    if not numbers:
        return
    path = stage / DATA / "character_card.csv"
    rows = read_csv(path)
    for n, source in client.card_sources(numbers):
        fields = dict(re.findall(r"(?m)^\s*\|\s*卡牌(编号|技能[12](?:名称|效果LV5))\s*=[ \t]*([^\r\n|]*)", source))
        if fields.get("编号", "").strip() != str(n):
            raise ValueError(f"Wrong template for card {n}")
        slots = [[fields.get(f"技能{i}{field}", "").strip() for field in ("效果LV5", "名称")]
                 for i in (1, 2)]
        if not all(value for slot in slots for value in slot):
            raise ValueError(f"Card {n}: incomplete skill text")
        for i, (desc, name) in enumerate(slots, 1):
            rows[n - 1][f"skill_{i}_name"] = name
            rows[n - 1][f"skill_{i}_lv5"] = desc
    write_csv(path, rows)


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


def stage_icons(client, root, stage, count, index, refresh=True):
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

    data = file(DATA / "character_card.csv").parent
    index = build_index(data, file(DATA / DEFINITIONS))
    if any(c["rarity"] == 4 for c in index["cards"].values()):
        enrich(index, root, stage)
    count = len(read_csv(data / "character_card.csv"))
    if not 0 <= verified_through(root) <= count:
        raise ValueError("Invalid verification range against existing card list")
    if int(file(LOG / "last_card_info_id.txt").read_text()) != internal(count):
        raise ValueError("Invalid maintenance checkpoint")
    for tag in index["traits"]:
        validate_png(file(IMAGES / "characteristics" / f"{tag}.png"))
    for path in image_paths(count, index["cards"]):
        validate_png(file(path))
    print("Verified card and trait CSVs, skill keys and PNG files")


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
                # An interrupt may arrive immediately after a successful rename.
                replaced.append((source, target, copy))
                source.replace(target)
        except BaseException:
            for source, target, copy in reversed(replaced):
                if source.exists():
                    continue
                if copy.exists():
                    copy.replace(target)
                else:
                    target.unlink(missing_ok=True)
            raise


def update(root, client, *, dry_run=False, refresh_icons=True):
    scope = "signed-in" if os.getenv("BWIKI_SESSDATA", "").strip() else "public"
    checkpoint = None if dry_run else root / CACHE / (scope + ".json")
    for attempt in range(2):
        versions = source_versions(client)
        try:
            with tempfile.TemporaryDirectory(dir=root, prefix="tmp-bwiki-") as directory:
                stage = Path(directory)
                cards = fetch_cards(client, versions, root, checkpoint)
                index = build_tables(root, stage, cards)
                stage_skill_text(client, root, stage, cards)
                stage_icons(client, root, stage, len(cards), index, refresh_icons)
                verify(root, stage)
                if source_versions(client) != versions:
                    raise SourceChanged("BWiki card list changed before publication")
                publish(root, stage, dry_run)
        except SourceChanged:
            if checkpoint:
                checkpoint.unlink(missing_ok=True)
            if attempt:
                raise
            print("BWiki changed during import, retrying from card 1")
            continue
        if checkpoint:
            checkpoint.unlink(missing_ok=True)
        return


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--check", action="store_true", help="check the local snapshot offline")
    mode.add_argument("--dry-run", action="store_true", help="fetch and verify without writing files")
    icons = parser.add_mutually_exclusive_group()
    icons.add_argument("--skip-refresh-icons", dest="refresh_icons", action="store_false",
                       help="skip remote checks for existing card icons only")
    # Accept the old opt-in flag for backwards compatibility.
    icons.add_argument("--refresh-icons", action="store_true", default=True, help=argparse.SUPPRESS)
    args = parser.parse_args()
    if args.check:
        verify(ROOT, ROOT)
        return
    update(ROOT, Client(), dry_run=args.dry_run, refresh_icons=args.refresh_icons)


if __name__ == "__main__":
    try:
        main()
    except (BWikiError, ValueError, OSError, KeyError) as error:
        raise SystemExit(f"Maintenance stopped: {error}") from None
