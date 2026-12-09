<script setup lang="ts">
const { user } = useAccount("player");
const { state, syncOwner, dismiss, clear } = useResultEffects();
const { play, stop } = useSound();
const visible = ref(false);
const queue = computed(() =>
  state.value.owner === user.value?.id ? state.value.queue : [],
);
const active = computed(() => (visible.value ? queue.value[0] : undefined));
const updateVisibility = () => {
  visible.value = document.visibilityState === "visible";
};
watch(
  [active, () => queue.value.map((effect) => effect.key)],
  () => {
    const pending = visible.value ? [active.value] : queue.value;
    for (const effect of pending) {
      if (!effect || effect.soundHandled) continue;
      effect.soundHandled = true;
      if (effect.summary.outcome === "win" || effect.summary.outcome === "loss")
        play(effect.summary.outcome);
    }
  },
  { flush: "post" },
);
function stopResults() {
  stop("win");
  stop("loss");
}
watch(
  () => user.value?.id,
  () => {
    stopResults();
    syncOwner();
  },
  { immediate: true, flush: "sync" },
);
onMounted(() => {
  updateVisibility();
  document.addEventListener("visibilitychange", updateVisibility);
});
onBeforeUnmount(() => {
  document.removeEventListener("visibilitychange", updateVisibility);
  stopResults();
  clear();
});
</script>

<template>
  <ClientOnly>
    <RoomOutcomeEffect
      v-if="active"
      :key="active.key"
      :summary="active.summary"
      :room-id="active.roomId"
      :room-label="active.roomLabel"
      @dismiss="dismiss(active.key)"
    />
  </ClientOnly>
</template>
