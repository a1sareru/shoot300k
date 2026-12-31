"""BWiki skill identifiers and image rules shared by sync and offline builds."""

ATTRIBUTES = ("白", "红", "绿", "蓝", "紫")
SKILLS = frozenset("""
    体力-1 体力-2 体力-4 属性-1 属性-2 属性-3 特性-1 特性-2 特性-3 特性-4 休息-1
    交流效果-1 交流效果-2 交流效果-3 事件发生率-1 事件发生率-2 事件发生率-3 成功率-1 成功率-2
""".split())
_COLORED_ICONS = {"属性-1", "属性-3", "特性-1", "交流效果-1", "交流效果-2"}


def validate_skills(card_id, attribute, skills):
    if attribute not in ATTRIBUTES:
        raise ValueError(f"Card {card_id}: invalid attribute {attribute!r}")
    for slot, key in enumerate(skills, 1):
        if key not in SKILLS:
            raise ValueError(f"Card {card_id}: missing or unknown skill {slot}: {key!r}")


def wiki_skills(card_id, card):
    """Use the template's type and number, independent of free-text descriptions."""
    if card["稀有度"] not in ("SR", "SSR"):
        return "", "", ""
    attribute = card.get("属性")
    skills = []
    for slot in (1, 2):
        kind = str(card.get(f"技能{slot}类型") or "").strip()
        number = str(card.get(f"技能{slot}编号") or "").strip()
        skills.append(f"{kind}-{number}")
    validate_skills(card_id, attribute, skills)
    return attribute, *skills


def skill_icon_name(key, attribute):
    if key not in SKILLS or attribute not in ATTRIBUTES:
        raise ValueError(f"Invalid skill icon: {key!r}, {attribute!r}")
    if key.startswith("事件发生率-"):
        return "事件发生率.png"
    if key in _COLORED_ICONS:
        return f"{key}-{attribute}.png"
    return f"{key}.png"


def icon_names(cards):
    """Include white filter previews even if no card uses that variant."""
    icons = {f"Card_{color}.png" for color in ATTRIBUTES}
    icons.update(skill_icon_name(key, "白") for key in SKILLS)
    for card in cards.values():
        icons.update(skill_icon_name(key, card["attribute"]) for key in card["skills"])
    return icons
