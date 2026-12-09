import unittest
from coin_vision.policy import Coin, Policy


def coins(sides=("kara", "krus", "kara")):
    return [Coin(side, .99, (.05+i*.3, .2, .25+i*.3, .4)) for i, side in enumerate(sides)]


def toss(policy):
    policy.update([], True, 0.)
    policy.update([], True, .2)


def settle(policy, value=None):
    for i in range(13):
        policy.update(coins() if value is None else value, False, .5+i*.2)


class PolicyTests(unittest.TestCase):
    def test_all_majorities(self):
        import itertools
        for sides in itertools.product(("kara", "krus"), repeat=3):
            p = Policy(); toss(p); settle(p, coins(sides))
            self.assertEqual(p.status, "proposed")
            self.assertEqual(p.proposal["winner"], "kara" if sides.count("kara") >= 2 else "krus")

    def test_old_stationary_result_is_not_a_toss(self):
        p = Policy(); settle(p)
        self.assertEqual(p.status, "waiting")

    def test_spinning_without_translation_cannot_settle(self):
        p = Policy(); toss(p)
        for i in range(50): p.update(coins(), True, i*.2)
        self.assertEqual(p.status, "detecting")

    def test_rejects_invalid_scenes(self):
        scenes = [coins()[:2], coins()+[coins()[0]], coins(("kara", "unreadable_coin", "krus")), [Coin(c.side, .5, c.box) for c in coins()], [Coin(c.side, .99, (.1, .1, .3, .3)) for c in coins()], [Coin(c.side, .99, (0, .1, .2, .3)) for c in coins()], [Coin(c.side, .99, (.1, .1, .12, .3)) for c in coins()]]
        for scene in scenes:
            p = Policy(); toss(p); settle(p, scene)
            self.assertNotEqual(p.status, "proposed")

    def test_change_after_proposal_requires_explicit_retry(self):
        p = Policy(); toss(p); settle(p)
        p.update(coins(), True, 4)
        self.assertEqual(p.status, "unavailable")
        settle(p)
        self.assertEqual(p.status, "unavailable")

    def test_minimum_frames_and_time(self):
        p = Policy(); toss(p)
        p.update(coins(), False, 1)
        p.update(coins(), False, 10)
        self.assertEqual(p.status, "detecting")
        for i in range(10): p.update(coins(), False, 10+i*.01)
        self.assertEqual(p.status, "proposed")


if __name__ == "__main__": unittest.main()
