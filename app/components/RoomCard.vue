<script setup lang="ts">
import type { LobbyRoom } from "#shared/types/game";

const props = defineProps<{ room: LobbyRoom }>();

const table = computed(() => String(props.room.id).padStart(2, "0"));
const pool = computed(() =>
  props.room.locked ? 0 : props.room.pool_kara + props.room.pool_krus,
);
const variant = computed(() =>
  props.room.id % 3 === 0 ? "kara" : props.room.id % 3 === 1 ? "both" : "krus",
);
const tagline = computed(
  () =>
    [
      "THE ORIGINAL EXPERIENCE",
      "WHEN THE NIGHT COMES ALIVE",
      "A SEAT ABOVE THE REST",
    ][props.room.id % 3],
);
</script>

<template>
  <NuxtLink
    v-if="!room.locked"
    :to="`/rooms/${room.id}`"
    class="room-card"
  >
    <div class="room-art" :class="`art-${variant}`">
      <StatusPill :status="room.status" :final="room.game_mode === 'live' && room.final" />
      <span class="room-table">TABLE / {{ table }}</span>
      <div class="room-coins">
        <CoinFace v-if="variant !== 'krus'" side="kara" :size="110" />
        <CoinFace v-if="variant !== 'kara'" side="krus" :size="110" />
      </div>
      <span class="room-tag">{{ tagline }}</span>
    </div>
    <div class="room-body">
      <div class="room-title">
        <h3>{{ room.name }}</h3>
        <span v-if="!room.locked && room.game_mode === 'algorithm'" class="tag">Virtual</span>
        <span v-if="room.visibility === 'vip'" class="tag">VIP</span>
      </div>
      <p class="muted">{{ room.subtitle }}</p>
      <div class="room-meta">
        <span>{{ room.players }} betting</span>
        <span>{{ formatCredits(room.min_bet) }} coins min.</span>
      </div>
      <div class="room-pool">
        <small>ROUND POOL</small>
        <b>{{ formatCredits(pool) }} coins</b>
      </div>
      <span class="btn btn-ghost room-enter">Join table</span>
    </div>
  </NuxtLink>
  <article v-else class="room-card is-locked">
    <div class="room-art art-both">
      <span class="pill pill-waiting">VIP · Invite only</span>
      <span class="room-table">TABLE / {{ table }}</span>
      <div class="room-coins"><CoinFace side="kara" :size="110" /></div>
      <span class="room-tag">BY INVITATION</span>
    </div>
    <div class="room-body">
      <div class="room-title">
        <h3>{{ room.name }}</h3>
      </div>
      <p class="muted">{{ room.subtitle }}</p>
      <p class="muted">An accepted invitation is required to enter this room.</p>
      <NuxtLink to="/invitations" class="btn btn-ghost room-enter"
        >View invitations</NuxtLink
      >
    </div>
  </article>
</template>
