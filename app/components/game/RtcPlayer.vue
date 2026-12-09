<script setup lang="ts">
const props = defineProps<{
  url: string;
  label: string;
  staff?: boolean;
  preview?: boolean;
}>();
const muted = ref(true);
const video = useTemplateRef<HTMLVideoElement>("video");
const error = ref(""),
  loading = ref(true),
  needsPlay = ref(false);
let cleanup: (() => void) | undefined;
let stopped = true;

async function connect() {
  cleanup?.();
  error.value = "";
  loading.value = true;
  needsPlay.value = false;
  const el = video.value;
  if (!el) return;
  if (!window.RTCPeerConnection) {
    loading.value = false;
    error.value = props.staff
      ? "Staff live video is unavailable in this browser."
      : "Live video is unavailable in this browser. WebRTC is required.";
    return;
  }
  const abort = new AbortController();
  const peer = new RTCPeerConnection();
  let disposed = false;
  const timeout = setTimeout(() => {
    if (!disposed && loading.value) {
      error.value = props.staff
        ? "The staff live connection timed out. Please retry."
        : "The live connection timed out. Please retry.";
      loading.value = false;
      abort.abort();
      peer.close();
    }
  }, 15000);
  function offline() {
    error.value = streamRequestError();
  }
  window.addEventListener("offline", offline);
  cleanup = () => {
    stopped = true;
    disposed = true;
    clearTimeout(timeout);
    abort.abort();
    peer.ontrack = null;
    peer.onconnectionstatechange = null;
    peer.close();
    el.srcObject = null;
    window.removeEventListener("offline", offline);
  };
  peer.ontrack = (event) => {
    if (!disposed)
      el.srcObject = event.streams[0] || new MediaStream([event.track]);
  };
  peer.onconnectionstatechange = () => {
    if (disposed) return;
    if (peer.connectionState === "failed") {
      loading.value = false;
      error.value = props.staff
        ? "Staff live video could not connect. Retry; the network may be blocking WebRTC."
        : "Live media could not connect. Retry; the network may be blocking WebRTC.";
    }
  };
  try {
    peer.addTransceiver("audio", { direction: "recvonly" });
    peer.addTransceiver("video", { direction: "recvonly" });
    await peer.setLocalDescription(await peer.createOffer());
    // SRS is ICE-lite; the offer can be sent without waiting for local candidates.
    if (disposed) return;
    const response = await fetch(props.url, {
      method: "POST",
      headers: { "Content-Type": "application/sdp" },
      body: peer.localDescription!.sdp,
      signal: abort.signal,
    });
    if (disposed) return;
    if (!response.ok) {
      error.value = streamRequestError(response.status);
      loading.value = false;
      peer.close();
      return;
    }
    const sdp = await response.text();
    if (disposed) return;
    await peer.setRemoteDescription({ type: "answer", sdp });
    if (!disposed) {
      stopped = false;
      try {
        await el.play();
      } catch {
        if (!disposed) {
          loading.value = false;
          needsPlay.value = true;
        }
      }
    }
  } catch {
    if (!disposed && !abort.signal.aborted) {
      loading.value = false;
      error.value = streamRequestError();
      peer.close();
    }
  }
}
function playing() {
  loading.value = false;
  needsPlay.value = false;
  error.value = "";
}
function pause() {
  if (!stopped && !error.value) void play();
}
async function play() {
  const el = video.value;
  if (!el || stopped) return;
  try {
    await el.play();
    if (video.value === el && !stopped) needsPlay.value = false;
  } catch {
    if (video.value === el && !stopped) needsPlay.value = true;
  }
}
function resumeLive() {
  if (document.visibilityState === "visible" && !error.value) void play();
}
function volumeChanged() {
  if (!video.value) return;
  if (props.staff || props.preview) video.value.muted = true;
  else muted.value = video.value.muted;
}
function toggleMuted() {
  if (video.value) video.value.muted = !video.value.muted;
}
onMounted(() => {
  void connect();
  document.addEventListener("visibilitychange", resumeLive);
});
onBeforeUnmount(() => {
  document.removeEventListener("visibilitychange", resumeLive);
  cleanup?.();
});
</script>
<template>
  <div class="stream-player">
    <video
      ref="video"
      :aria-label="label"
      autoplay
      :muted="staff || preview || muted"
      playsinline
      disablepictureinpicture
      disableremoteplayback
      @contextmenu.prevent
      @playing="playing"
      @pause="pause"
      @volumechange="volumeChanged"
    />
    <div v-if="!staff && !preview" class="stream-actions">
      <span>LIVE</span>
      <button type="button" class="btn btn-ghost small" @click="toggleMuted">
        {{ muted ? "Unmute" : "Mute" }}
      </button>
    </div>
    <div
      v-if="loading || error || needsPlay"
      class="stream-error"
      :role="error ? 'alert' : 'status'"
    >
      <p>
        {{
          error ||
          (needsPlay
            ? staff
              ? "Press Play to start staff video."
              : "Press Play to start the live video."
            : staff
              ? "Connecting to staff video…"
              : "Connecting to live video…")
        }}
      </p>
      <button
        v-if="needsPlay"
        type="button"
        class="btn btn-gold small"
        :aria-label="staff ? 'Play staff stream' : undefined"
        @click="play"
        >Play</button>
      <template v-if="error">
        <button
          type="button"
          class="btn btn-gold small"
          :aria-label="staff ? 'Retry staff stream' : undefined"
          @click="connect"
          >Retry</button>
      </template>
    </div>
  </div>
</template>
