"""Private WHEP receiver and CPU coin detector. No access to game balances."""
import asyncio
from contextlib import asynccontextmanager
import hmac
import logging
import os
import socket
import ssl
import time
from urllib.parse import urljoin, urlsplit
from uuid import UUID
from typing import Literal

import aiohttp
from aiortc import RTCPeerConnection, RTCSessionDescription, RTCConfiguration
from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, model_validator

from .model import Model, crop_frame, motion_between, snapshot
from .policy import Policy
from .gemini import GeminiModel, GeminiPolicy, GeminiError

log = logging.getLogger("coin-vision")
sessions = {}
model = None
model_error = "No custom coin model has been loaded."
inference_lock = asyncio.Lock()


class SessionInput(BaseModel):
    room_id: int = Field(gt=0)
    round_number: int = Field(gt=0)
    url: str = Field(max_length=2048)
    roi: tuple[float, float, float, float]
    mode: Literal["staff", "automatic"] = "staff"

    @model_validator(mode="after")
    def valid_roi(self):
        x, y, w, h = self.roi
        if not all(0 <= n <= 1 for n in self.roi) or w < .1 or h < .1 or x+w > 1.000001 or y+h > 1.000001:
            raise ValueError("Crop must fit inside the video and be at least 10% wide/high.")
        return self


def vision_token():
    return os.getenv("VISION_TOKEN") or os.getenv("COIN_DETECTOR_TOKEN", "")


def authorize(authorization: str = Header(default="")):
    token = vision_token()
    if len(token) < 32 or not hmac.compare_digest(authorization, f"Bearer {token}"):
        raise HTTPException(401, "Detector authentication required.")


def origin(url):
    parsed = urlsplit(url)
    if parsed.username or parsed.password or parsed.fragment:
        raise HTTPException(400, "Stream URLs must not contain credentials or fragments.")
    return f"{parsed.scheme}://{parsed.netloc}"


def validate_url(url):
    allowed = {item.strip().rstrip("/") for item in os.getenv("VISION_STREAM_ORIGINS", "").split(",") if item.strip()}
    parsed = urlsplit(url)
    if parsed.scheme != "https" or origin(url) not in allowed or parsed.path.rstrip("/") != "/rtc/v1/whep":
        raise HTTPException(400, "Configure the exact HTTPS WHEP origin in VISION_STREAM_ORIGINS.")


class StreamResolver(aiohttp.ThreadedResolver):
    """Route a configured camera hostname through the host without changing TLS identity."""
    def __init__(self, source_host, connect_host):
        super().__init__()
        self.source_host, self.connect_host = source_host, connect_host

    async def resolve(self, host, port=0, family=socket.AF_INET):
        target = self.connect_host if host == self.source_host else host
        return await super().resolve(target, port, family)


