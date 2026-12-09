"""Exercise real H.264 WHEP reception with synthetic media, never real coin accuracy."""
import asyncio
from datetime import datetime, timedelta, timezone
from pathlib import Path
import ssl
import tempfile
import time
import unittest
from unittest.mock import patch

from aiohttp import web
from aiortc import RTCPeerConnection, RTCConfiguration, RTCRtpSender, RTCSessionDescription, VideoStreamTrack
from av import VideoFrame
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import NameOID
import numpy as np

from coin_vision.app import Session, SessionInput
from coin_vision.policy import Coin
from coin_vision.gemini import GeminiModel


class Source(VideoStreamTrack):
    def __init__(self):
        super().__init__()
        self.start = time.monotonic()
        self.frames = 0

    async def recv(self):
        pts, base = await self.next_timestamp()
        elapsed = time.monotonic()-self.start
        self.frames += 1
        value = (30 if elapsed < 1 or elapsed > 3 else (self.frames*47) % 200)
        frame = VideoFrame.from_ndarray(np.full((320,320,3),value,np.uint8),format="bgr24")
        frame.pts, frame.time_base = pts, base
        return frame


class FakeModel:
    digest = "a"*64

    def predict(self, image):
        return [Coin(side,.99,(.05+i*.3,.2,.25+i*.3,.4)) for i, side in enumerate(("kara","krus","kara"))]


class FakeGeminiModel(GeminiModel):
    name = "gemini-3.5-flash-lite"
    digest = "b"*64

    def __init__(self):
        self.calls = 0

    async def analyze(self, image):
        self.calls += 1
        # Inference outlasts a local processing tick; monitoring must continue.
        await asyncio.sleep(.6)
        return [Coin(c.side, None, c.box) for c in FakeModel().predict(image)], self.name


class WHEPTests(unittest.IsolatedAsyncioTestCase):
    async def test_real_h264_tls_receiver_motion_and_disconnect(self):
        await self.check_receiver(FakeModel())

    async def test_gemini_with_real_h264_local_monitoring_and_one_request(self):
        await self.check_receiver(FakeGeminiModel())

    async def test_connection_host_override_preserves_tls_hostname(self):
        await self.check_receiver(FakeModel(), connect_host="127.0.0.1")

    async def test_connection_host_override_rejects_wrong_tls_hostname(self):
        await self.check_receiver(FakeModel(), host="wrong-certificate.test", connect_host="127.0.0.1", tls_failure=True)

    async def check_receiver(self, detector, host="localhost", connect_host="", tls_failure=False):
        peers = []
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        root = Path(directory.name)
        key = rsa.generate_private_key(public_exponent=65537,key_size=2048)
        name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME,"localhost")])
        now = datetime.now(timezone.utc)
        certificate = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key()).serial_number(x509.random_serial_number()).not_valid_before(now-timedelta(minutes=1)).not_valid_after(now+timedelta(days=1)).add_extension(x509.SubjectAlternativeName([x509.DNSName("localhost")]),critical=False).add_extension(x509.BasicConstraints(ca=True,path_length=None),critical=True).sign(key,hashes.SHA256()))
        (root/"cert.pem").write_bytes(certificate.public_bytes(serialization.Encoding.PEM))
        (root/"key.pem").write_bytes(key.private_bytes(serialization.Encoding.PEM,serialization.PrivateFormat.PKCS8,serialization.NoEncryption()))
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.load_cert_chain(root/"cert.pem",root/"key.pem")

        async def whep(request):
            peer = RTCPeerConnection(RTCConfiguration(iceServers=[])); peers.append(peer)
            await peer.setRemoteDescription(RTCSessionDescription(sdp=await request.text(),type="offer"))
            peer.addTrack(Source())
            for transceiver in peer.getTransceivers():
                transceiver.setCodecPreferences([c for c in RTCRtpSender.getCapabilities("video").codecs if c.mimeType == "video/H264"])
            await peer.setLocalDescription(await peer.createAnswer())
            return web.Response(text=peer.localDescription.sdp,content_type="application/sdp",status=201)
        app = web.Application(); app.router.add_post("/rtc/v1/whep/",whep)
        runner = web.AppRunner(app); await runner.setup()
        site = web.TCPSite(runner,"127.0.0.1",0,ssl_context=context); await site.start()
        port = site._server.sockets[0].getsockname()[1]
        session = None
        try:
            with patch("coin_vision.app.model",detector), patch.dict("os.environ",{"VISION_CA_FILE":str(root/"cert.pem"), "VISION_CONNECT_HOST":connect_host}):
                session = Session(SessionInput(room_id=1,round_number=1,url=f"https://{host}:{port}/rtc/v1/whep/",roi=[0,0,1,1]))
                seen = set()
                deadline = time.monotonic()+15
                while time.monotonic() < deadline:
                    state = session.response(); seen.add(state["status"])
                    if state["status"] in ("proposed","unavailable"): break
                    await asyncio.sleep(.1)
                if tls_failure:
                    self.assertEqual(session.status,"unavailable",session.message)
                    self.assertIn("TLS certificate could not be verified",session.message)
                    self.assertEqual(len(peers),0)
                    return
                self.assertEqual(session.status,"proposed",session.message)
                self.assertIn("waiting",seen)
                self.assertIn("detecting",seen)
                self.assertEqual(state["evidence"]["winner"],"kara")
                self.assertTrue(state["snapshot"])
                if isinstance(detector, FakeGeminiModel):
                    await asyncio.sleep(.6)
                    self.assertEqual(detector.calls, 1)
                    self.assertLess(session.response()["frame_age_ms"], 1500)
                    self.assertIsNone(state["evidence"]["coins"][0]["confidence"])
                await session.peer.close()
                await asyncio.sleep(.1)
                self.assertEqual(session.status,"unavailable")
        finally:
            if session: await session.close()
            await asyncio.gather(*(p.close() for p in peers))
            await runner.cleanup()


if __name__ == "__main__": unittest.main()
