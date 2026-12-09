<script setup lang="ts">
import type { Room } from "#shared/types/game";
const props = defineProps<{ room: Room }>();
const staffActive = computed(() => props.room.staff_stream_provider === "srs");
const staffKey = computed(() =>
  JSON.stringify([props.room.id, props.room.staff_srs_whep_url]),
);
</script>
<template>
  <div v-if="room.game_mode === 'algorithm'" class="streams">
    <section class="stream" aria-label="Virtual table"><RoomCoinToss :room="room" /></section>
  </div>
  <div v-else class="streams" :class="{ 'streams-with-staff': staffActive }">
    <GameStream :room="room" />
    <section
      v-if="staffActive"
      class="stream staff-stream"
      data-provider="srs"
      aria-label="Staff stream"
    >
      <GameRtcPlayer
        :key="staffKey"
        :url="room.staff_srs_whep_url"
        :label="`${room.name} live staff stream`"
        staff
      />
      <div class="stream-label"><span class="live-dot" />STAFF</div>
    </section>
  </div>
</template>
