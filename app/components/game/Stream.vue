<script setup lang="ts">
import type { Room } from "#shared/types/game";
const props = defineProps<{ room: Room }>();
const sourceKey = computed(() =>
  JSON.stringify([props.room.id, props.room.srs_whep_url]),
);
const active = computed(() => props.room.stream_provider === "srs");
</script>
<template>
  <div class="stream" :data-provider="room.stream_provider">
    <GameRtcPlayer
      v-if="active"
      :key="sourceKey"
      :url="room.srs_whep_url"
      :label="`${room.name} live coin toss stream`"
    />
    <div v-else class="stream-empty">
      <div class="stream-orbit"><CoinFace side="kara" :size="72" /></div>
      <span class="eyebrow">YOUR FRONT-ROW SEAT</span>
      <h3>
        {{
          room.status === "break"
            ? "A moment to recharge."
            : room.final && room.status === "settled"
              ? "That’s a wrap."
              : "The table is getting ready."
        }}
      </h3>
      <p>
        {{
          room.status === "closed"
            ? "Betting is closed. Awaiting the host’s coin toss result."
            : "The host’s video will appear here once a stream is configured."
        }}
      </p>
    </div>
    <div class="stream-label">
      <span class="live-dot" />{{ active ? "HOST VIDEO" : "STREAM STANDBY" }}
    </div>
    <span class="stream-watermark"
      >kk / {{ String(room.id).padStart(2, "0") }}</span
    >
  </div>
</template>
