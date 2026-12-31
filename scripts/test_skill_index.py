import unittest

from skill_index import SKILLS, icon_names, skill_icon_name, wiki_skills


class SkillIndexTests(unittest.TestCase):
    def setUp(self):
        self.card = {
            "稀有度": "SR", "属性": "绿",
            "技能1类型": "属性", "技能1编号": "3",
            "技能2类型": "成功率", "技能2编号": 1,
        }

    def test_keys_are_independent_of_rarity_level_and_hidden_descriptions(self):
        for rarity in ["SR", "SSR"]:
            for raw in [None, "", "休むの大成功率+50％", "Unrecognized text"]:
                card = dict(self.card, 稀有度=rarity, 技能1效果LV5=raw)
                self.assertEqual(wiki_skills(71, card), ("绿", "属性-3", "成功率-1"))

    def test_low_rarities_need_no_skill_fields(self):
        for rarity in ["N", "R"]:
            self.assertEqual(wiki_skills(1, {"稀有度": rarity}), ("", "", ""))

    def test_invalid_skills_stop_sync_before_publication(self):
        for field in ("属性", "技能1类型", "技能1编号", "技能2类型", "技能2编号"):
            for bad in [None, "", "   ", "新分类", "99"]:
                with self.subTest(field=field, bad=bad), self.assertRaisesRegex(ValueError, "Card 101"):
                    wiki_skills(101, dict(self.card, **{field: bad}))
        with self.assertRaises(ValueError):
            wiki_skills(101, dict(self.card, 技能1类型="体力", 技能1编号="3"))

    def test_image_rules_match_the_wiki(self):
        self.assertEqual(len(SKILLS), 19)
        for key in ("属性-1", "属性-3", "特性-1", "交流效果-1", "交流效果-2"):
            self.assertEqual(skill_icon_name(key, "绿"), key + "-绿.png")
        for i in range(1, 4):
            self.assertEqual(skill_icon_name(f"事件发生率-{i}", "紫"), "事件发生率.png")
        self.assertEqual(skill_icon_name("成功率-1", "蓝"), "成功率-1.png")
        for key, attribute in [("未知-1", "绿"), ("属性-1", "未知")]:
            with self.assertRaises(ValueError):
                skill_icon_name(key, attribute)

    def test_previews_do_not_depend_on_current_cards(self):
        self.assertEqual(icon_names({}), {
            "Card_白.png", "Card_红.png", "Card_绿.png", "Card_蓝.png", "Card_紫.png",
            "体力-1.png", "体力-2.png", "体力-4.png",
            "属性-1-白.png", "属性-2.png", "属性-3-白.png",
            "特性-1-白.png", "特性-2.png", "特性-3.png", "特性-4.png",
            "休息-1.png", "交流效果-1-白.png", "交流效果-2-白.png", "交流效果-3.png",
            "事件发生率.png", "成功率-1.png", "成功率-2.png",
        })
