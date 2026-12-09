<script setup lang="ts">
import type { Room } from "#shared/types/game";
defineProps<{ room: Room }>();
</script>

<template>
  <div class="card player-requirement" role="status" aria-live="polite">
    <b
      >{{ room.joined_players }}/{{ room.min_players }} players counted this
      round</b
    >
    <span v-if="room.status === 'waiting_players'">
      Waiting for {{ room.players_needed }} more
      {{ room.players_needed === 1 ? "player" : "players" }}. Betting remains
      open.
    </span>
    <span
      v-else-if="
        room.players_needed > 0 && !['closed', 'settled'].includes(room.status)
      "
    >
      {{ room.players_needed }} more
      {{ room.players_needed === 1 ? "player" : "players" }} needed before
      tossing.
    </span>
    <span v-else-if="room.status === 'betting'"
      >Player requirement met. Betting countdown in progress.</span
    >
    <small>Players with bets in this round still count after leaving.</small>
  </div>
</template>

<style scoped>
.player-requirement {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 16px;
  padding: 12px 16px;
  margin-bottom: 12px;
}
.player-requirement span,
.player-requirement small {
  color: var(--muted);
}
</style>
