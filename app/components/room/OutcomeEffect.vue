<script setup lang="ts">
import type { SettlementSummary } from "#shared/types/game";

const props = defineProps<{
  summary: SettlementSummary;
  roomId?: number;
  roomLabel?: string;
}>();
const emit = defineEmits<{ dismiss: [] }>();
const target = shallowRef<Element | null>(null);
const heading = computed(
  () =>
    ({ win: "You win", loss: "You lose", refund: "Bets refunded" })[
      props.summary.outcome
    ],
);
const description = computed(
  () =>
    ({
      win: "Your bet matched the winning side.",
      loss: "Your bets did not match this round.",
      refund: "Your stakes were returned.",
    })[props.summary.outcome],
);
let timer: ReturnType<typeof setTimeout>;
function fullscreenTarget() {
  const fullscreen = document.fullscreenElement;
  target.value =
    fullscreen && fullscreen !== document.documentElement
      ? fullscreen
      : document.body;
}
function escape(event: KeyboardEvent) {
  if (
    event.key !== "Escape" ||
    event.defaultPrevented ||
    document.querySelector('[aria-modal="true"]')
  )
    return;
  event.preventDefault();
  emit("dismiss");
}
onMounted(() => {
  fullscreenTarget();
  document.addEventListener("fullscreenchange", fullscreenTarget);
  window.addEventListener("keydown", escape, true);
  timer = setTimeout(() => emit("dismiss"), 3000);
});
onBeforeUnmount(() => {
  clearTimeout(timer);
  document.removeEventListener("fullscreenchange", fullscreenTarget);
  window.removeEventListener("keydown", escape, true);
});
</script>

<template>
  <Teleport v-if="target" :to="target">
    <section
      class="outcome-effect"
      :class="`outcome-${summary.outcome}`"
      :data-outcome="summary.outcome"
      :data-round="summary.round_number"
      :data-room="roomId"
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      <div
        v-if="summary.outcome === 'win'"
        class="outcome-particles outcome-celebration"
        aria-hidden="true"
      >
        <CoinShower />
      </div>
      <div
        v-else-if="summary.outcome === 'loss'"
        class="outcome-particles outcome-loss-scene"
        aria-hidden="true"
      >
        <span
          v-for="i in 2"
          :key="i"
          class="outcome-loss-ring"
          :style="{ animationDelay: `${(i - 1) * 240}ms` }"
        />
        <i
          v-for="i in 12"
          :key="i"
          class="outcome-loss-fragment"
          :style="{
            '--x': `${8 + ((i * 29) % 84)}%`,
            '--drift': `${(i % 2 ? 1 : -1) * (16 + i * 4)}px`,
            '--turn': `${(i % 2 ? 1 : -1) * (30 + i * 9)}deg`,
            '--delay': `${(i % 4) * 90}ms`,
          }"
        />
      </div>
      <div class="outcome-card">
        <button
          type="button"
          class="outcome-dismiss"
          aria-label="Dismiss result"
          @click="emit('dismiss')"
        >
          ×
        </button>
        <svg
          class="outcome-symbol"
          viewBox="0 0 64 64"
          fill="none"
          stroke="currentColor"
          stroke-width="3"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <template v-if="summary.outcome === 'win'">
            <ellipse cx="32" cy="25" rx="20" ry="12" />
            <path
              d="M12 25v23c0 12 40 12 40 0V25M12 37c0 12 40 12 40 0M25 17v16M39 17 25 25l14 8"
            />
          </template>
          <template v-else-if="summary.outcome === 'loss'">
            <circle cx="32" cy="32" r="23" />
            <path d="m24 24 16 16M40 24 24 40" />
          </template>
          <template v-else>
            <path
              d="M15 24a20 20 0 1 1-2 18M15 12v12h12M32 23v18M25 30l7-7 7 7"
            />
          </template>
        </svg>
        <p v-if="roomLabel" class="outcome-room">{{ roomLabel }}</p>
        <p class="outcome-round">
          Round #{{ summary.round_number }} ·
          {{ summary.result.toUpperCase() }} wins
        </p>
        <h2>{{ heading }}</h2>
        <p class="outcome-description">{{ description }}</p>
        <dl class="outcome-amounts">
          <div>
            <dt>Total bet</dt>
            <dd>{{ formatCredits(summary.amount) }} <small>coins</small></dd>
          </div>
          <div>
            <dt>Return</dt>
            <dd>{{ formatCredits(summary.payout) }} <small>coins</small></dd>
          </div>
        </dl>
      </div>
    </section>
  </Teleport>
</template>

