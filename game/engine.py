"""對戰規則。

引擎不知道畫面長怎樣，也不知道有沒有鏡頭。它只做一件事：
    收到「雙方現在的手勢」和「過了幾秒」 -> 算出新的狀態，並回報發生了哪些事件。
畫面收到事件後，才決定要播什麼特效。
"""

from .skills import BEATS, GESTURE_TO_SKILL, SKILLS

MAX_HP = 100
MAX_ENERGY = 100
MAX_RAGE = 100
ROUND_TIME = 75
WINS_NEEDED = 2

ENERGY_REGEN = 7          # 每秒自然恢復
CHARGE_REGEN = 34         # 每秒聚氣恢復
SHIELD_DRAIN = 13         # 每秒舉盾消耗
SHIELD_BLOCK = 0.85       # 護盾擋掉的比例
PARRY_WINDOW = 0.45       # 舉盾後幾秒內被打到算「完美反擊」
SHIELD_BREAK_TIME = 1.6
BURN_TIME, BURN_DAMAGE = 3.0, 1.5
SLOW_TIME, SLOW_FACTOR = 3.0, 0.5
HEAL_AMOUNT = 16
COMBO_TIME = 3.5


class Fighter:
    def __init__(self):
        self.wins = 0
        self.reset()

    def reset(self):
        self.hp = MAX_HP
        self.energy = 50.0
        self.rage = 0.0
        self.cooldowns = {skill_id: 0.0 for skill_id in SKILLS}
        self.gesture = None
        self.used = False         # 這次比出的手勢是否已經放過招
        self.shielding = False
        self.shield_time = 0.0
        self.broken = 0.0
        self.burn = 0.0
        self.slow = 0.0
        self.combo = 0
        self.combo_time = 0.0

    @property
    def charging(self):
        return self.gesture == "fist"

    def add_rage(self, amount):
        self.rage = min(MAX_RAGE, self.rage + amount)

    def snapshot(self):
        return {
            "hp": round(self.hp, 2), "energy": round(self.energy, 2),
            "rage": round(self.rage, 2), "wins": self.wins,
            "gesture": self.gesture, "shield": self.shielding,
            "charging": self.charging, "broken": self.broken > 0,
            "burn": self.burn > 0, "slow": self.slow > 0, "combo": self.combo,
            "cooldowns": {k: round(v, 2) for k, v in self.cooldowns.items() if v > 0},
        }


class Projectile:
    def __init__(self, number, owner, skill, power=1.0, reflected=False):
        self.id = number
        self.owner = owner
        self.skill = skill
        self.power = power
        self.reflected = reflected
        self.progress = 0.0       # 0 剛出手，1 抵達對手

    @property
    def eta(self):
        """還要幾秒會打到。"""
        return (1 - self.progress) * self.skill.travel


