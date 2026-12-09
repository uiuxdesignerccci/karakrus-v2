# Live video streaming

Open **Edit settings → Streaming** in a room to access its **Coin-toss streaming** panel supporting **Off · Standby** and **SRS · Live only**. A separate **Staff streaming** panel supports **Off · Hidden** and **SRS · Live only**. Each feed has its own save button. Room details are in a separate tab and remain locked during active rounds; streaming controls stay available to staff with the relevant stream permissions. Saving settings updates connected viewers, including during active rounds. It does not start a broadcast.

## Configure and publish

Follow [the streaming setup guide](streaming-setup.md) for Docker, HTTPS, OBS, local certificates, media ports, and the RTMP compatibility profile.

OBS publishes H.264/Opus directly through authenticated WHIP. For the default main channel:

```text
OBS server: https://stream.example.com/rtc/v1/whip/?app=live&stream=room1
Main WHEP:  https://stream.example.com/rtc/v1/whep/?app=live&stream=room1
Staff WHEP: https://stream.example.com/rtc/v1/whep/?app=live&stream=room1_staff
```

Enter only the WHEP playback URL in the relevant admin panel. Keep the publishing bearer token in OBS and the streaming server. Choose **SRS · Live only** and save. Choosing Off retains the URL. Ordinary room edits preserve independently saved streaming settings. New rooms start in standby.

The default stack runs SRS and Caddy, without an HLS encoder or media volume. The optional `legacy-rtmp` profile retains the previous live transcoding workers for RTMP publishers; its viewer output is still WebRTC. Direct WHIP publishing needs no FFmpeg worker. Additional channels need only their own publishing and playback stream names.

## Viewer behavior

Both feeds play live through WHEP at the source resolution. There are no native media controls, pause, rewind, seeking, quality selectors, or delayed-video fallback. The main feed starts muted and offers **Unmute/Mute**; staff stays muted. Staff appears beside the main feed on desktop and phones. Feeds are independent and are not frame-synchronized.

Blocked autoplay shows **Play**. Incidental pauses and returning to a visible tab attempt to resume live playback; browser or operating-system restrictions can still require Play. Errors offer **Retry**, which recreates the WebRTC connection. Unsupported WebRTC browsers show an error. Navigation, source changes, and disabling a feed cancel pending requests and close the previous connection.

Source changes restart playback; there is no position transfer or provider failover. Video does not alter server-authoritative betting deadlines. The under-one-second local latency target requires real-camera measurement following the setup guide and is not guaranteed across networks.

## API and persistence

`PUT /api/admin/rooms/:id/stream` requires admin access:

```json
{
  "stream_provider": "srs",
  "srs_whep_url": "https://stream.example.com/rtc/v1/whep/?app=live&stream=room1"
}
```

Allowed providers are `off` and `srs`. Activating SRS requires a nonempty HTTPS WHEP URL without embedded credentials or a fragment; Off permits an empty URL. URLs are limited to 2048 characters. Validation checks configuration syntax without contacting arbitrary URLs. Success returns `{ "ok": true }`, records an audit entry without the URL, and triggers the existing SSE/polling viewer update.

`PUT /api/admin/rooms/:id/staff-stream` uses `staff_stream_provider` and `staff_srs_whep_url` with the same validation. Room creation and ordinary room editing no longer configure video sources.

SQLite initialization and a PostgreSQL migration switch old `youtube` and `legacy` providers to `off`, preserving SRS and staff settings. Repeated initialization is safe. SQLite imports apply the same normalization; older databases without a provider default to Off even when a video URL exists. Obsolete `youtube_video_id` and `stream_url` columns remain for database/import compatibility but are excluded from room responses and public types.

Locked VIP lobby entries omit all streaming fields, and room detail requests check access. Playback URLs remain public at the supplied media server: room invitations and CORS do not provide media authorization or revoke URLs already obtained by a viewer.

## Checks and deployment

Run `npm run typecheck`, `npm test`, and `npm run test:browser`. Database integration tests require `TEST_DATABASE_URL`. The opt-in real-stack test is:

```sh
STREAM_MEDIA_ORIGIN=https://localhost:18443 node tests/e2e/streaming-media.ts
```

Provide active OBS publishers, or inject `STREAM_MEDIA_PUBLISH_TOKEN` privately on a disposable stack to use synthetic publishers. These tests do not establish physical-camera latency. Verify real OBS restarts, external networks, production capacity, and physical Safari/iOS separately.

See [upgrade instructions](streaming-setup.md#upgrade-from-the-previous-multi-source-version) to remove the obsolete HLS container without deleting stored volumes. This update does not deploy infrastructure or delete recordings.