class Session:
    def __init__(self, request):
        self.request = request
        self.detector = model
        self.gemini = isinstance(self.detector, GeminiModel)
        self.policy = GeminiPolicy() if self.gemini else Policy(threshold=max(.9, float(os.getenv("VISION_CONFIDENCE", ".90"))))
        self.status = "connecting"
        self.message = "Betting closed. Connecting to the coin camera…"
        self.last_frame = None
        self.last_processed = None
        self.last_poll = time.monotonic()
        self.started = self.last_poll
        self.evidence = None
        self.picture = None
        self.latest = None
        self.previous = None
        self.pts = None
        self.peer = RTCPeerConnection(RTCConfiguration(iceServers=[]))
        self.tasks = []
        self.resource = None
        self.http = None
        self.closed = False
        self.tasks.append(asyncio.create_task(self.connect()))
        self.tasks.append(asyncio.create_task(self.watch()))

    def unavailable(self, message):
        self.policy.unavailable(message)
        self.status, self.message = "unavailable", message
        self.evidence = None

    async def connect(self):
        @self.peer.on("track")
        def track_received(track):
            if track.kind == "video":
                self.tasks.append(asyncio.create_task(self.receive(track)))
                self.tasks.append(asyncio.create_task(self.process()))

        @self.peer.on("connectionstatechange")
        async def connection_changed():
            if self.peer.connectionState in ("failed", "closed") and not self.closed:
                self.unavailable("Live media disconnected. Retry detection.")

        try:
            self.peer.addTransceiver("video", direction="recvonly")
            await self.peer.setLocalDescription(await self.peer.createOffer())
            ca_file = os.getenv("VISION_CA_FILE")
            context = ssl.create_default_context(cafile=ca_file or None)
            connect_host = os.getenv("VISION_CONNECT_HOST", "").strip()
            resolver = StreamResolver(urlsplit(self.request.url).hostname, connect_host) if connect_host else None
            self.http = aiohttp.ClientSession(connector=aiohttp.TCPConnector(ssl=context, resolver=resolver), timeout=aiohttp.ClientTimeout(total=15))
            async with self.http.post(self.request.url, data=self.peer.localDescription.sdp, headers={"Content-Type": "application/sdp"}, allow_redirects=False) as response:
                if response.status not in (200, 201):
                    raise ValueError("WHEP playback rejected the connection.")
                answer = await response.text()
                location = response.headers.get("Location")
                if location:
                    resource = urljoin(self.request.url, location)
                    if origin(resource) == origin(self.request.url) and urlsplit(resource).path.startswith("/rtc/v1/whep"):
                        self.resource = resource
            await self.peer.setRemoteDescription(RTCSessionDescription(sdp=answer, type="answer"))
        except asyncio.CancelledError:
            raise
        except FileNotFoundError:
            log.warning("WHEP public CA file is missing inside the detector container.")
            self.unavailable("The stream CA file is missing inside the detector. Mount the public root certificate and retry.")
        except (aiohttp.ClientConnectorCertificateError, ssl.SSLCertVerificationError):
            log.warning("WHEP TLS certificate verification failed.")
            self.unavailable("The stream TLS certificate could not be verified. Check the public root CA and stream hostname.")
        except aiohttp.ClientConnectorError:
            log.warning("WHEP HTTPS endpoint could not be reached from the detector.")
            self.unavailable("The detector cannot reach the stream HTTPS endpoint. For local Docker, check VISION_CONNECT_HOST and the proxy port.")
        except Exception as error:
            log.warning("WHEP connection failed (%s); check TLS, ICE and stream configuration.", type(error).__name__)
            self.unavailable("Could not connect to the coin stream. Check TLS, network and publisher, then retry.")

    async def receive(self, track):
        try:
            while not self.closed and self.status != "unavailable":
                frame = await track.recv()
                # Duplicate timestamps must not refresh media freshness or satisfy stability.
                if frame.pts is None or frame.pts == self.pts:
                    continue
                self.pts = frame.pts
                self.last_frame = time.monotonic()
                self.latest = (frame, self.last_frame)
        except asyncio.CancelledError:
            raise
        except Exception:
            self.unavailable("No fresh video frames. Retry detection.")

    async def process(self):
        used = None
        while not self.closed and self.status != "unavailable":
            begin = time.monotonic()
            latest = self.latest
            if latest is not None and latest[1] != used:
                used = latest[1]
                frame = latest[0]
                try:
                    async with inference_lock:
                        def infer():
                            image = crop_frame(frame.to_ndarray(format="bgr24"), self.request.roi)
                            coins = self.policy.coins if self.gemini else self.detector.predict(image)
                            gray, moving = motion_between(self.previous, image, coins)
                            return image, coins, gray, moving
                        image, coins, gray, moving = await asyncio.to_thread(infer)
                    if self.closed or self.status == "unavailable":
                        return
                    if time.monotonic() - used > 1.5:
                        self.unavailable("CPU processing fell behind the live feed. Reduce load and retry.")
                        return
                    self.last_processed = used
                    self.previous = gray
                    if self.gemini:
                        if self.policy.update(gray, moving, time.monotonic()):
                            self.tasks.append(asyncio.create_task(self.analyze_gemini(image.copy(), int(time.time()*1000))))
                    else:
                        self.policy.update(coins, moving, time.monotonic())
                    self.status, self.message = self.policy.status, self.policy.message
                    if not self.gemini and self.policy.proposal and self.evidence is None:
                        self.evidence = {**self.policy.proposal, "model": self.detector.digest, "backend": "yolox"}
                        self.picture = snapshot(image, coins)
                    if self.status == "unavailable":
                        self.evidence = None
                except asyncio.CancelledError:
                    raise
                except Exception:
                    log.exception("Coin inference failed")
                    self.unavailable("Coin inference failed. Check the model and retry.")
            await asyncio.sleep(max(.01, .2 - (time.monotonic()-begin)))

    async def analyze_gemini(self, image, captured_at):
        try:
            coins, version = await self.detector.analyze(image)
            picture = await asyncio.to_thread(snapshot, image, coins)
            if self.closed or self.status == "unavailable":
                return
            now = time.monotonic()
            if self.last_frame is None or self.last_processed is None or now-min(self.last_frame, self.last_processed) > 1.5:
                self.unavailable("The live scene is no longer fresh. Retry detection.")
                return
            if self.policy.accept(coins):
                self.evidence = {
                    "coins": [coin.wire() for coin in coins],
                    "winner": "kara" if sum(coin.side == "kara" for coin in coins) >= 2 else "krus",
                    "backend": "gemini", "model": self.detector.digest,
                    "model_name": self.detector.name, "model_version": version,
                    "captured_at": captured_at,
                }
                self.picture = picture
            self.status, self.message = self.policy.status, self.policy.message
        except asyncio.CancelledError:
            raise
        except GeminiError as error:
            self.unavailable(str(error))
        except Exception as error:
            # Remote bodies and URLs can contain credentials; log only the error type.
            log.warning("Gemini analysis failed (%s)", type(error).__name__)
            self.unavailable("Gemini analysis failed or timed out. Confirm manually or retry for a new toss.")

    async def watch(self):
        while not self.closed:
            now = time.monotonic()
            if now - self.last_poll > 15 or now - self.started > 180:
                self.unavailable("Detection timed out. Retry for a new toss.")
                await self.close()
                return
            if self.status != "unavailable" and ((self.last_frame is None and now-self.started > 15) or (self.last_frame is not None and now-self.last_frame > 2)):
                self.unavailable("The live feed stopped delivering fresh frames. Retry detection.")
            if self.status == "unavailable":
                await self.close()
                return
            await asyncio.sleep(.25)

    def response(self):
        self.last_poll = time.monotonic()
        observed = self.last_frame
        if self.status == "proposed":
            processed = getattr(self, "last_processed", self.last_frame)
            observed = min(observed, processed) if observed is not None and processed is not None else None
        age = None if observed is None else (self.last_poll-observed)*1000
        if self.status == "proposed" and (age is None or age > 1500):
            self.unavailable("The result is no longer fresh. Retry detection.")
        return {"status": self.status, "message": self.message, "backend": "gemini" if getattr(self, "gemini", False) else "yolox", "frame_age_ms": age, "evidence": self.evidence, "snapshot": self.picture if self.status == "proposed" else None}

    async def close(self):
        if self.closed:
            return
        self.closed = True
        current = asyncio.current_task()
        pending = [task for task in self.tasks if task is not current]
        for task in pending:
            task.cancel()
        await asyncio.gather(*pending, return_exceptions=True)
        await self.peer.close()
        if self.http:
            if self.resource:
                try:
                    async with self.http.delete(self.resource, allow_redirects=False):
                        pass
                except Exception:
                    pass
            await self.http.close()