<style scoped>
.outcome-effect {
  --accent: #ffc85a;
  --glow: #ffc85a38;
  position: fixed;
  inset: 0;
  z-index: 49;
  display: grid;
  place-items: center;
  padding: max(20px, env(safe-area-inset-top))
    max(16px, env(safe-area-inset-right)) max(20px, env(safe-area-inset-bottom))
    max(16px, env(safe-area-inset-left));
  pointer-events: none;
  isolation: isolate;
  animation: outcome-life 3s both;
}
.outcome-effect::before {
  content: "";
  position: absolute;
  inset: 0;
  z-index: -1;
  background: radial-gradient(ellipse at 50% 48%, var(--glow), transparent 72%);
}
.outcome-loss {
  --accent: #ff939b;
  --glow: #d1465740;
}
.outcome-refund {
  --accent: #c7bbff;
  --glow: #8a63ff30;
}
.outcome-card {
  position: relative;
  width: min(100%, 420px);
  padding: 28px 28px 24px;
  border: 1px solid color-mix(in srgb, var(--accent) 50%, transparent);
  border-radius: 26px;
  color: #fff;
  background: linear-gradient(145deg, #24183bf5, #120c20fa);
  text-align: center;
  box-shadow:
    0 20px 80px #10082080,
    0 0 50px var(--glow);
  animation: outcome-card-in 220ms ease-out both;
}
.outcome-dismiss {
  position: absolute;
  right: 8px;
  top: 8px;
  width: 40px;
  height: 40px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  color: #fff;
  background: transparent;
  font-size: 28px;
  cursor: pointer;
  pointer-events: auto;
}
.outcome-dismiss:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.outcome-symbol {
  width: 58px;
  height: 58px;
  color: var(--accent);
  margin: 0 auto 12px;
}
.outcome-room {
  margin: 0 0 6px;
  color: #f0deac;
  font-size: 13px;
  font-weight: 700;
  overflow-wrap: anywhere;
}
.outcome-round {
  margin: 0;
  font-size: 12px;
  letter-spacing: 0.06em;
  color: #d0c7df;
}
.outcome-card h2 {
  margin: 8px 0;
  font-size: clamp(32px, 6vw, 48px);
  line-height: 1.1;
  color: var(--accent);
}
.outcome-description {
  margin: 0;
  color: #dfd8e9;
  font-size: 14px;
}
.outcome-amounts {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
  margin: 24px 0 0;
  border-top: 1px solid #ffffff20;
  padding-top: 18px;
}
.outcome-amounts dt {
  color: #c6bdd5;
  font-size: 12px;
}
.outcome-amounts dd {
  margin: 4px 0 0;
  font-size: 23px;
  font-weight: 800;
  overflow-wrap: anywhere;
}
.outcome-amounts small {
  font-size: 11px;
  color: #c6bdd5;
}
.outcome-particles {
  position: absolute;
  inset: 0;
  overflow: hidden;
  z-index: -1;
}
.outcome-loss-ring {
  position: absolute;
  left: 50%;
  top: 48%;
  width: min(75vmin, 500px);
  aspect-ratio: 1;
  border: 2px solid #ff8090;
  border-radius: 50%;
  animation: outcome-loss-ripple 1400ms ease-out both;
}
.outcome-loss-fragment {
  position: absolute;
  left: var(--x);
  top: 28%;
  width: 5px;
  height: 16px;
  background: #c9596f;
  clip-path: polygon(0 0, 100% 25%, 60% 100%);
  animation: outcome-loss-fall 2100ms ease-in var(--delay) both;
}
.outcome-loss .outcome-card {
  animation: outcome-loss-card 420ms ease-out both;
}
.outcome-loss .outcome-symbol {
  animation: outcome-loss-symbol 600ms ease-out both;
}
@keyframes outcome-life {
  0%,
  100% {
    opacity: 0;
  }
  7%,
  87% {
    opacity: 1;
  }
}
@keyframes outcome-card-in {
  from {
    transform: translateY(12px) scale(0.96);
  }
  to {
    transform: translateY(0) scale(1);
  }
}
@keyframes outcome-loss-ripple {
  from {
    transform: translate(-50%, -50%) scale(0.8);
    opacity: 0.55;
  }
  to {
    transform: translate(-50%, -50%) scale(2.1);
    opacity: 0;
  }
}
@keyframes outcome-loss-fall {
  0% {
    transform: translate(0, -10px) rotate(0deg);
    opacity: 0;
  }
  15% {
    opacity: 0.65;
  }
  100% {
    transform: translate(var(--drift), 55dvh) rotate(var(--turn));
    opacity: 0;
  }
}
@keyframes outcome-loss-card {
  from {
    transform: translateY(-8px) scale(0.98);
  }
  65% {
    transform: translateY(3px) scale(1);
  }
  to {
    transform: translateY(0) scale(1);
  }
}
@keyframes outcome-loss-symbol {
  from {
    transform: scale(0.75);
    opacity: 0.3;
  }
  to {
    transform: scale(1);
    opacity: 1;
  }
}
@media (max-width: 860px) {
  .outcome-loss-fragment:nth-of-type(n + 9) {
    display: none;
  }
  .outcome-card {
    padding: 24px 20px;
  }
}
@media (max-height: 500px) {
  .outcome-card {
    padding: 16px 20px;
  }
  .outcome-symbol {
    width: 32px;
    height: 32px;
    margin-bottom: 4px;
  }
  .outcome-card h2 {
    font-size: 32px;
    margin: 4px 0;
  }
  .outcome-description {
    font-size: 12px;
  }
  .outcome-amounts {
    margin-top: 12px;
    padding-top: 10px;
  }
  .outcome-amounts dd {
    font-size: 20px;
    margin-top: 2px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .outcome-effect,
  .outcome-card,
  .outcome-loss .outcome-card,
  .outcome-loss .outcome-symbol {
    animation: none;
  }
  .outcome-particles {
    display: none;
  }
}
</style>
