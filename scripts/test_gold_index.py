"""Offline invariants for both sites' shared card data."""
import unittest

from build_index import DATA, ROOT, build_index
from build_gold_index import enrich, validate


class GoldTest(unittest.TestCase):
    def test_shared_snapshot(self):
        index = build_index(ROOT / DATA)
        data = enrich(index)
        validate(data)
        self.assertIs(data, index)
        self.assertEqual({n for n, c in index["cards"].items() if "gold75" in c and "gold100" in c},
                         {n for n, c in index["cards"].items() if c["rarity"] == 4})
        self.assertEqual(data["specialNames"]["104"], "愛嬌")
        wiki = data["wiki"]
        counts = [
            sum(len(m["success"]) for m in wiki["maps"]),
            sum(len(e["gold"]) for m in wiki["maps"] for e in m["episodes"]),
            sum(len(e["gold"]) for person in wiki["characters"].values() for e in person),
        ]
        self.assertEqual(counts, [68, 67, 64])
        self.assertEqual(
            {n: c["pinkSilver"] for n, c in data["cards"].items() if n <= 1647 and "pinkSilver" in c},
            {n: ["104"] for n in range(129, 133)},
        )
