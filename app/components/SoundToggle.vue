<script setup lang="ts">
const { muted, toggle } = useSound();
// Async page hydration can finish after the app restores the saved preference.
const mounted = ref(false);
const isMuted = computed(() => mounted.value && muted.value);
onMounted(() => {
  mounted.value = true;
});
</script>

<template>
  <button
    type="button"
    class="theme-toggle sound-toggle"
    data-sound-toggle
    :aria-label="isMuted ? 'Unmute sound effects' : 'Mute sound effects'"
    :title="isMuted ? 'Unmute sound effects' : 'Mute sound effects'"
    :aria-pressed="!isMuted"
    @click="toggle"
  >
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M11 5 6 9H3v6h3l5 4Z" />
      <path v-if="isMuted" d="m16 9 6 6m0-6-6 6" />
      <path v-else d="M15 8a6 6 0 0 1 0 8M18 5a10 10 0 0 1 0 14" />
    </svg>
  </button>
</template>
