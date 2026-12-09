# Three-coin detection: build and operate

The optional Python service reads the main SRS WebRTC feed after betting closes. OpenCV checks motion; either Gemini or a custom YOLOX-Nano model identifies José Rizal (**Kara**) or Waling-waling/BSP (**Krus**). Two or three matching faces win. The Nuxt server owns settlement and balances; the detector cannot issue payouts itself.

Use Gemini for initial staff trials without training a model. YOLOX remains the default backend and requires your own trained model; follow [coin-training.md](coin-training.md) when the replacement recordings are ready. Missing/incompatible models leave rounds for staff review. Existing rooms start with detection off.

## 1. Requirements

- macOS: Docker Desktop with Linux containers, on Apple Silicon or Intel.
- Ubuntu: Docker Engine and Docker Compose v2. Use a current Compose release supporting `include` for the root overlay.
- Start with at least 4 GB available Docker RAM for inference and 8 GB for training; measure your actual workload. CPU training can take a long time.
- A working main OBS → SRS → HTTPS WHEP feed; see [streaming-setup.md](streaming-setup.md).
- A fixed overhead camera, matte landing surface, diffuse light, and sufficiently large, sharp coin faces. Keep the complete landing area visible.

Both Docker targets use CPU only. Images build natively for Linux ARM64 and AMD64. macOS containers do not use Apple's GPU. No paid inference API is required.

## 2. Configure the detector

From the repository root:

```sh
cp infra/vision/.env.example infra/vision/.env
openssl rand -hex 32
```

Put the generated token in `infra/vision/.env` as `COIN_DETECTOR_TOKEN`. Set `VISION_STREAM_ORIGINS` to the exact main feed origin, including a nonstandard HTTPS port. Use comma-separated origins for multiple media servers. Do not put the publishing token here.

```dotenv
COIN_DETECTOR_TOKEN=YOUR_GENERATED_TOKEN
VISION_STREAM_ORIGINS=https://stream.example.com
VISION_THREADS=2
VISION_MAX_SESSIONS=4
```

On Ubuntu, set `VISION_UID` and `VISION_GID` to the values returned by `id -u` and `id -g`, so the trainer can write the mounted directories. Keep the directories owned by that user. On macOS, Docker Desktop usually handles bind-mount permissions; use your host IDs if writing fails.

```sh
mkdir -p infra/vision/data infra/vision/models infra/vision/output
```

These directories and the private environment file are excluded from Git. Images and recordings are excluded from image build contexts.

### Gemini free-tier setup

