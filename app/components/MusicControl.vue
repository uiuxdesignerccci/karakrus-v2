<script setup lang="ts">
const { muted, volume, toggle, setVolume } = useBackgroundMusic();
const route = useRoute();
const root = ref<HTMLElement>();
const trigger = ref<HTMLButtonElement>();
const open = ref(false);
const mounted = ref(false);
const panelId = useId();
const silent = computed(
  () => mounted.value && (muted.value || volume.value === 0),
);
function outside(event: PointerEvent) {
  if (!root.value?.contains(event.target as Node)) open.value = false;
}
function escape() {
  open.value = false;
  trigger.value?.focus();
}
watch(
  () => route.fullPath,
  () => {
    open.value = false;
  },
);
onMounted(() => {
  mounted.value = true;
  document.addEventListener("pointerdown", outside);
});
onBeforeUnmount(() => document.removeEventListener("pointerdown", outside));
</script>

<template>
  <div ref="root" class="music-control" @keydown.esc.stop.prevent="escape">
    <button
      ref="trigger"
      type="button"
      class="theme-toggle"
      aria-label="Background music controls"
      title="Background music"
      :aria-expanded="open"
      :aria-controls="panelId"
      @click="open = !open"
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
        <path d="M9 18V5l12-2v13M9 9l12-2" />
        <ellipse cx="6" cy="18" rx="3" ry="3" />
        <ellipse cx="18" cy="16" rx="3" ry="3" />
        <path v-if="silent" d="m3 3 18 18" />
      </svg>
    </button>
    <div
      v-if="open"
      :id="panelId"
      class="music-panel"
      role="group"
      aria-label="Background music"
    >
      <div class="music-heading">
        <strong>Background music</strong>
        <button
          type="button"
          class="btn btn-ghost"
          data-music-mute
          :aria-label="
            muted ? 'Unmute background music' : 'Mute background music'
          "
          :aria-pressed="!muted"
          @click="toggle"
        >
          {{ muted ? "Unmute" : "Mute" }}
        </button>
      </div>
      <label class="music-volume">
        <span
          >Music volume <output>{{ volume }}%</output></span
        >
        <input
          type="range"
          min="0"
          max="100"
          step="1"
          :value="volume"
          aria-label="Background music volume"
          @input="setVolume(Number(($event.target as HTMLInputElement).value))"
        />
      </label>
    </div>
  </div>
</template>

<style scoped>
.music-control {
  position: relative;
  flex: none;
}
.music-panel {
  position: absolute;
  top: calc(100% + 10px);
  right: 0;
  z-index: 70;
  width: 260px;
  padding: 16px;
  border: 1px solid var(--line-strong);
  border-radius: 16px;
  background: var(--panel);
  box-shadow: var(--shadow);
  color: var(--text);
}
.music-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.music-heading strong {
  font-size: 13px;
}
.music-heading .btn {
  padding: 5px 8px;
  font-size: 12px;
}
.music-volume {
  display: grid;
  gap: 10px;
  margin-top: 16px;
  font-size: 13px;
}
.music-volume > span {
  display: flex;
  justify-content: space-between;
  gap: 12px;
}
.music-volume input {
  width: 100%;
  accent-color: var(--accent);
}
@media (max-width: 560px) {
  .music-panel {
    position: fixed;
    top: var(--header-h, 72px);
    right: 14px;
    width: min(260px, calc(100vw - 28px));
  }
}
</style>
