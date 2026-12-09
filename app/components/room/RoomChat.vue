<script setup lang="ts">
import type { User } from "#shared/types/game";

// Chat keeps the backend's full behaviour (live updates, reactions, muting, staff
// moderation); it sits inside the room rail and takes its colours from the theme.
defineProps<{ roomId: number; user: User | null }>();
const open = defineModel<boolean>('open', { default: true });
</script>

<template>
  <div class="rail-chat">
    <GameChat v-model:open="open" :room-id="roomId" :user="user" />
  </div>
</template>
