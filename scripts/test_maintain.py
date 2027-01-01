import hashlib
import json
import os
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
        self.checkpoint = self.root / m.CACHE / "public.json"
        env = patch.dict(os.environ, BWIKI_SESSDATA="")
        env.start()
        self.addCleanup(env.stop)
        self.stage = self.root / "stage"
        (self.root / m.LOG).mkdir(parents=True)
        (self.root / m.LOG / "verified_through.txt").write_text("0")
        data = self.root / m.DATA
        data.mkdir(parents=True)
        for name in ["character.csv", "characteristics_normal.csv"]:
            shutil.copy(m.ROOT / m.DATA / name, data)
        for name in ["character_card.csv", *m.TRAITS]:
            src = m.ROOT / m.DATA / name
            (data / name).write_bytes(src.read_bytes().splitlines(keepends=True)[0])
        self.card = {
            "编号": 1, "稀有度": "SR", "所属角色": "Oz", "所属角色国别": "中央",
            "名": "彼が眠っている理由", "属性": "绿", "获取方式": "普通卡池",
            "持有特性基础": "安らぎ/元気/我慢/広大", "持有特性成长": "安定/知性//古風/幸運",
            "技能1类型": "属性", "技能1编号": "1",
            "技能2类型": "特性", "技能2编号": "2",
        }

    def row(self, n=1, stamp="123", **changes):
        card = dict(self.card, 编号=n, **changes)
        return {**{"卡牌" + k: [v] for k, v in card.items()}, m.MODIFIED: [{"timestamp": stamp}]}

    def test_independent_id_and_version_check(self):
        row = self.row()
        client = Mock()
        client.ask.return_value = [row]
        client.ask_pages.return_value = [[row]]
        versions = m.source_versions(client)
        actual = m.fetch_cards(client, versions, self.root)[1]
        self.assertEqual(actual, self.card)
        self.assertFalse(any("效果LV" in k or "实装活动" in k for k in client.ask_pages.call_args.args[0]))
        self.assertEqual(client.ask.call_args.kwargs["page_size"], 500)
        self.assertEqual(client.ask_pages.call_args.kwargs["page_size"], 80)
        for invalid in ([], [self.row(2)], [row, row], [self.row(stamp=None)],
                        [self.row(stamp="0")], [dict(row, 修改日期=[])]):
            client.ask.return_value = invalid
            with self.assertRaises(ValueError):
                m.source_versions(client)
        for invalid in ([], [[self.row(stamp="456")]], [[self.row(名="変更")]], [[row, row]]):
            client.ask_pages.return_value = invalid
            with self.assertRaises(m.SourceChanged):
                m.fetch_cards(client, versions, self.root)

    def test_low_rarities_ignore_attributes_and_both_skill_slots(self):
        rows = [self.row(i, 稀有度=r) for i, r in enumerate(["N", "R", "SR"], 1)]
        for row in rows[:2]:
            row["卡牌属性"] = ["红", "绿"]
            row["卡牌技能1类型"] = ["Unknown"]
            row.pop("卡牌技能2编号")
        client = Mock()
        client.ask.return_value = rows
        client.ask_pages.return_value = [rows]
        fetched = m.fetch_cards(client, m.source_versions(client), self.root)
        index = m.build_tables(self.root, self.stage, fetched)
        self.assertEqual(list(index), [3])
        rows = m.read_csv(self.stage / m.DATA / "character_card.csv")
        for row in rows[:2]:
            self.assertEqual([row[k] for k in ("attribute", "skill_1", "skill_2")], ["", "", ""])
            self.assertEqual(row["permanent"], "1")
        self.assertEqual(index[3]["skills"], ["属性-1", "特性-2"])

    def test_resume_reuses_only_whole_verified_pages(self):
        first, second, third = self.row(), self.row(2), self.row(3)
        first["extra"] = ["not a card field"]
        client = Mock()
        client.ask.return_value = [first, second, third]

        def interrupted():
            yield [first]
            raise KeyboardInterrupt

        client.ask_pages.return_value = interrupted()
        with self.assertRaises(KeyboardInterrupt):
            m.update(self.root, client)
        saved = self.checkpoint.read_bytes()
        self.assertNotIn(b"not a card field", saved)
        self.assertEqual(len(json.loads(saved)["cards"]), 1)
        for bad in (dict(third, 卡牌属性=["白", "红"]), self.row(3, 持有特性成长="安定"),
                    self.row(3, 技能2编号="9"), self.row(3, 获取方式="  ")):
            client.ask_pages.return_value = [[second, bad]]
            with self.assertRaises(ValueError):
                m.update(self.root, client)
            self.assertEqual(client.ask_pages.call_args.kwargs["start"], 1)
            self.assertEqual(self.checkpoint.read_bytes(), saved)

        client.ask_pages.return_value = [[second, third]]
        client.imageinfo.side_effect = m.BWikiError("offline")
        with self.assertRaises(m.BWikiError):
            m.update(self.root, client)
        self.assertEqual(len(json.loads(self.checkpoint.read_bytes())["cards"]), 3)
        self.assertEqual(m.read_csv(self.root / m.DATA / "character_card.csv"), [])
        client.ask_pages.return_value = []
        with patch.object(m, "stage_icons"), patch.object(m, "verify"):
            m.update(self.root, client)
        self.assertEqual(client.ask_pages.call_args.kwargs["start"], 3)
        self.assertFalse(self.checkpoint.exists())
        self.assertEqual(len(m.read_csv(self.root / m.DATA / "character_card.csv")), 3)

    def test_changed_name_revision_or_suffix_and_corrupt_progress_restart(self):
        original = [self.row(), self.row(2)]
        client = Mock()
        client.ask.return_value = original
        client.ask_pages.return_value = [original[:1]]
        with self.assertRaises(m.SourceChanged):
            m.fetch_cards(client, m.source_versions(client), self.root, self.checkpoint)
        saved = self.checkpoint.read_bytes()
        for changed, blob in [
            ([self.row(名="修正"), self.row(2)], saved),
            ([self.row(stamp="124"), self.row(2)], saved),
            ([self.row(), self.row(2, stamp="124")], saved),
            (original + [self.row(3)], saved),
            (original, saved[:50]),
            (original, saved.replace(b'"Oz"', b'"Cain"')),
        ]:
            self.checkpoint.write_bytes(blob)
            client.ask.return_value = changed
            client.ask_pages.return_value = [changed]
            result = m.fetch_cards(client, m.source_versions(client), self.root, self.checkpoint)
            self.assertEqual(client.ask_pages.call_args.kwargs["start"], 0)
            self.assertEqual(result[1]["名"], changed[0]["卡牌名"][0])

    @patch.object(m, "stage_icons")
    @patch.object(m, "verify")
    def test_restart_if_changed_after_fetch_then_stop_if_still_unstable(self, verify, icons):
        a, b, c = [self.row()], [self.row(stamp="456", 名="New")], [self.row(stamp="789")]
        client = Mock()
        client.ask.side_effect = [a, b, b, c]
        client.ask_pages.side_effect = [[a], [b]]
        with self.assertRaises(m.SourceChanged):
            m.update(self.root, client)
        self.assertEqual([call.kwargs["start"] for call in client.ask_pages.call_args_list], [0, 0])
        self.assertFalse(self.checkpoint.exists())
        self.assertEqual(m.read_csv(self.root / m.DATA / "character_card.csv"), [])
        client.ask.side_effect = [a, b, b, b]
        client.ask_pages.side_effect = [[a], [b]]
        m.update(self.root, client)
        rows = m.read_csv(self.root / m.DATA / "character_card.csv")
        self.assertEqual(rows[0]["title"], "【New】オズ")

    @patch.object(m, "stage_icons")
    @patch.object(m, "verify")
    def test_validation_failure_and_dry_run_protect_snapshot_and_keep_caches_separate(self, verify, icons):
        client = Mock()
        client.ask.return_value = [self.row()]
        client.ask_pages.return_value = [[self.row()]]
        verify.side_effect = ValueError("bad snapshot")
        with self.assertRaisesRegex(ValueError, "bad snapshot"):
            m.update(self.root, client)
        previous = self.checkpoint.read_bytes()
        verify.side_effect = None
        m.update(self.root, client, dry_run=True)
        self.assertEqual(client.ask_pages.call_args.kwargs["start"], 0)
        self.assertEqual(self.checkpoint.read_bytes(), previous)
        os.environ["BWIKI_SESSDATA"] = "private-token"
        verify.side_effect = OSError("corrupt PNG")
        with self.assertRaisesRegex(OSError, "corrupt PNG"):
            m.update(self.root, client)
        self.assertEqual(client.ask_pages.call_args.kwargs["start"], 0)
        self.assertEqual(self.checkpoint.read_bytes(), previous)
        self.assertNotIn(b"private-token", (self.root / m.CACHE / "signed-in.json").read_bytes())
        self.assertEqual(m.read_csv(self.root / m.DATA / "character_card.csv"), [])
        self.assertFalse((self.root / m.LOG / "last_card_info_id.txt").exists())

    def test_atomic_checkpoint_preserves_previous_page_on_interruption(self):
        versions = [m.version(self.row(n), n) for n in (1, 2)]
        m.save_checkpoint(self.checkpoint, versions, [self.card])
        previous = self.checkpoint.read_bytes()
        with patch.object(Path, "replace", side_effect=OSError("interrupted")), self.assertRaises(OSError):
            m.save_checkpoint(self.checkpoint, versions, [self.card, dict(self.card, 编号=2)])
        self.assertEqual(self.checkpoint.read_bytes(), previous)
        self.assertEqual(list(self.checkpoint.parent.iterdir()), [self.checkpoint])

    def test_check_never_touches_network_or_pending_import(self):
        self.checkpoint.parent.mkdir()
        self.checkpoint.write_bytes(b"unfinished")
        with patch.object(m, "ROOT", self.root), patch("sys.argv", ["maintain.py", "--check"]), \
                patch.object(m, "Client") as client, patch.object(m, "verify") as verify:
            m.main()
        client.assert_not_called()
        verify.assert_called_once_with(self.root, self.root)
        self.assertEqual(self.checkpoint.read_bytes(), b"unfinished")

    def test_icon_refresh_cli(self):
        for flags, refresh in [([], True), (["--refresh-icons"], True),
                               (["--skip-refresh-icons"], False), (["--dry-run"], True),
                               (["--dry-run", "--skip-refresh-icons"], False)]:
            with self.subTest(flags=flags), patch("sys.argv", ["maintain.py", *flags]), \
                    patch.object(m, "Client") as client, patch.object(m, "update") as update:
                m.main()
                update.assert_called_once_with(m.ROOT, client.return_value,
                                               dry_run="--dry-run" in flags, refresh_icons=refresh)

    def test_snapshot_idempotence_and_removal(self):
        self.assertEqual([m.internal(i) for i in [336, 337, 1643]], [336, 356, 1662])
        cards = {n: dict(self.card, 编号=n, 获取方式=pool) for n, pool in
                 enumerate(["普通卡池", "活动卡池→普通卡池", "活动限定卡池"], 1)}
        index = m.build_tables(self.root, self.stage, cards)
        self.assertEqual(index[1]["tags"], [32, 43])
        self.assertEqual([c["permanent"] for c in index.values()], [True, True, False])
        self.assertFalse((self.stage / m.DATA / "permanent.txt").exists())
        self.assertFalse((self.stage / m.DATA / "card_index.json").exists())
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
        self.assertEqual([c["permanent"] for c in revised.values()], [False, True, False])
        self.assertFalse(revised[1]["permanent"])
        self.assertEqual(revised[1]["title"], index[1]["title"])
        self.assertEqual(revised[1]["tags"], [32, 334])
        with self.assertRaises(ValueError):
            m.build_tables(self.root, self.root / "shrink", {1: self.card})

    def test_missing_marker_never_resets_verification(self):
        (self.root / m.LOG / "verified_through.txt").unlink()
        with self.assertRaises(FileNotFoundError):
            m.build_tables(self.root, self.stage, {1: self.card})

    def test_verified_cards_keep_corrected_slots_but_new_cards_still_sync(self):
        m.build_tables(self.root, self.stage, {1: self.card})
        m.publish(self.root, self.stage, False)
        (self.root / m.LOG / "verified_through.txt").write_text("1")
        edited = dict(self.card, 获取方式="活动报酬", 属性="蓝", 技能1编号="2",
                      持有特性成长="安定/栄誉/古風/幸運")
        index = m.build_tables(self.root, self.root / "again", {1: edited, 2: dict(edited, 编号=2)})
        self.assertEqual(index[1]["tags"], [32, 43])
        self.assertEqual(index[1]["skills"][0], "属性-1")
        self.assertEqual(index[1]["attribute"], "绿")
        self.assertFalse(index[1]["permanent"])
        self.assertEqual(index[2]["tags"], [32, 334])
        self.assertEqual(index[2]["skills"][0], "属性-2")
        self.assertEqual(index[2]["attribute"], "蓝")
        self.assertEqual(m.LEVELS[2], [15, 30, 55, 70])

    def test_new_ssr_and_gold_only_edits_reach_both_sites(self):
        shutil.copytree(m.ROOT / "gold/data", self.root / "gold/data")
        client = Mock()
        client.card_sources.return_value = [(1, """{{卡牌
|卡牌编号=1
|卡牌技能1名称=一
|卡牌技能1效果LV5=説明1
|卡牌技能2名称=二
|卡牌技能2效果LV5=説明2
}}""")]
        for i, (gold, expected) in enumerate([("神聖/正義", ("10", "11")),
                                               ("紅傘/神聖", ("655", "10")),
                                               ("新特性/神聖", ("event:新特性", "10"))]):
            with self.subTest(gold=gold):
                stage = self.root / str(i)
                cards = {1: dict(self.card, 稀有度="SSR", 持有特性基础="古風/我慢/元気/楽観",
                                 持有特性成长="安定/知性/" + gold)}
                classic = m.build_tables(self.root, stage, cards)
                m.stage_skill_text(client, self.root, stage, cards)
                result = m.enrich(m.build_index(stage / m.DATA, self.root / m.DATA / m.DEFINITIONS),
                                      self.root, stage)
                card = result["cards"][1]
                self.assertEqual((card["gold75"], card["gold100"]), expected)
                self.assertEqual(list(map(int, card["tags"])), classic[1]["tags"])
                self.assertEqual(card["skillText"][0], ["説明1", "一"])
                self.assertEqual(result["cardCount"], 1)
                m.publish(self.root, stage, False)
        client.card_sources.return_value = [(1, "|卡牌编号=1")]
        with self.assertRaises(ValueError):
            m.stage_skill_text(client, self.root, stage, cards)

    def test_incomplete_data_does_not_publish(self):
        for i, bad in enumerate([dict(属性=""), dict(持有特性基础="我慢"), dict(所属角色="No"),
                                 dict(技能2类型=None), dict(获取方式=None),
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

    def test_skip_refresh_only_skips_existing_card_icons(self):
        existing, missing, unchanged, skill = list(m.image_paths(3, {}))[:4]
        png = (m.ROOT / missing).read_bytes()
        info = {"size": len(png), "sha1": hashlib.sha1(png).hexdigest()}
        for path in (existing, unchanged, skill):
            (self.root / path).parent.mkdir(parents=True, exist_ok=True)
            (self.root / path).write_bytes(png if path == unchanged else b"old")

        with patch.object(m, "icon_names", return_value={skill.name}):
            for flags, checked, expected in [
                ({}, {existing, missing, unchanged, skill}, {existing, missing, skill}),
                ({"refresh": False}, {missing, skill}, {missing, skill}),
            ]:
                with self.subTest(flags=flags):
                    stage = self.stage / ("skip" if flags else "default")
                    client = Mock()
                    client.imageinfo.side_effect = lambda names: {
                        name: dict(info, url=name) for name in names}
                    client.download.return_value = png
                    m.stage_icons(client, self.root, stage, 3, {}, **flags)
                    requested = client.imageinfo.call_args.args[0]
                    self.assertEqual(set(requested.values()), checked)
                    self.assertEqual({p.relative_to(stage) for p in stage.rglob("*.png")}, expected)
                    self.assertEqual(client.download.call_count, len(expected))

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
        replace = Path.replace

        def interrupt(src, target):
            if src == self.stage / "c" and before:
                raise OSError("interrupted")
            result = replace(src, target)
            if src == self.stage / "c":
                raise KeyboardInterrupt
            return result

        for before in (True, False):
            for name in "abc":
                (self.stage / name).write_text("after")
            error = OSError if before else KeyboardInterrupt
            with patch.object(Path, "replace", interrupt), self.assertRaises(error):
                m.publish(self.root, self.stage, False)
            self.assertEqual((self.root / "a").read_text(), "before")
            self.assertFalse((self.root / "b").exists())
            self.assertFalse((self.root / "c").exists())
