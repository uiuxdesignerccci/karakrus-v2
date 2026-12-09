<script setup lang="ts">
import type { NotificationKind } from "#shared/types/notifications";
import type { SettlementSummary } from "#shared/types/game";
defineProps<{
  kind: NotificationKind;
  outcome?: SettlementSummary["outcome"];
}>();
</script>

<template>
  <CoinShower v-if="kind === 'coins_received'" compact />
  <span
    class="notification-effect-icon"
    :class="[`effect-${kind}`, outcome ? `effect-${outcome}` : '']"
    :data-effect="kind"
    aria-hidden="true"
  >
    <svg
      viewBox="0 0 24 24"
      width="24"
      height="24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.8"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <template v-if="kind === 'invitation'">
        <path d="M3 10v10h18V10M3 10l9 6 9-6" />
        <path class="notification-envelope-flap" d="m3 10 9-7 9 7" />
      </template>
      <template v-else-if="kind === 'room_created'">
        <rect x="4" y="3" width="16" height="18" rx="3" />
        <path d="M9 21v-7h6v7M8 7h8M8 10h8" />
      </template>
      <template v-else-if="kind === 'final_round'">
        <circle cx="12" cy="13" r="8" />
        <path d="M12 9v4l3 2M9 2h6M12 2v3" />
      </template>
      <template v-else-if="kind === 'room_ended'">
        <circle cx="12" cy="12" r="9" />
        <path class="notification-check" d="m8 12 3 3 5-6" />
      </template>
      <template v-else-if="kind === 'access_changed'">
        <path d="M12 3 4 6v6c0 5 8 9 8 9s8-4 8-9V6zM8 12h8" />
      </template>
      <template v-else-if="kind === 'bet_result' && outcome === 'loss'">
        <circle cx="12" cy="12" r="9" />
        <path d="m9 9 6 6M15 9l-6 6" />
      </template>
      <template v-else-if="kind === 'bet_result' && outcome === 'refund'">
        <path d="M4 9a8 8 0 1 1-1 7M4 3v6h6M12 8v8M9 11l3-3 3 3" />
      </template>
      <template v-else>
        <ellipse cx="12" cy="6" rx="8" ry="3" />
        <path d="M4 6v5c0 4 16 4 16 0V6M4 11v5c0 4 16 4 16 0v-5" />
      </template>
    </svg>
  </span>
</template>

<style scoped>
.notification-effect-icon {
  position: relative;
  z-index: 1;
  display: grid;
  place-items: center;
  flex: 0 0 38px;
  height: 38px;
  border-radius: 12px;
  color: var(--accent);
  background: var(--accent-soft);
}
.effect-coins_received,
.effect-win {
  color: var(--orange-ink);
  background: var(--orange-soft);
}
.effect-loss {
  color: var(--danger);
  background: color-mix(in srgb, var(--danger) 12%, var(--panel));
}
.effect-room_ended {
  color: var(--green);
  background: color-mix(in srgb, var(--green) 12%, var(--panel));
}
.effect-access_changed {
  color: var(--muted);
  background: var(--panel-2);
}
.effect-room_created svg,
.effect-access_changed svg,
.effect-coins_received svg {
  animation: notification-icon-appear 650ms ease-out both;
}
.effect-invitation .notification-envelope-flap {
  transform-origin: 50% 42%;
  animation: notification-envelope-open 850ms ease-out both;
}
.effect-final_round svg {
  animation: notification-clock-pulse 900ms ease-out both;
}
.notification-check {
  stroke-dasharray: 15;
  animation: notification-check-in 700ms ease-out both;
}
@keyframes notification-icon-appear {
  from {
    transform: translateY(5px) scale(0.65);
    opacity: 0.2;
  }
  to {
    transform: translateY(0) scale(1);
    opacity: 1;
  }
}
@keyframes notification-envelope-open {
  0% {
    transform: scaleY(-0.5);
  }
  65% {
    transform: scaleY(1.15);
  }
  100% {
    transform: scaleY(1);
  }
}
@keyframes notification-clock-pulse {
  0%,
  100% {
    transform: scale(1);
  }
  40% {
    transform: scale(1.2);
  }
}
@keyframes notification-check-in {
  from {
    stroke-dashoffset: 15;
  }
  to {
    stroke-dashoffset: 0;
  }
}
@media (prefers-reduced-motion: reduce) {
  .notification-effect-icon svg,
  .notification-effect-icon .notification-envelope-flap,
  .notification-effect-icon .notification-check {
    animation: none;
  }
}
</style>
