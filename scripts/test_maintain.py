import shutil
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

import maintain as m


class SnapshotTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.stage = self.root / "stage"
        data = self.root / m.DATA
        data.mkdir(parents=True)
        for name in ["character.csv", "characteristics_normal.csv"]:
            shutil.copy(m.ROOT / m.DATA / name, data)
        for name in ["character_card.csv", *m.TRAITS]:
            src = m.ROOT / m.DATA / name
            (data / name).write_bytes(src.read_bytes().splitlines(keepends=True)[0])
        self.card = {
            "编号": 1, "稀有度": "SR", "所属角色": "Oz", "所属角色国别": "中央",
            "名": "彼が眠っている理由", "属性": "绿", "获取方式": "普通卡池", "实装活动": "初始",
            "持有特性基础": "安らぎ/元気/我慢/広大", "持有特性成长": "安定/知性//古風/幸運",
            "技能1类型": "属性", "技能1编号": "1",
            "技能1效果LV5": "一定の確率で、リラックスの獲得時に+50%のボーナスがつく",
            "技能2类型": "特性", "技能2编号": "2",
            "技能2效果LV5": "一緒に交流すると、15%の確率で参加したパートナーキャラからの特性付与率+5%",
        }

    def test_independent_id_check(self):
        row = {"卡牌" + k: [v] for k, v in self.card.items()}
        client = Mock()
        client.ask.side_effect = [[row], [{"卡牌编号": [1]}]]
        self.assertIsNone(m.fetch_cards(client)[1]["实装活动顺序编号"])
        self.assertEqual([c.kwargs["page_size"] for c in client.ask.call_args_list], [80, 500])
        for raw, ids in [([row], []), ([row], [{"卡牌编号": [2]}]), ([row, row], [row, row]),
                         ([dict(row, 卡牌属性=["白", "红"])], [row])]:
            client.ask.side_effect = [raw, ids]
            with self.assertRaises(ValueError):
                m.fetch_cards(client)

    def test_snapshot_idempotence_and_removal(self):
        self.assertEqual([m.internal(i) for i in [336, 337, 1643]], [336, 356, 1662])
        cards = {n: dict(self.card, 编号=n, 获取方式=pool) for n, pool in
                 enumerate(["普通卡池", "活动卡池→普通卡池", "活动限定卡池"], 1)}
        index = m.build_tables(self.root, self.stage, cards)
        self.assertEqual(index[1]["tags"], [32, 43])
        self.assertEqual((self.stage / m.DATA / "permanent.txt").read_text(), "1,2")
        m.publish(self.root, self.stage, True)
        self.assertFalse((self.root / m.DATA / "card_index.json").exists())
        m.publish(self.root, self.stage, False)
        repeat = self.root / "repeat"
        m.build_tables(self.root, repeat, cards)
        for path in repeat.rglob("*"):
            if path.is_file():
                self.assertEqual(path.read_bytes(), (self.root / path.relative_to(repeat)).read_bytes())
        cards[1].update(获取方式="活动报酬", 名="Conflict", 持有特性成长="安定/栄誉/古風/幸運")
        changed = self.root / "changed"
        revised = m.build_tables(self.root, changed, cards)
        self.assertEqual((changed / m.DATA / "permanent.txt").read_text(), "2")
        self.assertFalse(revised[1]["permanent"])
        self.assertEqual(revised[1]["title"], index[1]["title"])
        self.assertEqual(revised[1]["tags"], [32, 334])
        with self.assertRaises(ValueError):
            m.build_tables(self.root, self.root / "shrink", {1: self.card})

    def test_incomplete_data_does_not_publish(self):
        for i, bad in enumerate([dict(属性=""), dict(持有特性基础="我慢"), dict(所属角色="No"),
                                 dict(技能2效果LV5=None), dict(获取方式=None),
                                 dict(持有特性成长="安定/正直/古風/幸運")]):
            with self.assertRaises(ValueError):
                m.build_tables(self.root, self.root / str(i), {1: dict(self.card, **bad)})
        self.assertEqual(m.read_csv(self.root / m.DATA / "character_card.csv"), [])

    def test_offline_check_and_corrupt_image(self):
        index = m.build_tables(self.root, self.stage, {1: self.card})
        for relative in m.image_paths(1, index):
            (self.stage / relative).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy(m.ROOT / relative, self.stage / relative)
        shutil.copytree(m.ROOT / m.IMAGES / "characteristics", self.root / m.IMAGES / "characteristics")
        m.verify(self.root, self.stage)
        (self.stage / relative).write_bytes(b"not a png")
        with self.assertRaises(OSError):
            m.verify(self.root, self.stage)

    def test_image_mismatch(self):
        client = Mock()
        client.imageinfo.side_effect = lambda names: {
            n: {"url": "mock", "size": 2, "sha1": "wrong"} for n in names}
        client.download.return_value = b"ok"
        with self.assertRaisesRegex(ValueError, "hash mismatch"):
            m.stage_icons(client, self.root, self.stage, 1, {})
        self.assertFalse((self.root / m.IMAGES).exists())

    def test_rollback(self):
        self.stage.mkdir()
        (self.root / "a").write_text("before")
        for name in "abc":
            (self.stage / name).write_text("after")
        replace = Path.replace

        def interrupt(src, target):
            if src == self.stage / "c":
                raise OSError("interrupted")
            return replace(src, target)

        with patch.object(Path, "replace", interrupt), self.assertRaises(OSError):
            m.publish(self.root, self.stage, False)
        self.assertEqual((self.root / "a").read_text(), "before")
        self.assertFalse((self.root / "b").exists())
