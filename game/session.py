"""把所有零件接起來：鏡頭看到的手 -> 手勢 -> 對戰引擎 -> 給畫面的資料。

瀏覽器只會呼叫這個檔案裡的 info、start、preview 和 tick，資料一律用 JSON 傳遞。
"""

import json
from dataclasses import asdict

from .ai import ComputerPlayer
from .engine import Battle
from .gestures import GestureTracker, classify, template
from .skills import BEATS, SKILLS

_game = None
_mode = "cpu"
_computer = None
_trackers = [GestureTracker(), GestureTracker()]


def info():
    """技能資料與示範手勢，讓畫面不必重複寫一份。"""
    return json.dumps({
        "skills": {k: asdict(s) for k, s in SKILLS.items()},
        "beats": BEATS,
        "templates": {s.gesture: template(s.gesture) for s in SKILLS.values()},
    }, ensure_ascii=False)


def start(mode, level="normal"):
    """mode：cpu 打電腦、versus 雙人、practice 練習。"""
    global _game, _mode, _computer, _trackers
    _mode = mode
    _game = Battle(practice=mode == "practice")
    _computer = ComputerPlayer(level) if mode == "cpu" else None
    _trackers = [GestureTracker(), GestureTracker()]


def pick_hands(hands, two_players, aspect=1.0):
    """替每位玩家挑一隻手。

    hands 是已經左右鏡像過的座標（0 到 1）。雙人模式以畫面中線分邊；
    同一邊有好幾隻手時，看得懂手勢的優先，再選舉得比較高的。
    寬螢幕的 x 和 y 雖然都是 0 到 1，實際長度卻不同，所以 x 要先乘上寬高比 aspect。
    """
    best = [None, None]
    for points in hands:
        center = sum(p[0] for p in points) / len(points)
        side = 1 if two_players and center > 0.5 else 0
        gesture = classify([(x * aspect, y) for x, y in points])
        score = (gesture is not None, -points[9][1])
        if best[side] is None or score > best[side][0]:
            best[side] = (score, gesture, points)
    return best


def watch(dt, hands_json, keys_json, two_players, aspect):
    """只辨識手勢，不推進對戰。"""
    hands, keys = json.loads(hands_json), json.loads(keys_json)
    gestures, visible = [], []
    for i, choice in enumerate(pick_hands(hands, two_players, aspect)):
        raw = choice[1] if choice else None
        gestures.append(keys[i] or _trackers[i].update(raw, dt))
        visible.append(choice[2] if choice else None)
    return gestures, visible


def preview(dt, hands_json, keys_json, two_players, aspect):
    """準備畫面用：回傳目前的手勢與手的位置。"""
    gestures, visible = watch(dt, hands_json, keys_json, two_players, aspect)
    return json.dumps({"gestures": gestures, "hands": visible})


def tick(dt, hands_json, keys_json, aspect=1.0):
    """遊戲每一格呼叫一次。"""
    gestures, visible = watch(dt, hands_json, keys_json, _mode == "versus", aspect)
    if _computer:
        fighting = _game.phase == Battle.FIGHT
        gestures[1] = _computer.decide(_game, 1, dt) if fighting else None
    events = _game.step(dt, gestures)
    return json.dumps({**_game.snapshot(), "events": events,
                       "seen": gestures, "hands": visible})
