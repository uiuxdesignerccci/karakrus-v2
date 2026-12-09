<script setup lang="ts">
import type { Room, User, Side, Bet } from "#shared/types/game";
const props = defineProps<{
  closesAt: number | null;
  status: Room["status"];
}>();
const now = useState("clock", () => Date.now());
let timer: ReturnType<typeof setInterval>;
onMounted(() => {
  now.value = Date.now();
  timer = setInterval(() => {
    now.value = Date.now();
  }, 250);
});
onBeforeUnmount(() => clearInterval(timer));
const s = computed(() =>
  props.status === "betting"
    ? Math.max(0, Math.ceil(((props.closesAt || 0) - now.value) / 1000))
    : 0,
);
</script>
<template>
  <span v-if="status === 'waiting_players'">Waiting for players</span>
  <span v-else :class="s <= 5 && s > 0 ? 'urgent' : ''">
    {{ String(Math.floor(s / 60)).padStart(2, "0") }}:
    {{ String(s % 60).padStart(2, "0") }}
  </span>
</template>
