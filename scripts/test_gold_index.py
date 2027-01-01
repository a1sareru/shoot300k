"""Offline invariants for the public snapshot and TSV conversion."""

import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from audit_card_traits import normalize_skill, slots
from build_gold_index import OUTPUT, skill, validate
from gold_episodes import parse


class GoldTest(unittest.TestCase):
    def test_snapshot(self):
        data = json.loads(OUTPUT.read_text())
        validate(data)
        wiki = data["wiki"]
        counts = [
            sum(len(m["success"]) for m in wiki["maps"]),
            sum(len(e["gold"]) for m in wiki["maps"] for e in m["episodes"]),
            sum(len(e["gold"]) for person in wiki["characters"].values() for e in person),
        ]
        self.assertEqual(counts, [68, 67, 64])
        for c in data["cards"]:
            self.assertEqual(set(c) - {"pinkSilver"}, {"id", "title", "name", "attr", "a", "b", "tags", "skills"})
        self.assertEqual(
            {c["id"]: c["pinkSilver"] for c in data["cards"] if c["id"] <= 1647 and "pinkSilver" in c},
            {n: ["104"] for n in range(129, 133)},
        )

    def test_unresolved_skill(self):
        self.assertEqual(skill("キャラEP+#2%", [["15", "2", "60"]]), ["事件发生率-1", "キャラEP+60%"])
        with self.assertRaises(ValueError):
            skill("残り#3%", [["15", "4", "60"]])

    def test_episode_branch_without_middle_gold(self):
        text = (
            "{0}1}-1}-1}Selection}Show}param|一|二|三,"
            "{1}2}3}4}Condition}Param}param,"
            "{2}-1}-1}-1}IkuGet}Status}5|10|1,"
            "{3}-1}-1}-1}IkuGet}Status}5|44|1,"
            "{4}-1}-1}-1}IkuGet}Status}1|2|10#5|12|1,"
        )
        with TemporaryDirectory() as directory:
            file = Path(directory) / "sample"
            file.write_text(text)
            rewards = list(parse(file, {"10", "12"}))
        self.assertEqual([r[:3] for r in rewards], [(1, "一", "10"), (3, "三", "12")])

    def test_audit_normalization(self):
        self.assertEqual(normalize_skill("確率、 +６０％"), normalize_skill("確率+60%"))
        self.assertNotEqual(normalize_skill("確率50%"), normalize_skill("確率60%"))
        with self.assertRaises(ValueError):
            slots([("1", "30", "11"), ("1", "30", "12")])
