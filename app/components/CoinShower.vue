<script setup lang="ts">
withDefaults(defineProps<{ compact?: boolean }>(), { compact: false });
</script>

<template>
  <div
    class="coin-shower"
    :class="{ 'is-compact': compact }"
    aria-hidden="true"
  >
    <i
      v-for="coin in compact ? 8 : 24"
      :key="coin"
      class="reward-coin"
      :style="{
        '--coin-x': `${3 + ((coin * 37) % 94)}%`,
        '--coin-size': `${compact ? 12 + (coin % 3) * 3 : 24 + (coin % 4) * 6}px`,
        '--coin-drift': `${(coin % 2 ? 1 : -1) * (compact ? 12 : 24 + (coin % 5) * 12)}px`,
        '--coin-delay': `${(coin % 7) * (compact ? 45 : 110)}ms`,
        '--coin-flight': `${compact ? 950 + (coin % 3) * 100 : 1750 + (coin % 4) * 120}ms`,
        '--coin-tilt': `${(coin % 2 ? 1 : -1) * (18 + (coin % 4) * 15)}deg`,
      }"
      ><i class="reward-coin-face">K</i></i
    >
  </div>
</template>

<style scoped>
.coin-shower {
  --coin-drop: 115dvh;
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
  perspective: 650px;
}
.coin-shower.is-compact {
  --coin-drop: 165px;
}
.reward-coin {
  position: absolute;
  top: -55px;
  left: var(--coin-x);
  width: var(--coin-size);
  height: var(--coin-size);
  animation: reward-coin-fall var(--coin-flight)
    cubic-bezier(0.35, 0.05, 0.65, 1) var(--coin-delay) both;
}
.reward-coin-face {
  display: grid;
  place-items: center;
  width: 100%;
  height: 100%;
  border: 3px double #fff1af;
  border-radius: 50%;
  background: radial-gradient(
    circle at 30% 25%,
    #fff3ab,
    #ffc43e 45%,
    #f39817 80%
  );
  box-shadow:
    2px 3px 0 #a85b05,
    0 0 14px #ffc64a45;
  color: #a45c07;
  font: 800 calc(var(--coin-size) * 0.48)/1 var(--heading);
  text-shadow: 0 1px #ffe9a3;
  animation: reward-coin-spin 650ms linear var(--coin-delay) 4 both;
}
@keyframes reward-coin-fall {
  0% {
    transform: translate3d(0, -20px, 0) rotate(var(--coin-tilt));
    opacity: 0;
  }
  12% {
    opacity: 1;
  }
  82% {
    opacity: 1;
  }
  100% {
    transform: translate3d(var(--coin-drift), var(--coin-drop), 0)
      rotate(calc(var(--coin-tilt) + 160deg));
    opacity: 0;
  }
}
@keyframes reward-coin-spin {
  from {
    transform: rotateY(0);
  }
  to {
    transform: rotateY(360deg);
  }
}
@media (max-width: 860px) {
  .coin-shower:not(.is-compact) .reward-coin:nth-child(n + 15) {
    display: none;
  }
}
@media (prefers-reduced-motion: reduce) {
  .coin-shower {
    display: none;
  }
  .reward-coin,
  .reward-coin-face {
    animation: none;
  }
}
</style>
