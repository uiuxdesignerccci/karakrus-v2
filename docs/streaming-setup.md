# Self-host SRS with Docker

The default stack runs SRS and a Caddy HTTPS proxy independently of Nuxt. OBS publishes both cameras directly through WHIP/WebRTC, and viewers receive live video through WHEP without server-side video re-encoding.

```text
Main camera → OBS H.264/Opus → WHIP → SRS → WHEP → live viewer
Staff camera → OBS H.264/Opus → WHIP → SRS → WHEP → muted staff viewer
```

SRS is pinned to a tested version 6 image digest; Caddy is version-pinned. FFmpeg comes from Debian Bookworm security repositories in the supplied Dockerfile. Save the built encoder image digest if identical binaries are required. The previous FFmpeg live encoders are available only through the `legacy-rtmp` Compose profile.

## 1. Prepare a Linux VPS

Use a Linux VPS with a reachable IPv4 address. Install [Docker Engine and Compose](https://docs.docker.com/engine/install/ubuntu/). Point an A record such as `stream.example.com` at it. Avoid an AAAA record unless IPv6 is configured and tested. Use DNS-only hosting initially: WebRTC media must reach SRS directly.

Size the server for measured concurrent viewer bandwidth, CPU, and memory. Direct WHIP/WHEP playback has no FFmpeg encoding worker. Capacity must be measured with the intended cameras, networks, and viewer count.

| Inbound port     | Purpose                                                |
| ---------------- | ------------------------------------------------------ |
| TCP 22           | SSH, restricted to administrators                      |
| TCP 80           | HTTPS certificate issuance and redirect                |
| TCP 443          | HTTPS WHEP playback, and authenticated WHIP publishing |
| UDP and TCP 8000 | WebRTC media, directly to SRS                          |

RTMP port 1935 remains bound **only to loopback** for rollback. SRS management port 1985 is not published. Verify exposure using the provider firewall and a remote port check; Docker publishing can bypass some host firewall rules.

## 2. Configure and start

From `infra/streaming`:

```sh
cp .env.example .env
openssl rand -hex 32
```

Copy the generated value into `WHIP_PUBLISH_TOKEN` in `.env`. Keep it private; the same value goes in each OBS instance's **Bearer Token** field. Never put it in room settings, playback URLs, source control, screenshots, or diagnostic output. Do not run `docker compose config` without `--quiet` when sharing output: expanded configuration contains the token.

```dotenv
PUBLIC_IP=YOUR_VPS_PUBLIC_IPV4
STREAM_HOST=stream.example.com
APP_ORIGIN=https://game.example.com
WHIP_PUBLISH_TOKEN=PASTE_YOUR_GENERATED_HEX_TOKEN
CHANNEL=room1
RTMP_PORT=1935
RTC_PORT=8000
HTTP_PORT=80
HTTPS_PORT=443
```

Keep the supplied `SRS_IMAGE` digest. `STREAM_HOST` has no scheme or path. `APP_ORIGIN` is the exact app origin, with any nonstandard port and no trailing slash. `CHANNEL` permits letters, numbers, underscores and hyphens. `PUBLIC_IP` must be reachable by broadcasters and viewers, not a Docker private address.

```sh
docker compose config --quiet
docker compose up -d --build
docker compose ps
docker compose logs --tail=50
```

Compose refuses to start without a nonempty publishing token. Caddy requires `Authorization: Bearer <token>` for WHIP POST and DELETE, including the session URL returned in `Location`. WHEP accepts playback POST only. Management APIs and other signaling routes remain private. Changing the token requires recreating the proxy and updating OBS; it does not revoke already established media sessions.

## 3. Publish from OBS

Use OBS with WHIP support (installed local version: 32.1.2). In **Settings → Stream**, choose **WHIP**:

```text
Service:      WHIP
Server:       https://stream.example.com/rtc/v1/whip/?app=live&stream=room1
Bearer Token: the WHIP_PUBLISH_TOKEN value from the server's .env
```

Use these starting settings in **Video**, **Output → Advanced → Streaming**, and **Advanced** as available for your selected encoder:

- One H.264 video layer; disable simulcast. Use a browser-compatible baseline/constrained-baseline profile where offered.
- Main camera: 1920×1080 at 30 fps, CBR around 5 Mbps. Staff camera: 1280×720 at 30 fps, around 2.5 Mbps.
- Opus audio at 48 kHz; keep an audio track, even if silent.
- One-second keyframe interval, zero B-frames, lookahead disabled, and **Stream Delay** disabled.
- Select the encoder's low-latency mode where offered. For x264, use `veryfast` with `zerolatency` tuning and `bframes=0`.

OBS encoders expose different controls; choose an H.264 encoder that supports these settings and confirm the actual output rather than assuming an unavailable toggle is applied. Capture-device buffering and OBS render-delay filters can also add delay; disable optional delay filters and device buffering where supported.

Click **Start Streaming**. The live player uses the OBS source resolution. See [OBS's WHIP guide](https://obsproject.com/kb/whip-streaming-guide) and [SRS WebRTC documentation](https://ossrs.net/lts/en-us/docs/v6/doc/webrtc).

## 4. Activate the room

In **Admin → Rooms → your room → Coin-toss streaming**, choose **SRS · Live only** and save:

```text
SRS WebRTC playback URL:
https://stream.example.com/rtc/v1/whep/?app=live&stream=room1
```

Publishing and playback use the same stream name, without `_live`. Playback URLs contain no publishing credentials. Main video starts muted and offers a mute/unmute button. Both feeds are live only, with no pause, rewind, seeking, or delayed fallback. Staff configuration is separate, below.

## 5. Verify before rollout

```sh
docker compose exec proxy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
docker compose logs --tail=50 srs proxy
docker stats --no-stream
```

With both real cameras broadcasting, test simultaneous live playback, autoplay/Play, Retry, main mute/unmute, staff mute enforcement, broadcaster restart, returning to a visible tab, and navigation cleanup. Confirm that pause, rewind, seeking, and delayed fallback controls are absent.

For the **under-one-second local target**, film a millisecond clock with each real camera and compare the clock to its displayed video using one photograph of both or synchronized clocks. Record startup-to-first-frame time separately. Take ten steady-playback observations per feed over five minutes; each feed passes when at least nine observations are below one second. Record browser, source settings, Docker resources, network, observations, and freezes. This is a target, not an established result or a guarantee over the internet. Browser WebRTC statistics and synthetic media tests alone do not measure full physical camera-to-screen delay.

For the opt-in application integration test, run from the repository root against a running stack with both OBS streams active:

```sh
STREAM_MEDIA_ORIGIN=https://localhost:18443 node tests/e2e/streaming-media.ts
```

Alternatively, on a disposable stack with no OBS publishers, provide its publishing token through `STREAM_MEDIA_PUBLISH_TOKEN` to create synthetic H.264/Opus WHIP publishers. The test checks publishing/deletion authorization, both live feeds, main audio controls, staff mute, and live-only playback. Keep the token out of shell history; inject it from a private environment. Synthetic checks do not establish real camera latency. External networks and physical Safari/iOS remain operator validation.

## Local Mac test

Use Docker Desktop. In `.env`, set `STREAM_HOST=localhost`, `APP_ORIGIN=http://localhost:3000` (or your exact app origin), `PUBLIC_IP` to the Mac's reachable LAN IPv4 address, a generated `WHIP_PUBLISH_TOKEN`, `HTTP_PORT=18080`, and `HTTPS_PORT=18443`. Choose an unused `RTC_PORT` if 8000 is occupied.

```sh
docker compose -f compose.yaml -f compose.local.yaml config --quiet
docker compose -f compose.yaml -f compose.local.yaml up -d --build
docker compose -f compose.yaml -f compose.local.yaml cp proxy:/data/caddy/pki/authorities/local/root.crt /tmp/kara-streaming-root.crt
```

The override uses Caddy's development CA. Import **only the public root certificate**, never its private key, into macOS Keychain Access and explicitly trust it for OBS and the browser. Restart those applications if needed. A successful `curl -k` diagnostic does not establish application trust. Do not disable verification in the application or OBS.

Local OBS publishing URLs:

```text
Main:  https://localhost:18443/rtc/v1/whip/?app=live&stream=room1
Staff: https://localhost:18443/rtc/v1/whip/?app=live&stream=room1_staff
```

Use the same private bearer token for both. Local room playback URLs:

```text
Main WHEP:  https://localhost:18443/rtc/v1/whep/?app=live&stream=room1
Staff WHEP: https://localhost:18443/rtc/v1/whep/?app=live&stream=room1_staff
```

Always include both `-f` flags for subsequent local Compose commands. `localhost` refers to the device opening the URL: phones and other computers need a reachable hostname, a valid trusted certificate for it, correct `APP_ORIGIN`, and reachable media ports. Merely changing the hostname in a playback URL is insufficient. Use the VPS setup for internet viewers.

### Publishing the local HTTPS endpoint through a tunnel

For a public endpoint such as `https://kk-cam.beespokedev.com`, use these room settings:

```text
Main WHEP:  https://kk-cam.beespokedev.com/rtc/v1/whep/?app=live&stream=room1
Staff WHEP: https://kk-cam.beespokedev.com/rtc/v1/whep/?app=live&stream=room1_staff
```

`APP_ORIGIN` must match the address used to open the game, not the camera endpoint. If the game opens at `http://localhost:3000`, keep that value; if it opens at a public HTTPS address, use that exact origin and recreate the proxy to apply the environment change. The tunnel's HTTPS origin connection must use the `localhost` TLS server name for the local Caddy configuration.

Check the browser's preflight using the actual game origin:

```sh
curl -i -X OPTIONS \
  -H 'Origin: http://localhost:3000' \
  -H 'Access-Control-Request-Method: POST' \
  -H 'Access-Control-Request-Headers: content-type' \
  'https://kk-cam.beespokedev.com/rtc/v1/whep/?app=live&stream=room1'
```

Expect HTTP 204 and `Access-Control-Allow-Origin` matching the game origin. After changing `routes.caddy`, reload the running proxy (from the repository root):

```sh
docker compose -f compose.yaml -f compose.streaming.yaml exec proxy \
  caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
```

An HTTPS tunnel carries signaling, but does not by itself make SRS's WebRTC media port reachable. A LAN `PUBLIC_IP` works only for viewers that can reach that LAN. Internet live playback needs a reachable public IPv4 in `PUBLIC_IP` and UDP/TCP `RTC_PORT` forwarded to SRS, or the VPS deployment above. Recreate SRS after changing its environment. Live playback requires reachable WebRTC media ports; there is no HTTPS-only delayed fallback.

## Switch an existing RTMP installation

During a maintenance window, back up the existing OBS settings and room playback URLs. Generate and set the token without replacing the existing `.env`. Stop both OBS publishers, then run from `infra/streaming`:

```sh
# Local Mac: include both files on every command.
docker compose -f compose.yaml -f compose.local.yaml --profile legacy-rtmp stop live staff-live
docker compose -f compose.yaml -f compose.local.yaml up -d --build --remove-orphans srs proxy
# srs.conf is bind-mounted; up alone does not apply its new contents.
docker compose -f compose.yaml -f compose.local.yaml restart srs
```

For the VPS, omit `-f compose.yaml -f compose.local.yaml`. Configure OBS WHIP as above, start both publishers, then replace only the two saved WHEP stream names (`room1_live` → `room1`, `room1_staff_live` → `room1_staff`) in the appropriate admin panels. Saved URLs are deliberately not rewritten at application startup, so unrelated or external streams remain intact. Verify both live feeds before reopening the room.

### Roll back to RTMP

Stop WHIP publishing. Start the legacy encoders:

```sh
docker compose -f compose.yaml -f compose.local.yaml --profile legacy-rtmp up -d --build live staff-live srs proxy
```

In both OBS instances choose **Custom**, H.264/AAC, and `rtmp://127.0.0.1:1935/live`, with stream keys `room1` and `room1_staff`. Restore WHEP streams `room1_live` and `room1_staff_live` in the admin panels. For remote OBS, tunnel loopback RTMP over SSH:

```sh
ssh -N -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 \
  -L 1935:127.0.0.1:1935 deploy@YOUR_VPS_PUBLIC_IPV4
```

Do not publish WHIP and RTMP to the same stream simultaneously. The legacy profile must be stopped explicitly during WHIP cutover; omitting the profile from `up` does not stop already running encoders.

## Add a live-only staff camera

Use a separate OBS instance/encoder for the staff camera with WHIP stream `room1_staff`, the same private bearer token, and the staff encoder settings above. No FFmpeg worker is needed in WHIP mode.

In **Admin → Rooms → your room → Staff streaming**, choose **SRS · Live only**, enter the staff WHEP URL, and save. Do not use the main `room1` URL for staff; that displays the same feed twice. A playback URL does not start a camera broadcast.

Staff video appears beside the coin video on desktop and phones. It stays muted, offers Play when autoplay is blocked and Retry after errors, and has no pause, rewind, seeking, or delayed fallback. Returning to a visible tab attempts to resume playback; operating systems can still suspend background media. **Off · Hidden** hides the panel and retains its URL. The two feeds remain independent and are not frame-synchronized.

## Add another channel

Publish a new WHIP stream such as `room2`, and configure its WHEP URL in that room. No additional encoder service is needed. Repeat capacity and latency tests.

## Operations and cost

```sh
docker compose logs --tail=100
docker compose restart srs
docker compose stop
docker compose up -d
```

Restarts interrupt playback. Back up `.env`, configurations, and image digests before upgrades. Test deliberately selected SRS versions. `docker compose build --pull` refreshes FFmpeg packages; recreate the encoder afterward. Certificate data lives in `caddy_data`; `docker compose down -v` deletes all stack volumes, including certificates, and is not a normal restart command.

Configure separate OBS recording for permanent files. A 5 Mbps main stream plus 2.5 Mbps staff stream uses about 750 Mbps for 100 simultaneous viewers before audio and protocol overhead. Measure actual throughput.

### Upgrade from the previous multi-source version

Deploy the app update and recreate the streaming services during a maintenance window. Existing SRS rooms keep their WHEP URLs and remain enabled. YouTube and legacy-video rooms switch to standby; configure their live WHEP URL and explicitly choose **SRS · Live only** to enable them. Old video URL columns remain stored for compatibility but are no longer exposed or played.

From `infra/streaming` (include the local override on Mac):

```sh
docker compose config --quiet
docker compose up -d --build --remove-orphans
docker compose restart srs
```

`--remove-orphans` removes the obsolete HLS container. If keeping the RTMP compatibility encoders, include `--profile legacy-rtmp` so they remain part of the active stack. Do not use `down -v`: existing media and certificate volumes must be preserved. Remove the unused `HLS_SEGMENTS` entry from the deployment environment. No stored-media deletion is required.

Public playback remains intentional. Publishing bearer authentication does not make playback private; room invitations, CORS, and unpredictable paths are not media authorization.

## Troubleshooting

| Symptom                             | Check                                                                        |
| ----------------------------------- | ---------------------------------------------------------------------------- |
| OBS WHIP returns 401                | Bearer Token matches `.env`; recreate proxy after token changes              |
| OBS TLS failure                     | Valid public certificate, or local CA trusted by OBS                         |
| WebRTC connects without media       | Candidate IP, UDP/TCP ports, Docker mappings, network restrictions           |
| All playback blocked                | Certificate trust, exact `APP_ORIGIN`, browser CORS errors                   |
| Delay grows / encoding falls behind | OBS encoding overload, source buffering, Docker CPU saturation, network loss |
| Playback after OBS restart fails    | Retry the live connection                                                    |

TCP is available when UDP is blocked; this stack does not include TURN. Restrictive networks can block both transports. A CDN or distributed WebRTC deployment requires separate scaling work.

References: [SRS Docker](https://ossrs.net/lts/en-us/docs/v6/doc/getting-started), [SRS WebRTC](https://ossrs.net/lts/en-us/docs/v6/doc/webrtc), [OBS WHIP](https://obsproject.com/kb/whip-streaming-guide).
