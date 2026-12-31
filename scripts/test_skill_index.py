import unittest

if __package__:
    from .skill_index import build_skill_index, icon_names, parse_effect, skill_icon_name
else:
    from skill_index import build_skill_index, icon_names, parse_effect, skill_icon_name


def sample(**changes):
    return {
        "稀有度": "SR", "属性": "白",
        "技能1类型": "属性", "技能1编号": "3",
        "技能1效果LV5": "パート開始時、一定の確率でメインキャラのハッピーが+15",
        "技能2类型": "成功率", "技能2编号": 1,
        "技能2效果LV5": "一緒に交流すると、8%の確率で成功を大成功にする",
        **changes,
    }


class SkillIndexTests(unittest.TestCase):
    def test_display_ids_and_same_class_for_different_magnitudes(self):
        cards = {
            71: sample(),
            337: sample(稀有度="SSR", 技能1效果LV5="パート開始時、一定の確率でメインキャラのハッピーが+50"),
            1: {"稀有度": "N"},
            2: {"稀有度": "R"},
        }
        index = build_skill_index(cards)
        self.assertEqual(list(index), [71, 337])
        for card_id, value in ((71, 15), (337, 50)):
            first, second = index[card_id]["skills"]
            self.assertEqual(first["key"], "属性-3")
            self.assertEqual(first["effect"], {"kind": "属性-3", "value": value, "target": "白"})
            self.assertNotIn("unverified", first)
            self.assertEqual(second["effect"], {"kind": "成功率-1", "chance": 8})

    def test_previews_do_not_depend_on_current_cards(self):
        self.assertEqual(icon_names({}), {
            "Card_白.png", "Card_红.png", "Card_绿.png", "Card_蓝.png", "Card_紫.png",
            "体力-1.png", "体力-2.png", "体力-4.png",
            "属性-1-白.png", "属性-2.png", "属性-3-白.png",
            "特性-1-白.png", "特性-2.png", "特性-3.png", "特性-4.png",
            "休息-1.png", "交流效果-1-白.png", "交流效果-2-白.png", "交流效果-3.png",
            "事件发生率.png", "成功率-1.png", "成功率-2.png",
        })

    def test_effect_parameters(self):
        cases = [
            ("毎ターンのスタミナ回復量が+10", "体力-1", {"value": 10}),
            ("ターン終了時、一定の確率でメインキャラのスタミナ+50", "体力-2", {"value": 50}),
            ("ターン開始時、一定の確率でメインキャラのスタミナ+30", "体力-2", {"value": 30}),
            ("3人以上で交流すると確率でスタミナが回復。交流人数が多いほど確率と回復量が上がる",
             "体力-4", {"people": 3}),
            ("一定の確率で、リラックスの獲得時に+70％のボーナスがつく", "属性-1",
             {"value": 70, "target": "绿"}),
            ("一定の確率で、全パラメータの獲得時に+50%のボーナスがつく", "属性-2", {"value": 50}),
            ("パート開始時、２０％の確率でレアリティ4以下の青の特性が手に入る", "特性-1",
             {"chance": 20, "rarity": 4, "target": "蓝"}),
            ("一緒に交流すると、20%の確率で参加したパートナーキャラからの特性付与率+6%",
             "特性-2", {"chance": 20, "value": 6}),
            ("体調が良好の時、30%の確率で交流に参加したパートナーキャラからの特性付与率+7%",
             "特性-3", {"chance": 30, "value": 7}),
            ("体調が絶好調の時、50%の確率で交流に参加したパートナーキャラからの特性付与率+12%",
             "特性-4", {"chance": 50, "value": 12}),
            ("休むの大成功率+70％", "休息-1", {"value": 70}),
            ("一定の確率で、休むの大成功率+40%", "休息-1", {"value": 40, "conditional": True}),
            ("一緒に交流すると、一定の確率でパッション交流の効果+40%", "交流效果-1",
             {"value": 40, "target": "红"}),
            ("一定の確率で、交流タイププライドの効果+60%", "交流效果-2", {"value": 60, "target": "紫"}),
            ("一緒に交流すると、一定の確率で全パラメータ交流の効果+40%", "交流效果-3", {"value": 40}),
            ("一定の確率で、3ターンの間キャラエピソード発生率が+60％", "事件发生率-1",
             {"turns": 3, "value": 60}),
            ("一定の確率で、2ターン間のスポットエピソード発生率が+45%", "事件发生率-2",
             {"turns": 2, "value": 45}),
            ("一定の確率で、3ターン間の全体エピソード発生率が＋60％", "事件发生率-3",
             {"turns": 3, "value": 60}),
            ("一緒に交流すると、ハプニング率-15", "成功率-2", {"value": 15}),
            ("一緒に交流すると、一定の確率でハプニング率-10", "成功率-2", {"value": 10, "conditional": True}),
        ]
        for raw, kind, params in cases:
            with self.subTest(kind=kind):
                self.assertEqual(parse_effect(raw), {"kind": kind, **params})

    def test_turn_start_example_preserves_hidden_source_and_accepts_future_corrections(self):
        for timing in ("終了", "開始"):
            raw = f"ターン{timing}時、一定の確率でメインキャラのスタミナ+30"
            card = sample(技能2类型="体力", 技能2编号="2", 技能2效果LV5=raw)
            skill = build_skill_index({28: card})[28]["skills"][1]
            self.assertEqual(skill["raw"], raw)
            self.assertEqual(skill.get("example", raw), "ターン開始時、一定の確率でメインキャラのスタミナ+30")
            self.assertEqual("example" in skill, timing == "終了")
            self.assertNotIn("unverified", skill)

    def test_pending_episode_review_only_excludes_one_example(self):
        card = sample(技能1类型="事件发生率", 技能1编号="2",
                      技能1效果LV5="一定の確率で、2ターン間のスポットエピソード発生率が+45%")
        index = build_skill_index({1466: card, 11: card})
        first, second = index[1466]["skills"]
        self.assertEqual(first["key"], "事件发生率-2")
        self.assertTrue(first["unverified"])
        self.assertNotIn("unverified", second)
        self.assertNotIn("unverified", index[11]["skills"][0])

    def test_unverified_keeps_wiki_key_and_original_description(self):
        raw = "一定の確率で、3ターンの間キャラエピソード発生率が+60％"
        first = build_skill_index({
            1101: sample(技能1类型="事件发生率", 技能1编号="2", 技能1效果LV5=raw),
        })[1101]["skills"][0]
        self.assertTrue(first["unverified"])
        self.assertEqual(first["key"], "事件发生率-2")
        self.assertEqual(first["raw"], raw)
        self.assertEqual(first["effect"]["kind"], "事件发生率-1")
        self.assertEqual(first["icon"], "事件发生率.png")
        cross_color = build_skill_index({909: sample(属性="紫")})[909]["skills"][0]
        self.assertTrue(cross_color["unverified"])
        self.assertEqual(cross_color["effect"]["target"], "白")

    def test_unknown_skills_do_not_invent_effects_or_icon_filenames(self):
        raw = "休むの大成功率+70% 追加効果あり"
        index = build_skill_index({71: sample(技能1类型="新分类", 技能1效果LV5=raw)})
        skill = index[71]["skills"][0]
        self.assertTrue(skill["unverified"])
        self.assertEqual(skill["raw"], raw)
        self.assertEqual(skill["effect"], {"kind": "unknown"})
        self.assertIsNone(skill["icon"])
        self.assertNotIn(None, icon_names(index))
        self.assertIsNone(skill_icon_name("属性-3", "不明"))

    def test_reject_incomplete_slots(self):
        for key in ("属性", "技能1类型", "技能1编号", "技能1效果LV5",
                    "技能2类型", "技能2编号", "技能2效果LV5"):
            with self.subTest(key=key), self.assertRaisesRegex(ValueError, "Card 101"):
                build_skill_index({101: sample(**{key: "  "})})


if __name__ == "__main__":
    unittest.main()
