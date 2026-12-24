"""手勢辨識：把「21 個手部關節點」變成「這是什麼手勢」。

MediaPipe 會在每一格畫面裡找到手，並回傳 21 個點，編號固定：

    0 手腕
    1- 4 拇指（4 是指尖）        5- 8 食指（8 是指尖）
    9-12 中指（12 是指尖）      13-16 無名指（16 是指尖）
    17-20 小指（20 是指尖）

每個點是 (x, y)。畫面座標的 y 往下變大，所以「比較高」等於「y 比較小」。
"""

from math import cos, hypot, radians, sin

WRIST = 0
THUMB_IP, THUMB_TIP = 3, 4
INDEX_MCP, MIDDLE_MCP = 5, 9
# 每根手指的（指根, 第二關節, 指尖）編號
FINGERS = {
    "index": (5, 6, 8),
    "middle": (9, 10, 12),
    "ring": (13, 14, 16),
    "pinky": (17, 18, 20),
}

# (食指, 中指, 無名指, 小指) 是否伸直 -> 手勢。拇指另外處理。
FOUR_FINGER_PATTERNS = {
    (1, 1, 1, 1): "palm",
    (1, 0, 0, 0): "one",
    (1, 1, 0, 0): "two",
    (1, 1, 1, 0): "three",
    (1, 0, 0, 1): "horns",
}


def distance(a, b):
    """兩點之間的直線距離。"""
    return hypot(a[0] - b[0], a[1] - b[1])


def palm_size(points):
    """手腕到中指根的距離，當成這隻手的「尺」。

    手離鏡頭近就大、遠就小，所以其他距離都要除以它才能互相比較。
    """
    return distance(points[WRIST], points[MIDDLE_MCP]) or 1e-6


def finger_is_open(points, name):
    """手指伸直時，指尖離手腕會明顯比第二關節遠；彎起來時則相反。

    只比較距離、不看方向，所以手歪著也能判斷。
    """
    _, pip, tip = FINGERS[name]
    wrist = points[WRIST]
    return distance(points[tip], wrist) > distance(points[pip], wrist) * 1.12


def thumb_is_open(points):
    """拇指張開時，指尖會遠離食指根，而且比拇指第一關節更遠。"""
    tip_gap = distance(points[THUMB_TIP], points[INDEX_MCP])
    joint_gap = distance(points[THUMB_IP], points[INDEX_MCP])
    return tip_gap > palm_size(points) * 0.55 and tip_gap > joint_gap * 1.05


def thumb_points_up(points):
    """拇指尖要高過四根手指的指根，才算「讚」。"""
    highest_knuckle = min(points[mcp][1] for mcp, _, _ in FINGERS.values())
    return points[THUMB_TIP][1] < highest_knuckle - palm_size(points) * 0.25


def classify(points):
    """輸入 21 個點，回傳手勢名稱；認不出來就回傳 None。"""
    if len(points) != 21:
        return None
    fingers = tuple(int(finger_is_open(points, name)) for name in FINGERS)
    if fingers in FOUR_FINGER_PATTERNS:
        return FOUR_FINGER_PATTERNS[fingers]

    thumb = thumb_is_open(points)
    if fingers == (0, 0, 0, 1) and thumb:
        return "call"
    if fingers == (0, 0, 0, 0):
        return "thumb" if thumb and thumb_points_up(points) else "fist"
    return None


class GestureTracker:
    """讓手勢變穩定。

    單一格畫面難免看錯，如果直接採用，角色會亂放招。
    所以新手勢要連續維持 HOLD 秒才算數；手暫時不見也會寬限 LOST 秒。
    """

    HOLD = 0.12
    LOST = 0.25

    def __init__(self):
        self.current = None
        self._candidate = None
        self._time = 0.0

    def update(self, raw, dt):
        if raw == self.current:
            self._candidate, self._time = raw, 0.0
            return self.current
        if raw != self._candidate:
            self._candidate, self._time = raw, 0.0
        self._time += dt
        if self._time >= (self.LOST if raw is None else self.HOLD):
            self.current = raw
        return self.current


# --- 示範用的手：給畫面畫手勢圖示與電腦對手的手，也給測試使用 ---

_OPEN = {
    "palm": "TIMRP",
    "fist": "",
    "one": "I",
    "two": "IM",
    "three": "IMR",
    "horns": "IP",
    "thumb": "T",
    "call": "TP",
}
_KNUCKLES = {"I": (-0.28, -0.95, -8), "M": (-0.05, -1.0, -1),
             "R": (0.17, -0.94, 6), "P": (0.37, -0.82, 15)}
_LENGTH = {"I": 0.92, "M": 1.0, "R": 0.93, "P": 0.75}


def template(gesture):
    """產生某個手勢的 21 個標準點，手腕在 (0, 0)、手掌長度約為 1。"""
    opened = _OPEN[gesture]
    points = [(0.0, 0.0), (-0.28, -0.2), (-0.5, -0.45)]
    if "T" in opened:
        points += [(-0.74, -0.7), (-0.95, -0.92)]
    else:
        points += [(-0.34, -0.66), (-0.08, -0.7)]
    for name, (x, y, angle) in _KNUCKLES.items():
        dx, dy = sin(radians(angle)), -cos(radians(angle))
        steps = (0, 0.45, 0.75, 1.0) if name in opened else (0, 0.3, 0.12, -0.2)
        points += [(x + dx * _LENGTH[name] * s, y + dy * _LENGTH[name] * s) for s in steps]
    if gesture == "thumb":  # 把整隻手轉 46 度，讓拇指朝上
        c, s = cos(radians(46)), sin(radians(46))
        points = [(x * c - y * s, x * s + y * c) for x, y in points]
    return points
