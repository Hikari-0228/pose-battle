"""電腦對手。它和真人玩家走同一條路：只能「比手勢」，不能作弊直接改數值。"""

import random

from .engine import MAX_ENERGY, MAX_RAGE
from .skills import BEATS, SKILLS

COUNTER = {weak: strong for strong, weak in BEATS.items()}

LEVELS = {
    # think：兩次決定之間隔幾秒　guard：看到攻擊時會防禦的機率
    # parry：防禦時抓準完美反擊的機率　counter：用相剋屬性迎擊的機率
    "easy": {"think": (1.3, 2.2), "guard": 0.30, "parry": 0.05, "counter": 0.0},
    "normal": {"think": (0.7, 1.3), "guard": 0.55, "parry": 0.20, "counter": 0.2},
    "hard": {"think": (0.35, 0.75), "guard": 0.80, "parry": 0.42, "counter": 0.4},
}


class ComputerPlayer:
    def __init__(self, level="normal", seed=None):
        self.level = LEVELS[level]
        self.random = random.Random(seed)
        self.gesture = None
        self.hold = 0.0           # 目前的手勢還要維持多久
        self.wait = 0.8           # 多久之後才做下一個決定
        self.plan = {}            # 攻擊編號 -> 距離命中幾秒時舉盾（None 表示不防）

    def decide(self, battle, me, dt):
        """回傳這一刻要比的手勢。"""
        guard = self._guard(battle, me)
        if guard:
            self.gesture, self.hold = "palm", 0.12
            return self.gesture

        self.hold -= dt
        if self.gesture and self.hold > 0:
            return self.gesture
        if self.gesture:
            self.gesture = None
            self.wait = self.random.uniform(*self.level["think"])
            return None
        self.wait -= dt
        if self.wait <= 0:
            self.gesture, self.hold = self._choose(battle, me)
        return self.gesture

    def _guard(self, battle, me):
        for p in battle.projectiles:
            if p.owner == me:
                continue
            if p.id not in self.plan:
                self.plan[p.id] = self._plan_guard()
            start = self.plan[p.id]
            if start is not None and p.eta <= start:
                return True
        return False

    def _plan_guard(self):
        if self.random.random() > self.level["guard"]:
            return None
        if self.random.random() < self.level["parry"]:
            return self.random.uniform(0.15, 0.35)
        return self.random.uniform(0.55, 0.8)

    def _choose(self, battle, me):
        """依照優先順序決定手勢，回傳（手勢, 維持秒數）。"""
        fighter = battle.fighters[me]
        roll = self.random.random

        if fighter.rage >= MAX_RAGE and roll() < 0.8:
            return SKILLS["ultimate"].gesture, 0.5
        if fighter.hp < 45 and self._ready(fighter, "heal") and roll() < 0.6:
            return SKILLS["heal"].gesture, 0.4

        incoming = [p.skill.id for p in battle.projectiles if p.owner != me]
        for skill_id in incoming:
            answer = COUNTER.get(skill_id)
            if answer and self._ready(fighter, answer) and roll() < self.level["counter"]:
                return SKILLS[answer].gesture, 0.3

        attacks = [s for s in ("thunder", "fire", "ice", "shadow") if self._ready(fighter, s)]
        if not attacks or (fighter.energy < MAX_ENERGY * 0.4 and roll() < 0.5):
            return SKILLS["charge"].gesture, self.random.uniform(0.7, 1.4)
        return SKILLS[self.random.choice(attacks)].gesture, 0.4

    @staticmethod
    def _ready(fighter, skill_id):
        return fighter.cooldowns[skill_id] == 0 and fighter.energy >= SKILLS[skill_id].cost