Create an API key in [Google AI Studio](https://aistudio.google.com/api-keys) using a **free-tier project**. Add these values to `infra/vision/.env`, alongside the token and stream origin:

```dotenv
VISION_BACKEND=gemini
GEMINI_API_KEY=YOUR_AI_STUDIO_API_KEY
GEMINI_MODEL=gemini-3.5-flash-lite
```

The key belongs only in the detector environment. Do not put it in Nuxt public configuration, browser code, or recordings. The model supports image input and structured output and is currently listed with free input/output on the free tier. Check the current [model documentation](https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite) and [pricing](https://ai.google.dev/gemini-api/docs/pricing#gemini-3.5-flash-lite) when choosing another model. There is no automatic fallback to another model or billing tier. A key belonging to a paid project uses that project's billing rules; this application cannot force a paid project onto the free tier.

Selection applies to every room in this detector deployment. Gemini requires **AI suggestion · Staff confirms**. Existing rooms in automatic mode hold for review; finish the round manually and change the setting between rounds. Gemini needs no ONNX files. Readiness checks configuration without calling Google; invalid credentials or unavailable model access are reported when analysis runs.

The service sends **one cropped JPEG per toss attempt**, after observed motion and at least two seconds/ten stationary frames. It never uploads recordings or the full video stream. Keep the surface still while Gemini responds and while reviewing the annotated image. Live local motion and appearance checks continue independently of the request. The response's `frame_age_ms` describes the latest locally checked frame; `captured_at` records the older image actually classified by Gemini. A changed scene, stale video, cancellation, or disconnect discards the result, including responses that arrive late.

Gemini returns face labels and boxes, with no numerical confidence claim. Unclear scenes, unreadable faces, clipped/overlapping coins, extra coins, blocked/malformed responses, API failures, or a 30-second timeout leave staff to confirm manually or retry for a **new toss**. There are no automatic API retries. Quota errors display a staff message and leave betting closed.

Use [AI Studio's rate-limit dashboard](https://aistudio.google.com/rate-limit) to check the project's actual minute/day limits. Limits apply per project, may vary, and are shared by rooms using it; local maximum sessions is not a Gemini quota guarantee. Free-tier submissions may be used to improve Google products. See [rate limits](https://ai.google.dev/gemini-api/docs/rate-limits) and [data-use terms](https://ai.google.dev/gemini-api/terms). Initial use is development and staff trials; measure actual accuracy and latency on your camera before relying on it operationally.

To return to local inference, finish active rounds, set `VISION_BACKEND=yolox`, install the trained model/manifest, and recreate the detector. Keep recordings and training artifacts for that workflow.

## 3. Build and run

Standalone detector, with the Nuxt app running on the host:

```sh
docker compose -f infra/vision/compose.yaml build vision
docker compose -f infra/vision/compose.yaml up -d vision
docker compose -f infra/vision/compose.yaml ps
docker compose -f infra/vision/compose.yaml logs --tail=50 vision
```

Add the following to the app's root `.env`, using the same token:

```dotenv
COIN_DETECTOR_URL=http://127.0.0.1:8090
COIN_DETECTOR_TOKEN=YOUR_GENERATED_TOKEN
```

`npm start` loads `.env`; for development load it explicitly:

```sh
node --env-file=.env node_modules/nuxt/bin/nuxt.mjs dev --host 0.0.0.0
```

For the app and PostgreSQL in Docker, use the root overlay instead of starting a second standalone detector:

```sh
docker compose --env-file infra/vision/.env -f compose.yaml -f compose.vision.yaml build app vision
docker compose --env-file infra/vision/.env -f compose.yaml -f compose.vision.yaml up -d
```

The overlay gives the app `http://vision:8090` on its Compose network. The detector's published HTTP port binds to host loopback only. If deploying app and detector on different machines, provide a private authenticated HTTPS connection or private tunnel; do not expose the plain HTTP service publicly.

Check process liveness:

```sh
curl --fail http://127.0.0.1:8090/health/live
```

Check model readiness without printing the token:

```sh
docker compose -f infra/vision/compose.yaml exec -T vision python -c 'import os,urllib.request; r=urllib.request.Request("http://127.0.0.1:8090/health",headers={"Authorization":"Bearer "+os.environ["VISION_TOKEN"]}); print(urllib.request.urlopen(r).read().decode())'
```

`/health/live` can pass while `/health` returns 503. YOLOX readiness requires `models/coins.onnx` and its matching `manifest.json`; Gemini requires key/model configuration. There is no automatic model download.

## 4. Networking and local TLS

The detector must reach **both** the HTTPS WHEP endpoint and the SRS advertised media candidate. Receiving an SDP answer alone does not establish working video.

- A WHEP hostname of `localhost` inside the detector refers to that container, not your Mac or Ubuntu host.
- For local Docker Desktop, `VISION_CONNECT_HOST=host.docker.internal` routes the camera hostname through your Mac while retaining the original URL hostname for TLS verification. This changes only the detector's camera connection; it does not change browser URLs or Gemini connections. Leave it unset for normal LAN/public streaming hosts.
- Prefer a hostname resolving to a reachable LAN/VPS address from both host and container. Configure that name in room streaming settings and `VISION_STREAM_ORIGINS`.
- For host services, Docker Desktop supports `host.docker.internal`. Ubuntu can map a suitable hostname using `extra_hosts: ['your-hostname:host-gateway']`. The certificate must cover the URL hostname.
- Set the streaming stack's `PUBLIC_IP` to an address reachable from the detector. Keep SRS media UDP/TCP ports reachable; do not advertise `127.0.0.1` to another container.
- Publicly trusted certificates need no additional configuration. For local Caddy certificates, mount **only the public root CA** and set `VISION_CA_FILE`. Never disable certificate verification.

For the supplied local streaming setup at `https://localhost:18443`, export the **running proxy's public root CA** (never its private key):

```sh
docker compose -f compose.yaml -f compose.streaming.yaml cp proxy:/data/caddy/pki/authorities/local/root.crt /tmp/kara-streaming-root.crt
```

Keep `VISION_STREAM_ORIGINS=https://localhost:18443` in `infra/vision/.env`. The supplied `infra/vision/compose.local.yaml` mounts that certificate at `/certs/root.crt` and sets `VISION_CONNECT_HOST=host.docker.internal`. Merely setting `VISION_CA_FILE` in `.env` does not mount a host file into Docker. If your HTTPS port differs, use that port in both the room URL and allowed origin.

For a standalone detector:

```sh
docker compose -f infra/vision/compose.yaml -f infra/vision/compose.local.yaml up -d --build vision
```

For the root app stack, use `compose.vision.local.yaml` **instead of** `compose.vision.yaml`:

```sh
docker compose --env-file infra/vision/.env -f compose.yaml -f compose.vision.local.yaml up -d --build vision
```

This recreates only the detector. Its existing failed attempts stay failed until staff chooses **Retry for a new toss**. Keep the publisher running and wait for **Waiting for toss** before tossing. Neither command restarts the proxy or SRS. `/tmp` can be cleared on reboot; export the public CA again if the bind mount is missing. For another local certificate location, adjust the override's bind source. Linux Docker may also need `extra_hosts: ['host.docker.internal:host-gateway']`.

## 5. Enable a room

1. Configure Gemini above, or install and verify the YOLOX model using the training guide.
2. Configure the room's main SRS stream.
3. Between rounds, open **Edit settings → AI detection**.
4. Choose **AI suggestion · Staff confirms** first.
5. Set the crop around the landing surface using normalized percentages. The training frames must use the same crop. The preview highlights the selected area.
6. Save. Editing requires assigned-room access and `rooms.update`. Automatic mode also requires `rounds.settle`.

During betting, the detector does not connect or analyze frames. After the server closes betting, the console shows **Connecting**, then **Waiting for toss**. Wait for that readiness message, toss all three coins, and remove hands from the crop. A toss completed before readiness is not accepted; retry and toss again.

YOLOX proposals require observed motion followed by exactly three readable, separate, stationary coins for at least two seconds and ten processed frames. Coin confidence must be at least 0.90. Gemini instead checks local stillness before one image classification request and requires staff confirmation. An unreadable, upright/edge-standing, clipped, overlapping, or extra coin holds the round.

- **Staff mode:** review the annotated frame and majority, then use **Review and confirm result**. Confirmation rechecks live evidence and uses the existing permanent payout flow.
- **Automatic mode (YOLOX only):** the server displays a five-second countdown, continues checking the coins, and settles when the checks still pass. No admin browser is required for automatic settlement.
- **Stop detection:** cancels the current attempt and automatic countdown. It stays stopped until staff explicitly retries.
- **Retry for a new toss:** creates a new attempt. Wait for readiness and perform a new toss; static old coins cannot satisfy it.
- **Manual fallback:** the existing Kara/Krus buttons remain available. Confirm the observed three-coin majority; doing so invalidates pending AI work.

Movement or changed faces after a proposal, a disconnected feed, detector failure, source change, or application restart interrupts detection. Betting stays closed. Staff can retry or confirm manually. Attempts expire after three minutes, and abandoned service sessions release their media connections after 15 seconds without control polling.

## 6. Configuration reference

| Variable | Purpose/default |
| --- | --- |
| `COIN_DETECTOR_URL` | App-to-detector base URL; server only |
| `COIN_DETECTOR_TOKEN` | Shared random bearer token, at least 32 characters |
| `VISION_BACKEND` | Deployment-wide `yolox` (default) or `gemini` |
| `GEMINI_API_KEY` | Detector-only Google AI Studio API key; required for Gemini |
| `GEMINI_MODEL` | Gemini image-understanding model, default `gemini-3.5-flash-lite` |
| `VISION_STREAM_ORIGINS` | Exact allowed HTTPS media origins |
| `VISION_PORT` | Host loopback port, `8090` |
| `VISION_THREADS` | ONNX CPU threads, `2` |
| `VISION_MAX_SESSIONS` | Concurrent receivers, `4`; capacity must be measured |
| `VISION_CONFIDENCE` | Minimum coin score, `0.90`; lower values cannot bypass the server's 0.90 floor |
| `VISION_MOTION_FRACTION` | Global changed-pixel fraction, `0.005`; per-coin appearance checks also apply |
| `VISION_CA_FILE` | Optional mounted CA certificate path |
| `VISION_CONNECT_HOST` | Optional detector-only camera DNS destination, e.g. `host.docker.internal`; TLS still verifies the original stream hostname |
| `VISION_UID`, `VISION_GID` | Training container's filesystem identity |

The detector processes up to five latest frames per second and avoids a growing frame queue. CPU overload or processing lag interrupts the attempt. Multiple rooms share the available CPU, so measure before increasing concurrency.

## 7. Evidence, API and upgrades

Detection settings and attempt evidence are staff-only. SQLite/PostgreSQL store proposed coin boxes, backend, model identity, annotated JPEG, source, and state. YOLOX includes confidence scores and the model SHA-256. Gemini uses null confidence and stores the configured model, returned model version, capture time (Unix milliseconds), and SHA-256 of model/prompt/schema configuration; this digest is not a weights checksum. Activity logs distinguish manual, assisted, and automatic settlement. Automatic actions show **AI detector**. Only one payout can commit for a round.

Admin endpoints under `/api/admin/rooms/:id/detection`:

- `GET`: settings, readiness, backend capabilities (`supported_modes`), and latest current-round attempt. An unavailable detector returns null capabilities and `configured: false`.
- `PUT`: `{ mode: 'off' | 'staff' | 'automatic', roi: [x,y,width,height] }`; crop values are fractions, not percentages.
- `POST`: `{ action: 'retry' | 'stop' | 'confirm', round_number, attempt_id? }`; stop/confirm require the current attempt ID.
- `GET /image?attempt=...`: private annotated JPEG, requiring `rounds.settle`.

Manual settlement requests to the existing action endpoint now include `round_number`. Upgrade custom admin clients accordingly.

Stop the detector between rounds before replacing model files:

```sh
docker compose -f infra/vision/compose.yaml stop vision
cp infra/vision/output/export/coins.onnx infra/vision/models/coins.onnx
cp infra/vision/output/export/manifest.json infra/vision/models/manifest.json
docker compose -f infra/vision/compose.yaml up -d vision
```

Keep the previous model/manifest pair outside the active model directory for rollback. Deploy both files from the same export. Readiness verifies their checksum, class order, preprocessing, output layout, and input dimensions. Switching model files requires a restart.

To stop the service, use `docker compose -f infra/vision/compose.yaml down`. With the root overlay, use the same root Compose command used to start it. Do not delete datasets, checkpoints, app database volumes, or evidence during routine upgrades. Evidence remains in database backups until intentionally purged under your retention policy.

## 8. Verification and limits

```sh
npm run typecheck
npm test
npm run test:browser
docker compose -f infra/vision/compose.yaml run --rm vision python -m unittest discover -s tests -v
docker compose -f infra/vision/compose.yaml --profile training run --rm trainer python tests/smoke_training.py
```

The synthetic training check exercises CPU training, checkpoint resume, ONNX export, and inference. It does not train a usable coin model. API tests use a fake detector to check financial behavior; they do not establish image accuracy.

Run real-camera trials on the deployed host: all eight face combinations, spinning without translation, touching/overlapping coins, glare, hands, extra objects, lost frames, publisher restarts, source changes, cancellation, and repeated confirmation. Keep automatic mode off until the held-out footage and staff trials meet your operational requirements. Record wrong winners and rejected rounds separately.

Receiver timestamps detect stale delivery, not a camera that keeps encoding an old still image as fresh video. A single camera also cannot establish hidden coin faces or distinguish a deliberately replayed toss. Staff review remains the fallback. Measure actual latency, image accuracy, and room capacity; none is guaranteed by the software tests.

### Implementation verification

The implementation was checked on macOS with native Linux ARM64 containers and Linux AMD64 containers under emulation. Checks covered the app/browser flows, SQLite/PostgreSQL migrations and imports, synthetic H.264 reception over trusted TLS, dataset preparation, CPU training/resume, and ONNX export/inference. Native Ubuntu/Intel-host performance and real coin recognition still require deployment testing with your footage.
