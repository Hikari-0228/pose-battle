"""所有技能的數值都集中在這裡，想調整平衡只要改這個檔案。"""

from dataclasses import dataclass


@dataclass(frozen=True)
class Skill:
    id: str
    name: str
    kanji: str
    gesture: str
    color: str
    hint: str
    cost: float = 0        # 消耗靈力
    damage: float = 0
    travel: float = 0      # 飛到對手身上要幾秒，也就是對手能反應的時間
    cooldown: float = 0
    pierce: float = 0      # 無視護盾的比例，0.5 代表一半傷害會穿過去


SKILLS = {
    s.id: s
    for s in (
        Skill("thunder", "雷霆一閃", "雷", "one", "#ffe14d", "最快的攻擊",
              cost=15, damage=8, travel=0.5, cooldown=0.9),
        Skill("fire", "炎龍雙牙", "炎", "two", "#ff6a2b", "命中後持續燃燒",
              cost=25, damage=11, travel=0.95, cooldown=1.6),
        Skill("ice", "冰晶三叉", "冰", "three", "#6fe3ff", "讓對手變慢",
              cost=22, damage=9, travel=0.85, cooldown=1.8),
        Skill("shadow", "影狼噬魂", "影", "horns", "#b05cff", "一半傷害穿透護盾",
              cost=35, damage=15, travel=1.15, cooldown=2.6, pierce=0.5),
        Skill("heal", "生命綻放", "癒", "thumb", "#6dff9c", "恢復體力",
              cost=40, damage=0, cooldown=5.0),
        Skill("ultimate", "星河隕滅", "滅", "call", "#ff5fb0", "奧義集滿才能發動",
              damage=32, travel=1.7, cooldown=1.0, pierce=0.35),
        Skill("shield", "聖光護盾", "盾", "palm", "#ffd98a", "持續舉著就會防禦"),
        Skill("charge", "聚氣", "氣", "fist", "#ffffff", "快速恢復靈力"),
    )
}

GESTURE_TO_SKILL = {s.gesture: s.id for s in SKILLS.values()}

# 屬性相剋：左邊剋右邊。兩招在空中相遇時會用到。
BEATS = {"fire": "ice", "ice": "thunder", "thunder": "shadow", "shadow": "fire"}
