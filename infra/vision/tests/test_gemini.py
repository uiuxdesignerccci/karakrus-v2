import asyncio
import itertools
import json
import os
import time
import unittest
from unittest.mock import AsyncMock, MagicMock, patch
from uuid import uuid4

from fastapi import HTTPException
import numpy as np

from coin_vision.app import Session, SessionInput, health, start
from coin_vision.gemini import GeminiError, GeminiModel, GeminiPolicy, GeminiResult
from coin_vision.model import motion_changed, snapshot


def result(sides=("kara", "krus", "kara")):
    return {"obstructed": False, "ambiguous": False, "coins": [
        {"side": side, "box_2d": [200, 50+i*300, 400, 250+i*300]}
        for i, side in enumerate(sides)
    ]}


def response_body(value=None):
    return {"modelVersion": "gemini-3.5-flash-lite", "candidates": [{
        "finishReason": "STOP", "content": {"parts": [{"text": json.dumps(value or result())}]},
    }]}


class GeminiTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        env = patch.dict(os.environ, {"GEMINI_API_KEY": "private-test-key", "GEMINI_MODEL": "gemini-3.5-flash-lite"})
        env.start()
        self.addCleanup(env.stop)
        self.model = GeminiModel()
        self.image = np.full((320, 320, 3), 80, np.uint8)

    def mock_http(self, body, status=200):
        response = MagicMock()
        response.status = status
        raw = body if isinstance(body, bytes) else json.dumps(body).encode()

        async def chunks(size):
            for offset in range(0, len(raw), size):
                yield raw[offset:offset+size]

        response.content.iter_chunked = chunks
        response.__aenter__ = AsyncMock(return_value=response)
        http = MagicMock()
        http.__aenter__ = AsyncMock(return_value=http)
        http.post.return_value = response
        context = patch("coin_vision.gemini.aiohttp.ClientSession", return_value=http)
        context.start()
        self.addCleanup(context.stop)
        return http

    async def test_all_eight_combinations_and_wire_coordinates(self):
        for sides in itertools.product(("kara", "krus"), repeat=3):
            http = self.mock_http(response_body(result(sides)))
            coins, version = await self.model.analyze(self.image)
            self.assertEqual([c.side for c in coins], list(sides))
            self.assertEqual(coins[0].box, (.05, .2, .25, .4))
            self.assertTrue(all(c.confidence is None for c in coins))
            self.assertEqual(version, self.model.name)
            self.assertTrue(snapshot(self.image, coins))
            http.post.assert_called_once()
            args = http.post.call_args.kwargs
            self.assertEqual(args["headers"], {"x-goog-api-key": "private-test-key"})
            self.assertEqual(args["json"]["generationConfig"]["responseMimeType"], "application/json")
            self.assertEqual(args["json"]["contents"][0]["parts"][1]["inlineData"]["mimeType"], "image/jpeg")
            self.assertFalse(args["allow_redirects"])

    async def test_invalid_or_unclear_detections_are_rejected(self):
        variants = []
        for key in ("obstructed", "ambiguous"):
            item = result(); item[key] = True; variants.append(item)
        for sides in [("kara", "krus"), ("kara",)*4, ("kara", "krus", "unreadable_coin")]:
            variants.append(result(sides))
        for box in [[200, 0, 400, 200], [200, 50, 210, 250], [400, 50, 200, 250], [200, 350, 400, 550], [200, 50, 400, 1100], [200, 50, 400], [200, True, 400, 250]]:
            item = result(); item["coins"][0]["box_2d"] = box; variants.append(item)
        item = result(); item["coins"][0]["side"] = "heads"; variants.append(item)
        item = result(); item["ambiguous"] = "false"; variants.append(item)
        for value in variants:
            with self.subTest(value=value):
                self.mock_http(response_body(value))
                with self.assertRaises(GeminiError):
                    await self.model.analyze(self.image)

    async def test_blocked_malformed_truncated_and_oversized_responses(self):
        truncated = response_body(); truncated["candidates"][0]["finishReason"] = "MAX_TOKENS"
        missing = response_body(); missing["candidates"][0]["content"] = {}
        for body in [{"promptFeedback": {"blockReason": "SAFETY"}}, {}, truncated, missing, b"not json", b"x"*100001]:
            self.mock_http(body)
            with self.assertRaises(GeminiError):
                await self.model.analyze(self.image)

    async def test_api_errors_are_safe_and_never_retried(self):
        for status, message in [(429, "quota"), (401, "access"), (403, "access"), (500, "unavailable"), (302, "unavailable")]:
            http = self.mock_http({"secret": "private-test-key"}, status)
            with self.assertRaisesRegex(GeminiError, message) as error:
                await self.model.analyze(self.image)
            self.assertNotIn("private-test-key", str(error.exception))
            http.post.assert_called_once()

    async def test_readiness_does_not_call_google_and_automatic_sessions_are_rejected(self):
        self.model.analyze = AsyncMock()
        with patch("coin_vision.app.model", self.model), patch.dict(os.environ, {"VISION_STREAM_ORIGINS": "https://camera.example.com"}):
            value = json.loads(health().body)
            self.assertEqual(value["supported_modes"], ["staff"])
            with self.assertRaises(HTTPException) as error:
                await start(uuid4(), SessionInput(room_id=1, round_number=1, url="https://camera.example.com/rtc/v1/whep/", roi=[0, 0, 1, 1], mode="automatic"))
            self.assertEqual(error.exception.status_code, 400)
        self.model.analyze.assert_not_called()

    def make_session(self):
        with patch("coin_vision.app.model", self.model), patch.object(Session, "connect", new=AsyncMock()), patch.object(Session, "watch", new=AsyncMock()):
            session = Session(SessionInput(room_id=1, round_number=1, url="https://camera.example.com/rtc/v1/whep/", roi=[0, 0, 1, 1]))
        session.last_frame = session.last_processed = time.monotonic()
        session.status = session.policy.status = "detecting"
        return session

    async def test_session_majority_and_late_responses_after_stop_or_stale_media(self):
        for sides in itertools.product(("kara", "krus"), repeat=3):
            coins = self.model.parse_coins(GeminiResult.model_validate(result(sides)), self.image.shape)
            self.model.analyze = AsyncMock(return_value=(coins, self.model.name))
            session = self.make_session()
            try:
                await session.analyze_gemini(self.image, int(time.time()*1000))
                self.assertEqual(session.evidence["winner"], "kara" if sides.count("kara") >= 2 else "krus")
                self.assertEqual(session.response()["status"], "proposed")
                self.assertEqual(session.evidence["backend"], "gemini")
            finally:
                await session.close()
        for reason in ("stopped", "stale", "changed"):
            ready, release = asyncio.Event(), asyncio.Event()
            async def delayed(image):
                ready.set(); await release.wait()
                return coins, self.model.name
            self.model.analyze = AsyncMock(side_effect=delayed)
            session = self.make_session()
            task = asyncio.create_task(session.analyze_gemini(self.image, int(time.time()*1000)))
            try:
                await ready.wait()
                if reason == "stopped":
                    await session.close()
                elif reason == "changed":
                    session.unavailable("Scene changed")
                else:
                    session.last_processed -= 5
                release.set()
                await task
                self.assertIsNone(session.evidence)
                self.assertNotEqual(session.status, "proposed")
            finally:
                release.set()
                await session.close()

    async def test_timeout_and_cancelled_requests_do_not_publish_evidence(self):
        for exception in (TimeoutError(), asyncio.CancelledError()):
            self.model.analyze = AsyncMock(side_effect=exception)
            session = self.make_session()
            try:
                if isinstance(exception, asyncio.CancelledError):
                    with self.assertRaises(asyncio.CancelledError):
                        await session.analyze_gemini(self.image, int(time.time()*1000))
                else:
                    await session.analyze_gemini(self.image, int(time.time()*1000))
                    self.assertEqual(session.status, "unavailable")
                self.assertIsNone(session.evidence)
            finally:
                await session.close()


