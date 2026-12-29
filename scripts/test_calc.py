"""Offline regression tests for the solution table and widget chunks."""

import csv
import json
import tempfile
import unittest
from pathlib import Path

if __package__:
    from . import calc
else:
    import calc


class CalculationTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.cards = self.root / "cards.csv"
        self.base = self.root / "base.csv"
        self.grow = self.root / "grow.csv"
        self.tags = self.root / "tags.csv"

        # Four SSR cover six silver traits per color. Two SR supply the
        # remaining pair. The last card has matching traits but is an R.
        self.write(self.tags, ["id", "color", "rarity"],
                   [(i, (i - 1) // 7 + 1, 3) for i in range(1, 36)])
        self.write(self.cards, ["id", "rarity"], enumerate([4, 4, 4, 4, 3, 3, 2], 1))
        self.write_traits([(1, 2, 8), (3, 4, 9), (5, 10, 11), (6, 12, 13),
                           (7, 14), (7, 14), (7, 14)])

    @staticmethod
    def write(path, fields, rows):
        with path.open("w", newline="", encoding="utf-8-sig") as f:
            writer = csv.writer(f)
            writer.writerow(fields)
            writer.writerows(rows)

    def write_traits(self, traits):
        fields = ["card_id", "characteristic_id"]
        self.write(self.base, fields, [(i, row[0]) for i, row in enumerate(traits, 1)])
        self.write(self.grow, fields, [(i, tag) for i, row in enumerate(traits, 1) for tag in row[1:]])

    def solve(self):
        inputs = calc.read_inputs(self.cards, self.base, self.grow, self.tags)
        return list(calc.enumerate_groups(*inputs))

    def assert_single_group(self, pair):
        groups = self.solve()
        self.assertEqual(len(groups), 1)
        self.assertEqual(groups[0]["q"], [1, 2, 3, 4])
        self.assertCountEqual(groups[0]["a"], [5, 6])
        self.assertEqual(groups[0]["c"], "1,2")
        self.assertEqual(groups[0]["t"], pair)

    def test_numeric_and_mixed_characteristic_ids(self):
        self.assert_single_group("7,14")
        for path in (self.base, self.grow):
            with path.open("a", encoding="utf-8") as f:
                f.write("5,イベント限定\n")
        self.assert_single_group("7,14")

    def test_both_missing_traits_in_one_color(self):
        rows = [(1, 2, 8), (3, 9, 10), (4, 11, 12), (5, 13, 14), (6, 7), (6, 7)]
        self.write_traits(rows)
        self.assert_single_group("6,7")
        # Swap the two colors to exercise the reverse mask lookup.
        self.write_traits([[i + 7 if i <= 7 else i - 7 for i in row] for row in rows])
        self.assert_single_group("13,14")

    def test_reject_invalid_csv(self):
        for data, error in [
            ("card_id,trait\n", "missing columns"),
            ("card_id,characteristic_id,card_id\n", "duplicate column"),
            ("card_id,characteristic_id\n1,\n", "empty required field"),
            ("card_id,characteristic_id\n1,2,3\n", "extra field"),
            ("card_id,characteristic_id\n8,2\n", "unknown card"),
            ("card_id,characteristic_id\n1,2\n", "missing traits"),
        ]:
            with self.subTest(error=error), self.assertRaisesRegex(ValueError, error):
                self.grow.write_text(data, encoding="utf-8")
                self.solve()

    def test_reject_duplicate_card(self):
        with self.cards.open("a", encoding="utf-8") as f:
            f.write("1,4\n")
        with self.assertRaisesRegex(ValueError, "duplicate card"):
            self.solve()

    def test_reject_incomplete_silver_definitions(self):
        self.write(self.tags, ["id", "color", "rarity"], [(1, 1, 3)])
        with self.assertRaisesRegex(ValueError, "7 silver tags"):
            self.solve()

    def test_reject_unsupported_trait_distribution(self):
        with self.grow.open("a", encoding="utf-8") as f:
            f.write("1,9\n")
        with self.assertRaisesRegex(ValueError, "unsupported silver traits"):
            self.solve()

    def test_no_empty_artifacts(self):
        output = self.root / "output"
        with self.assertRaisesRegex(ValueError, "No solutions"):
            calc.write_solutions(output, [])
        self.assertFalse(output.exists())

    def test_widget_chunks_use_global_keys(self):
        groups = self.solve()
        groups.extend(dict(groups[0], a=[i]) for i in (5, 6))
        calc.write_solutions(self.root, groups, chunk_size=2)

        def read(name):
            return json.loads((self.root / name).read_text(encoding="utf-8"))

        meta = read("solutions4bwiki_meta.json")
        self.assertEqual(meta["total_items"], 3)
        self.assertEqual(meta["chunk_size"], 2)
        self.assertEqual(meta["total_chunks"], 2)
        full = read("full_solution.json")
        self.assertEqual(full, {str(i): group for i, group in enumerate(groups)})
        first, last = (read(f"full_solution_bwiki_{i}.json") for i in (1, 2))
        self.assertEqual(list(first), ["0", "1"])
        self.assertEqual(list(last), ["2"])
        for group in full.values():
            del group["t"]
        self.assertEqual(first | last, full)


if __name__ == "__main__":
    unittest.main()
