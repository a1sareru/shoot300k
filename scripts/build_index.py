"""Build the minified Pages card index from local CSVs, without network access."""

import argparse
import json
import tempfile
from collections import Counter, defaultdict
from pathlib import Path

import calc
from build_gold_index import enrich, validate
from skill_index import validate_skills

ROOT = Path(__file__).resolve().parents[1]
DATA = Path("public/data")
TRAITS = ("card_give_characteristic.csv", "card_give_characteristic_grow_list.csv")
DEFINITIONS = "characteristics_normal.csv"
SILVER_EXCEPTIONS = {129: 2, 130: 2, 131: 2, 132: 2, 133: 1, 134: 1, 177: 3, 378: 4}


def internal(number):
    """Wiki IDs are contiguous. The original CSV skips 337 through 355."""
    return number if number <= 336 else number + 19


def check_silver(n, rarity, tags):
    if rarity >= 3 and len(tags) != SILVER_EXCEPTIONS.get(n, rarity - 1):
        raise ValueError(f"Card {n}: unexpected silver traits {tags}")


def silver_traits(path):
    traits = {}
    for row in calc.read_rows(path, "id", "color", "title", "rarity"):
        if row["rarity"] != "3":
            continue
        tag = int(row["id"])
        if tag <= 0 or tag in traits:
            raise ValueError(f"Invalid or duplicate silver trait {tag}")
        traits[tag] = [int(row["color"]), row["title"]]
    if Counter(value[0] for value in traits.values()) != {color: 7 for color in calc.COLORS}:
        raise ValueError("Expected seven silver traits per color")
    return traits


def build_index(data, definitions=None):
    """Read either the published CSVs or a temporary snapshot awaiting validation."""
    traits = silver_traits(definitions or data / DEFINITIONS)
    silver = {str(tag): tag for tag in traits}
    rows = list(calc.read_rows(data / "character_card.csv", "id", "title", "rarity", "permanent"))
    ids = {internal(n) for n in range(1, len(rows) + 1)}
    tags = defaultdict(set)
    counts = []
    for name in TRAITS:
        count = Counter()
        for row in calc.read_rows(data / name, "card_id", "characteristic_id"):
            cid = int(row["card_id"])
            if cid not in ids:
                raise ValueError(f"{name}: unknown card {cid}")
            count[cid] += 1
            # Historical event traits can be text or IDs outside the normal table.
            tag = row["characteristic_id"].strip()
            if tag in silver:
                tags[cid].add(silver[tag])
        counts.append(count)

    cards = {}
    for n, row in enumerate(rows, 1):
        cid, rarity = int(row["id"]), int(row["rarity"])
        if cid != internal(n) or rarity not in (1, 2, 3, 4) or row["permanent"] not in ("0", "1"):
            raise ValueError(f"Card {n}: invalid ID, rarity or permanent flag")
        if rarity < 3:
            continue
        if row.get("series") is None:
            raise ValueError(f"Card {n}: missing series column")
        if any(count[cid] != 4 for count in counts):
            raise ValueError(f"Card {n}: incomplete trait rows")
        check_silver(n, rarity, tags[cid])
        skills = [row.get("skill_1"), row.get("skill_2")]
        validate_skills(n, row.get("attribute"), skills)
        cards[n] = dict(title=row["title"], rarity=rarity, attribute=row["attribute"],
                        series=row["series"], permanent=row["permanent"] == "1",
                        tags=sorted(tags[cid]), skills=skills)
    if not cards:
        raise ValueError("No playable cards")
    return {"traits": traits, "cards": cards}


def write_index(data, index):
    path = data / "card_index.json"
    content = json.dumps(index, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    with tempfile.TemporaryDirectory(dir=data) as directory:
        tmp = Path(directory) / path.name
        tmp.write_bytes(content)
        tmp.replace(path)


def preview(port):
    """Serve only staged paths, picking up edits to existing UI files on reload."""
    from stage_site import stage
    from functools import partial
    from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

    with tempfile.TemporaryDirectory() as directory:
        site = Path(directory)
        live = stage(site, preview=True)

        class PreviewHandler(SimpleHTTPRequestHandler):
            def translate_path(self, path):
                staged = Path(super().translate_path(path))
                if staged in (site, site / "gold"):
                    if not path.partition("?")[0].endswith("/"):
                        return str(staged)  # Let the base handler redirect to the directory URL.
                    staged /= "index.html"
                name = staged.relative_to(site)
                if name in live:
                    source = live[name]
                    if source.is_file() and source.resolve() == source:
                        return str(source)
                return str(staged)

            def end_headers(self):
                if not self.path.startswith("/public/images/"):
                    self.send_header("Cache-Control", "no-store")
                super().end_headers()

        handler = partial(PreviewHandler, directory=directory)
        with ThreadingHTTPServer(("127.0.0.1", port), handler) as server:
            print(f"Preview at http://127.0.0.1:{server.server_port}/ (Ctrl+C to stop)", flush=True)
            try:
                server.serve_forever()
            except KeyboardInterrupt:
                pass


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--with-solutions", action="store_true",
                        help="also generate the fallback solution table and BWiki chunks")
    parser.add_argument("--preview", type=int, nargs="?", const=8000, metavar="PORT",
                        help="build both sites and serve a local preview (default port 8000)")
    args = parser.parse_args()
    data = ROOT / DATA
    index = build_index(data)
    if args.with_solutions or args.preview is not None:
        inputs = calc.read_inputs(data / "character_card.csv", data / TRAITS[0],
                                  data / TRAITS[1], data / DEFINITIONS)
        groups = list(calc.enumerate_groups(*inputs))
        calc.write_solutions(ROOT / "solutions", groups)
        print(f"{len(groups)} groups, {sum(len(g['a']) for g in groups)} solutions")
    enrich(index)
    validate(index)
    write_index(data, index)
    print(f"Built {len(index['cards'])} cards and {len(index['traits'])} silver traits")
    if args.preview is not None:
        preview(args.preview)


if __name__ == "__main__":
    main()
