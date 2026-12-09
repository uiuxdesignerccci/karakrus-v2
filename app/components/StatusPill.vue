<script setup lang="ts">
import type { RoomStatus } from "#shared/types/game";

defineProps<{ status: RoomStatus; final?: number | boolean }>();
</script>

<template>
  <span class="pill" :class="`pill-${status}`">{{ statusLabel(status, final) }}</span>
</template>
