import json

import pytest

from game import session
from game.ai import ComputerPlayer
from game.engine import Battle
from game.gestures import GestureTracker, classify, template
from game.skills import SKILLS

GESTURES = [s.gesture for s in SKILLS.values()]


def fighting(**kwargs):
    battle = Battle(**kwargs)
    while battle.phase != Battle.FIGHT:
        battle.step(0.1, [None, None])
    return battle


def run(battle, seconds, a=None, b=None):
    events = []
    for _ in range(round(seconds * 50)):
        events += battle.step(0.02, [a, b])
    return events


def kinds(events):
    return [e["type"] for e in events]


@pytest.mark.parametrize("gesture", GESTURES)
@pytest.mark.parametrize("scale", [0.05, 0.3])
@pytest.mark.parametrize("mirror", [1, -1])
def test_template_is_recognised(gesture, scale, mirror):
    points = [(0.5 + x * scale * mirror, 0.7 + y * scale) for x, y in template(gesture)]
    assert classify(points) == gesture


def test_tracker_ignores_a_single_wrong_frame():
    tracker = GestureTracker()
    for _ in range(10):
        tracker.update("palm", 0.03)
    assert tracker.update("one", 0.03) == "palm"
    assert tracker.update("palm", 0.03) == "palm"


def test_attack_hits_and_fires_once_per_gesture():
    battle = fighting()
    events = run(battle, 3, "one")
    assert kinds(events).count("cast") == 1
    assert battle.fighters[1].hp == 92


def test_shield_reduces_damage():
    battle = fighting()
    run(battle, 0.6, None, "palm")
    events = run(battle, 0.7, "one", "palm")
    hit = next(e for e in events if e["type"] == "hit")
    assert hit["blocked"] and battle.fighters[1].hp > 98


def test_late_shield_parries_and_reflects():
    battle = fighting()
    run(battle, 0.3, "one")
    events = run(battle, 1.0, None, "palm")
    assert "parry" in kinds(events)
    assert battle.fighters[1].hp == 100 and battle.fighters[0].hp < 100


def test_shield_breaks_when_energy_runs_out():
    battle = fighting()
    assert "shield_break" in kinds(run(battle, 5, "palm"))


def test_element_clash():
    battle = fighting()
    events = run(battle, 1.2, "two", "three")
    clash = next(e for e in events if e["type"] == "clash")
    assert clash["winner"] == 0
    assert battle.fighters[0].hp == 100 and battle.fighters[1].hp < 100


def test_ultimate_needs_full_rage():
    battle = fighting()
    assert "cast" not in kinds(run(battle, 1, "call"))
    battle.fighters[0].rage = 100
    assert "cast" in kinds(run(battle, 1, "call"))


def test_match_ends_after_two_wins():
    battle = fighting()
    events = []
    for _ in range(2):
        battle.fighters[1].hp = 1
        run(battle, 1, "one")
        events += run(battle, 7.2)
    assert battle.phase == Battle.MATCH_END
    assert events[-1] == {"type": "match_end", "winner": 0}


@pytest.mark.parametrize("seed", range(5))
def test_harder_computer_beats_easier_one(seed):
    wins = 0
    for game in range(6):
        battle = fighting()
        easy, hard = ComputerPlayer("easy", seed * 100 + game), ComputerPlayer("hard", game)
        while battle.phase != Battle.MATCH_END:
            moves = [None, None]
            if battle.phase == Battle.FIGHT:
                moves = [easy.decide(battle, 0, 0.033), hard.decide(battle, 1, 0.033)]
            battle.step(0.033, moves)
        wins += battle.fighters[1].wins == 2
    assert wins >= 5


def test_session_splits_hands_between_players():
    def hand(gesture, x):
        return [(x + a * 0.1, 0.6 + b * 0.1) for a, b in template(gesture)]

    session.start("versus")
    hands = json.dumps([hand("two", 0.8), hand("palm", 0.2)])
    for _ in range(10):
        state = json.loads(session.tick(0.03, hands, "[null, null]"))
    assert state["seen"] == ["palm", "two"]


def test_first_round_is_announced():
    assert Battle().step(0.02, [None, None]) == [{"type": "round", "number": 1}]