class Battle:
    """一場三戰兩勝的對戰。practice=True 時不計時，體力也會自動補滿。"""

    INTRO, FIGHT, ROUND_END, MATCH_END = "intro", "fight", "round_end", "match_end"

    def __init__(self, practice=False):
        self.practice = practice
        self.fighters = [Fighter(), Fighter()]
        self.round = 1
        self.winner = None
        self._next_id = 0
        self.events = []
        self._start_round()

    # --- 外部使用的兩個方法 ---

    def step(self, dt, gestures):
        """前進 dt 秒。gestures 是 [玩家一手勢, 玩家二手勢]，回傳這段時間的事件。"""
        self.phase_time += dt
        if self.phase == self.INTRO and self.phase_time >= 3.4:
            self._set_phase(self.FIGHT)
            self._emit("fight")
        elif self.phase == self.ROUND_END and self.phase_time >= 3.6:
            if max(f.wins for f in self.fighters) >= WINS_NEEDED:
                self._set_phase(self.MATCH_END)
                self._emit("match_end", winner=self._match_winner())
            else:
                self.round += 1
                self._start_round()
        elif self.phase == self.FIGHT:
            self._fight(dt, gestures)
        events, self.events = self.events, []
        return events

    def snapshot(self):
        return {
            "phase": self.phase, "phaseTime": round(self.phase_time, 3),
            "round": self.round, "time": self.time, "winner": self.winner,
            "fighters": [f.snapshot() for f in self.fighters],
            "projectiles": [
                {"id": p.id, "owner": p.owner, "skill": p.skill.id,
                 "progress": round(p.progress, 4), "reflected": p.reflected}
                for p in self.projectiles
            ],
        }

    # --- 回合流程 ---

    def _set_phase(self, phase):
        self.phase, self.phase_time = phase, 0.0

    def _start_round(self):
        for fighter in self.fighters:
            fighter.reset()
        self.projectiles = []
        self.time = float(ROUND_TIME)
        self.winner = None
        self._set_phase(self.INTRO)
        self._emit("round", number=self.round)

    def _match_winner(self):
        return 0 if self.fighters[0].wins > self.fighters[1].wins else 1

    def _finish_round(self, reason):
        a, b = self.fighters
        self.projectiles = []
        if a.hp == b.hp:
            self.winner = -1      # 平手，雙方都不得分，再打一回合
        else:
            self.winner = 0 if a.hp > b.hp else 1
            self.fighters[self.winner].wins += 1
        self._set_phase(self.ROUND_END)
        self._emit("round_end", winner=self.winner, reason=reason)

    # --- 戰鬥 ---

    def _fight(self, dt, gestures):
        for i, fighter in enumerate(self.fighters):
            self._update_fighter(i, fighter, gestures[i], dt)
        self._move_projectiles(dt)

        if self.practice:
            for fighter in self.fighters:
                if fighter.hp < 30:
                    fighter.hp = MAX_HP
            return
        self.time = max(0.0, self.time - dt)
        if min(f.hp for f in self.fighters) <= 0:
            self._finish_round("ko")
        elif self.time == 0:
            self._finish_round("time")

    def _update_fighter(self, i, f, gesture, dt):
        if gesture != f.gesture:
            f.gesture, f.used = gesture, False

        speed = SLOW_FACTOR if f.slow > 0 else 1.0
        for skill_id in f.cooldowns:
            f.cooldowns[skill_id] = max(0.0, f.cooldowns[skill_id] - dt * speed)
        if f.burn > 0:
            f.hp = max(0.0, f.hp - BURN_DAMAGE * min(dt, f.burn))
        f.burn = max(0.0, f.burn - dt)
        f.slow = max(0.0, f.slow - dt)
        f.broken = max(0.0, f.broken - dt)
        f.combo_time = max(0.0, f.combo_time - dt)
        if f.combo_time == 0:
            f.combo = 0

        self._update_shield(i, f, dt)
        if not f.shielding:
            regen = CHARGE_REGEN if f.charging else ENERGY_REGEN
            f.energy = min(MAX_ENERGY, f.energy + regen * speed * dt)

        skill_id = GESTURE_TO_SKILL.get(gesture)
        if skill_id not in (None, "shield", "charge") and not f.used:
            self._try_cast(i, f, SKILLS[skill_id])

    def _update_shield(self, i, f, dt):
        wants = f.gesture == "palm" and f.broken == 0 and f.energy > 0
        if wants and not f.shielding:
            f.shield_time = 0.0
            self._emit("shield", player=i)
        f.shielding = wants
        if not wants:
            return
        f.shield_time += dt
        f.energy = max(0.0, f.energy - SHIELD_DRAIN * dt)
        if f.energy == 0:
            f.shielding = False
            f.broken = SHIELD_BREAK_TIME
            self._emit("shield_break", player=i)

    def _try_cast(self, i, f, skill):
        """冷卻或靈力不足時不會浪費手勢：繼續比著，條件一到就會發動。"""
        if f.cooldowns[skill.id] > 0 or f.energy < skill.cost:
            return
        if skill.id == "ultimate":
            if f.rage < MAX_RAGE:
                return
            f.rage = 0.0
        f.used = True
        f.energy -= skill.cost
        f.cooldowns[skill.id] = skill.cooldown
        self._emit("cast", player=i, skill=skill.id)
        if skill.id == "heal":
            healed = min(HEAL_AMOUNT, MAX_HP - f.hp)
            f.hp += healed
            f.burn = 0.0
            self._emit("heal", player=i, amount=round(healed))
        else:
            self._launch(i, skill)

    def _launch(self, owner, skill, power=1.0, reflected=False):
        self._next_id += 1
        self.projectiles.append(Projectile(self._next_id, owner, skill, power, reflected))

    def _move_projectiles(self, dt):
        for p in self.projectiles:
            p.progress += dt / p.skill.travel
        self._resolve_clashes()
        arrived = [p for p in self.projectiles if p.progress >= 1]
        self.projectiles = [p for p in self.projectiles if p.progress < 1]
        for p in arrived:
            self._hit(p)

    def _resolve_clashes(self):
        """兩招在空中交會：同屬性互相抵消，有相剋關係時弱的一方消失。"""
        left = [p for p in self.projectiles if p.owner == 0]
        right = [p for p in self.projectiles if p.owner == 1]
        gone = set()
        for a in left:
            for b in right:
                if a.id in gone or b.id in gone or a.progress + b.progress < 1:
                    continue
                if a.skill.id == b.skill.id:
                    gone |= {a.id, b.id}
                    self._emit("clash", at=round(a.progress, 3), winner=-1,
                               skills=[a.skill.id, b.skill.id])
                    continue
                for strong, weak in ((a, b), (b, a)):
                    if BEATS.get(strong.skill.id) == weak.skill.id:
                        gone.add(weak.id)
                        strong.power *= 0.75
                        self._emit("clash", at=round(a.progress, 3), winner=strong.owner,
                                   skills=[a.skill.id, b.skill.id])
        self.projectiles = [p for p in self.projectiles if p.id not in gone]

    def _hit(self, p):
        target_index = 1 - p.owner
        attacker, target = self.fighters[p.owner], self.fighters[target_index]
        skill = p.skill

        if target.shielding and target.shield_time <= PARRY_WINDOW:
            target.energy = min(MAX_ENERGY, target.energy + 18)
            target.add_rage(10)
            self._emit("parry", player=target_index, skill=skill.id)
            self._launch(target_index, skill, p.power * 0.7, reflected=True)
            return

        damage = skill.damage * p.power * (1 + 0.05 * min(attacker.combo, 5))
        blocked = target.shielding
        if blocked:
            damage *= 1 - SHIELD_BLOCK * (1 - skill.pierce)
            target.add_rage(3)
        else:
            attacker.combo += 1
            attacker.combo_time = COMBO_TIME
            target.combo = 0
            if skill.id == "fire":
                target.burn = BURN_TIME
            elif skill.id == "ice":
                target.slow = SLOW_TIME
        target.hp = max(0.0, target.hp - damage)
        attacker.add_rage(damage * 0.8)
        target.add_rage(damage * 0.6)
        self._emit("hit", player=target_index, skill=skill.id, damage=max(1, round(damage)),
                   blocked=blocked, combo=attacker.combo, reflected=p.reflected)

    def _emit(self, kind, **data):
        self.events.append({"type": kind, **data})
