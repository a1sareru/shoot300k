"""Regression checks for the offline CSV-to-Pages build."""

import csv
import json
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import build_index as b


class IndexTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.data = Path(tmp.name)
        for name in (b.DEFINITIONS, *b.TRAITS, "character_card.csv"):
            shutil.copyfile(b.ROOT / b.DATA / name, self.data / name)

    def edit(self, name, change):
        path = self.data / name
        with path.open(encoding="utf-8", newline="") as source:
            rows = list(csv.DictReader(source))
        change(rows)
        with path.open("w", encoding="utf-8", newline="") as output:
            writer = csv.DictWriter(output, fieldnames=list(rows[0]))
            writer.writeheader()
            writer.writerows(rows)

    def test_csv_only_build_is_compact_repeatable_and_uses_wiki_ids(self):
        index = b.build_index(self.data)
        self.assertEqual(len(index["traits"]), 35)
        self.assertEqual(index["traits"][32], [3, "古風"])
        cards = index["cards"]
        self.assertEqual(cards[4]["tags"], [32, 43])
        self.assertEqual(cards[1466]["skills"], ["事件发生率-1", "属性-1"])
        with (self.data / "character_card.csv").open(encoding="utf-8", newline="") as source:
            for n, row in enumerate(csv.DictReader(source), 1):
                self.assertEqual(int(row["id"]), n if n <= 336 else n + 19)
                if int(row["rarity"]) < 3:
                    self.assertNotIn(n, cards)
                    continue
                card = cards[n]
                self.assertEqual(card["skills"], [row["skill_1"], row["skill_2"]])
                self.assertEqual(card["permanent"], row["permanent"] == "1")
                for key in ("title", "attribute", "series"):
                    self.assertEqual(card[key], row[key])
        for n, count in b.SILVER_EXCEPTIONS.items():
            self.assertEqual(len(cards[n]["tags"]), count)
        path = self.data / "card_index.json"
        b.write_index(self.data, index)
        content = path.read_bytes()
        self.assertEqual(content, json.dumps(index, ensure_ascii=False, separators=(",", ":")).encode())
        path.write_bytes(b"old or incomplete")
        b.write_index(self.data, b.build_index(self.data))
        self.assertEqual(content, path.read_bytes())

    def test_local_csv_edits_rebuild_without_any_previous_index(self):
        def update(rows):
            rows[3].update(title="【Test, card】", series="", skill_1="休息-1", permanent="0")
        self.edit("character_card.csv", update)
        self.edit(b.DEFINITIONS, lambda rows: next(r for r in rows if r["id"] == "32").update(title="Edited"))
        index = b.build_index(self.data)
        card = index["cards"][4]
        self.assertEqual(index["traits"][32], [3, "Edited"])
        self.assertEqual(card["title"], "【Test, card】")
        self.assertEqual(card["skills"][0], "休息-1")
        self.assertFalse(card["permanent"])

    def test_bad_card_rows_are_rejected(self):
        for key, value in [("id", "1"), ("rarity", "5"), ("skill_2", ""), ("skill_1", "Unknown"),
                           ("attribute", ""), ("permanent", "yes")]:
            with self.subTest(key=key):
                self.edit("character_card.csv", lambda rows: rows[3].update({key: value}))
                with self.assertRaisesRegex(ValueError, "Card 4"):
                    b.build_index(self.data)
                shutil.copyfile(b.ROOT / b.DATA / "character_card.csv", self.data / "character_card.csv")

    def test_incomplete_and_unlinked_trait_rows_are_rejected(self):
        self.edit(b.TRAITS[0], lambda rows: rows.remove(next(r for r in rows if r["card_id"] == "4")))
        with self.assertRaisesRegex(ValueError, "incomplete trait rows"):
            b.build_index(self.data)
        self.edit(b.TRAITS[1], lambda rows: rows[0].update(card_id="337"))
        with self.assertRaisesRegex(ValueError, "unknown card"):
            b.build_index(self.data)

    def test_missing_or_duplicate_silver_traits_are_rejected(self):
        self.edit(b.DEFINITIONS, lambda rows: next(r for r in rows if r["id"] == "7").update(id="8"))
        with self.assertRaisesRegex(ValueError, "duplicate silver"):
            b.build_index(self.data)
        self.edit(b.DEFINITIONS, lambda rows: rows.remove(next(r for r in rows if r["id"] == "8")))
        with self.assertRaisesRegex(ValueError, "seven silver"):
            b.build_index(self.data)

    def test_interrupted_write_preserves_last_good_index(self):
        path = self.data / "card_index.json"
        path.write_bytes(b"existing")
        with patch.object(Path, "replace", side_effect=OSError("interrupted")), self.assertRaises(OSError):
            b.write_index(self.data, {"cards": {}})
        self.assertEqual(path.read_bytes(), b"existing")