class GeminiPolicyTests(unittest.TestCase):
    def setUp(self):
        self.gray = np.full((320, 320), 80, np.uint8)

    def capture(self):
        policy = GeminiPolicy()
        policy.update(self.gray, True, 0)
        policy.update(self.gray, True, .2)
        calls = 0
        for index in range(20):
            calls += policy.update(self.gray, False, .4+index*.21)
        self.assertEqual(calls, 1)
        self.assertTrue(policy.requested)
        return policy

    def test_static_old_coins_never_trigger_analysis(self):
        policy = GeminiPolicy()
        for index in range(100):
            self.assertFalse(policy.update(self.gray, False, index*.2))
        self.assertEqual(policy.status, "waiting")

    def test_motion_needs_two_consecutive_frames_and_new_attempt_needs_new_toss(self):
        for policy in (GeminiPolicy(), GeminiPolicy()):
            policy.update(self.gray, True, 0)
            for index in range(20):
                self.assertFalse(policy.update(self.gray, False, .2+index*.2))
            self.assertFalse(policy.motion_seen)

    def test_capture_requires_two_seconds_and_ten_frames(self):
        policy = GeminiPolicy()
        policy.update(self.gray, True, 0); policy.update(self.gray, True, .1)
        for index in range(9):
            self.assertFalse(policy.update(self.gray, False, 1+index))
        self.assertTrue(policy.update(self.gray, False, 10))

    def test_motion_and_cumulative_scene_changes_invalidate_pending_or_proposed_result(self):
        for proposed in (False, True):
            policy = self.capture()
            if proposed:
                coins = GeminiModel.parse_coins(GeminiResult.model_validate(result()), (320, 320))
                self.assertTrue(policy.accept(coins))
            # Each individual step is below the motion threshold; total drift is not.
            for amount in (5, 10, 15, 20, 25):
                policy.update(self.gray+amount, False, 6+amount)
            self.assertEqual(policy.status, "unavailable")
            self.assertFalse(policy.accept([]))

    def test_small_coin_change_is_checked_retrospectively_and_during_review(self):
        coins = GeminiModel.parse_coins(GeminiResult.model_validate(result()), (320, 320))
        changed = self.gray.copy(); changed[70:82, 20:32] = 160
        self.assertFalse(motion_changed(self.gray, changed, []))
        self.assertTrue(motion_changed(self.gray, changed, coins))
        policy = self.capture()
        policy.update(changed, False, 5)
        policy.update(self.gray, False, 5.2)
        self.assertFalse(policy.accept(coins))
        policy = self.capture()
        self.assertTrue(policy.accept(coins))
        policy.update(changed, False, 5)
        self.assertEqual(policy.status, "unavailable")


if __name__ == "__main__":
    unittest.main()
