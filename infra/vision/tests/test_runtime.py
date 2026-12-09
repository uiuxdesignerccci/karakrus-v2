import asyncio
import os
import time
import unittest
from unittest.mock import patch
from fastapi import HTTPException
from coin_vision.app import SessionInput, Session, authorize, validate_url
from coin_vision.model import motion_between
from coin_vision.policy import Policy
import numpy as np
import cv2


class RuntimeTests(unittest.TestCase):
    def test_stream_allowlist(self):
        with patch.dict(os.environ, {"VISION_STREAM_ORIGINS":"https://camera.example.com"}):
            validate_url("https://camera.example.com/rtc/v1/whep/?app=live&stream=coins")
            for url in ["http://camera.example.com/rtc/v1/whep/", "https://camera.example.com.evil/rtc/v1/whep/", "https://camera.example.com/admin", "https://secret@camera.example.com/rtc/v1/whep/", "https://127.0.0.1/rtc/v1/whep/"]:
                with self.assertRaises(HTTPException): validate_url(url)

    def test_authentication(self):
        with patch.dict(os.environ, {"VISION_TOKEN":"a"*32}):
            authorize("Bearer "+"a"*32)
            with self.assertRaises(HTTPException): authorize("Bearer wrong")

    def test_crop_validation(self):
        SessionInput(room_id=1, round_number=1, url="https://example.com", roi=[0,0,1,1])
        for roi in [[0,0,2,1], [.9,0,.5,1], [0,0,0,1], [float("nan"),0,1,1]]:
            with self.assertRaises(ValueError): SessionInput(room_id=1,round_number=1,url="https://example.com",roi=roi)

    def test_image_motion_without_translation(self):
        from coin_vision.policy import Coin
        image = np.full((320,320,3),80,np.uint8)
        cv2.rectangle(image,(100,100),(125,140),(180,180,180),-1)
        previous, _ = motion_between(None,image,[])
        rotated = np.full_like(image,80)
        cv2.rectangle(rotated,(100,100),(140,125),(180,180,180),-1)
        _, moving = motion_between(previous,rotated,[Coin("kara",.99,(.3,.3,.5,.5))])
        self.assertTrue(moving)

    def test_stale_proposal_is_invalidated(self):
        session = Session.__new__(Session)
        session.status = "proposed"; session.message = ""
        session.policy = Policy(); session.policy.status = "proposed"
        session.last_frame = time.monotonic()-5
        session.picture = ""; session.evidence = {"winner":"kara"}
        result = session.response()
        self.assertEqual(result["status"],"unavailable")
        self.assertIsNone(result["evidence"])


if __name__ == "__main__": unittest.main()