@asynccontextmanager
async def lifespan(app):
    global model, model_error
    if len(vision_token()) < 32:
        raise RuntimeError("Set VISION_TOKEN (or COIN_DETECTOR_TOKEN) to a random token of at least 32 characters.")
    backend = os.getenv("VISION_BACKEND", "yolox")
    if backend not in ("yolox", "gemini"):
        raise RuntimeError("VISION_BACKEND must be yolox or gemini.")
    model = None
    try:
        model = GeminiModel() if backend == "gemini" else await asyncio.to_thread(Model, os.getenv("VISION_MODEL_DIR", "/models"))
    except Exception as error:
        model_error = str(error)
        log.warning("Coin detector unavailable: %s", model_error)
    yield
    await asyncio.gather(*(session.close() for session in list(sessions.values())))


app = FastAPI(title="Private coin detector", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


@app.get("/health/live")
def live():
    return {"ok": True}


@app.get("/health", dependencies=[Depends(authorize)])
def health():
    backend = "gemini" if isinstance(model, GeminiModel) else os.getenv("VISION_BACKEND", "yolox")
    return JSONResponse({"ready": model is not None, "backend": backend, "supported_modes": ["staff"] if backend == "gemini" else ["staff", "automatic"], "model": model.digest if model else None, "message": "Ready (configuration checked; Gemini access is checked on analysis)" if model and backend == "gemini" else "Ready" if model else model_error}, status_code=200 if model else 503)


@app.put("/sessions/{attempt_id}", dependencies=[Depends(authorize)])
async def start(attempt_id: UUID, request: SessionInput):
    key = str(attempt_id)
    validate_url(request.url)
    if isinstance(model, GeminiModel) and request.mode != "staff":
        raise HTTPException(400, "Gemini requires staff confirmation. Change the room to staff mode between rounds.")
    if key in sessions:
        if sessions[key].request != request:
            raise HTTPException(409, "Attempt identity is already in use.")
        return sessions[key].response()
    if model is None:
        raise HTTPException(503, "Configure the selected coin detector and restart the service.")
    # Bound memory while retaining recent terminal IDs to prevent accidental recreation.
    if len(sessions) >= 100:
        for old in list(sessions):
            if sessions[old].closed and time.monotonic()-sessions[old].last_poll > 30:
                del sessions[old]
    if sum(not s.closed for s in sessions.values()) >= int(os.getenv("VISION_MAX_SESSIONS", "4")):
        raise HTTPException(429, "Detector capacity reached.")
    if len(sessions) >= 1000:
        raise HTTPException(429, "Restart detector between rounds to clear retired attempts.")
    session = Session(request)
    sessions[key] = session
    return session.response()


@app.get("/sessions/{attempt_id}", dependencies=[Depends(authorize)])
async def status(attempt_id: UUID):
    session = sessions.get(str(attempt_id))
    if session is None:
        raise HTTPException(404, "Attempt was lost. Staff must retry detection.")
    return session.response()


@app.delete("/sessions/{attempt_id}", dependencies=[Depends(authorize)])
async def stop(attempt_id: UUID):
    session = sessions.get(str(attempt_id))
    if session:
        session.unavailable("Detection stopped.")
        await session.close()
    return {"status": "unavailable", "message": "Stopped", "frame_age_ms": None}
