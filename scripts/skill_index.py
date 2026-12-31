"""Prepare BWiki skill metadata for the static card index."""

import re
import unicodedata


ATTRIBUTES = ("白", "红", "绿", "蓝", "紫")
_STAT_COLORS = dict(zip(("ハッピー", "パッション", "リラックス", "クール", "プライド"), ATTRIBUTES))
_COLORS = {**_STAT_COLORS, **dict(zip("白赤緑青紫", ATTRIBUTES))}
_STAT = "(?P<target>" + "|".join(_STAT_COLORS) + ")"
_CHANCE = r"(?P<chance>[0-9]+)%の確率で"
_BONUS = r"\+(?P<value>[0-9]+)%"
_EPISODE = r"一定の確率で、(?P<turns>[0-9]+)ターン(?:の間|間)の?"

# Match whole descriptions. Unknown wording must not silently turn into a
# different effect. The Wiki's type/number remains the key used for scoring.
_EFFECTS = {
    "体力-1": r"毎ターンのスタミナ回復量が\+(?P<value>[0-9]+)",
    "体力-2": r"ターン(?:開始|終了)時、一定の確率でメインキャラのスタミナ\+(?P<value>[0-9]+)",
    "体力-4": r"(?P<people>[0-9]+)人以上で交流すると確率でスタミナが回復。交流人数が多いほど確率と回復量が上がる",
    "属性-1": "一定の確率で、" + _STAT + "(?:の獲得時に|獲得時の)" + _BONUS + "のボーナスがつく",
    "属性-2": "一定の確率で、全パラメータの獲得時に" + _BONUS + "のボーナスがつく",
    "属性-3": "パート開始時、一定の確率でメインキャラの" + _STAT + r"が\+(?P<value>[0-9]+)",
    "特性-1": "パート開始時、" + _CHANCE + r"レアリティ(?P<rarity>[0-9]+)以下の(?P<target>[白赤緑青紫])の特性が手に入る",
    "特性-2": "一緒に交流すると、" + _CHANCE + "参加したパートナーキャラからの特性付与率" + _BONUS,
    "特性-3": "体調が良好の時、" + _CHANCE + "交流に参加したパートナーキャラからの特性付与率" + _BONUS,
    "特性-4": "体調が絶好調の時、" + _CHANCE + "交流に参加したパートナーキャラからの特性付与率" + _BONUS,
    "休息-1": "(?P<conditional>一定の確率で、)?休むの大成功率" + _BONUS,
    "交流效果-1": "一緒に交流すると、一定の確率で" + _STAT + "(?:交流の効果|の交流効果)" + _BONUS,
    "交流效果-2": "一定の確率で、交流タイプ" + _STAT + "の効果" + _BONUS,
    "交流效果-3": "一緒に交流すると、一定の確率で全パラメータ交流の効果" + _BONUS,
    "事件发生率-1": _EPISODE + "キャラエピソード発生率が" + _BONUS,
    "事件发生率-2": _EPISODE + "スポットエピソード発生率が" + _BONUS,
    "事件发生率-3": _EPISODE + "全体エピソード発生率が" + _BONUS,
    "成功率-1": "一緒に交流すると、" + _CHANCE + "成功を大成功にする",
    "成功率-2": r"一緒に交流すると、(?P<conditional>一定の確率で)?ハプニング率-(?P<value>[0-9]+)",
}
_COLORED_ICONS = {"属性-1", "属性-3", "特性-1", "交流效果-1", "交流效果-2"}


def parse_effect(raw: str) -> dict:
    """Extract localized template parameters from a Japanese Lv.5 description."""
    text = "".join(unicodedata.normalize("NFKC", raw).split())
    for kind, pattern in _EFFECTS.items():
        match = re.fullmatch(pattern, text)
        if not match:
            continue
        effect = {"kind": kind}
        for name, value in match.groupdict().items():
            if name == "target":
                effect[name] = _COLORS[value]
            elif name == "conditional":
                if value:
                    effect[name] = True
            else:
                effect[name] = int(value)
        return effect
    return {"kind": "unknown"}


def skill_icon_name(key: str, attribute: str) -> str | None:
    """Return a known Wiki filename, never an arbitrary name from a printout."""
    if key not in _EFFECTS or attribute not in ATTRIBUTES:
        return None
    if key.startswith("事件发生率-"):
        return "事件发生率.png"
    if key in _COLORED_ICONS:
        return f"{key}-{attribute}.png"
    return f"{key}.png"


def icon_names(index: dict) -> set[str]:
    """Include the filter previews even when no current card uses that variant."""
    icons = {f"Card_{color}.png" for color in ATTRIBUTES}
    icons.update(skill_icon_name(key, "白") for key in _EFFECTS)
    icons.update(skill["icon"] for card in index.values() for skill in card["skills"] if skill["icon"])
    return icons


def _skill(card_id: int, card: dict, slot: int, attribute: str) -> dict:
    prefix = f"技能{slot}"
    kind = card.get(prefix + "类型")
    number = str(card.get(prefix + "编号", "")).strip()
    raw = card.get(prefix + "效果LV5")
    if not isinstance(kind, str) or not kind.strip() or not re.fullmatch("[0-9]+", number):
        raise ValueError(f"Card {card_id} {prefix} 类型或编号缺失或格式错误")
    if not isinstance(raw, str) or not raw.strip():
        raise ValueError(f"Card {card_id} {prefix} 缺少 LV5 效果")

    return skill_record(f"{kind.strip()}-{number}", raw, attribute, card_id, slot)


def skill_record(key: str, raw: str, attribute: str, card_id: int, slot: int) -> dict:
    """Derive effect, icon and review flag from the stored Wiki fields."""
    effect = parse_effect(raw)
    icon = skill_icon_name(key, attribute)
    skill = {"key": key, "icon": icon, "raw": raw, "effect": effect}
    # The Widget's type and number identify the skill. Some hidden Japanese
    # fields still use the old turn-end wording. Preserve them for comparison.
    if key == effect["kind"] == "体力-2" and "ターン終了時" in raw:
        skill["example"] = raw.replace("ターン終了時", "ターン開始時", 1)
    # Keep the two sources distinguishable even when Wiki metadata conflicts.
    if (not icon or effect["kind"] != key or effect.get("target", attribute) != attribute
            or (card_id, slot) == (1466, 1)):  # Pending in-game confirmation of the episode type.
        skill["unverified"] = True
    return skill


def build_skill_index(cards: dict[int, dict]) -> dict[int, dict]:
    """Index the two skill slots for each playable card by its public Wiki ID."""
    index = {}
    for card_id, card in sorted(cards.items()):
        if card["稀有度"] not in ("SR", "SSR"):
            continue
        attribute = card.get("属性")
        if attribute not in ATTRIBUTES:
            raise ValueError(f"Card {card_id} 属性缺失或未知")
        index[card_id] = {
            "attribute": attribute,
            "skills": [_skill(card_id, card, slot, attribute) for slot in (1, 2)],
        }
    return index
