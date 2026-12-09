<script setup lang="ts">
import type { Room } from "#shared/types/game";
import { COIN_RADIUS, coinMotionProfile } from "~/utils/coinMotion";

const props = defineProps<{ room: Room }>();
const now = ref(Date.now());
const animationOffset = ref(0);
const threeReady = ref(false);
const reducedMotion = ref(false);
let motionQuery: MediaQueryList;
const updateMotion = () => {
  reducedMotion.value = motionQuery.matches;
  syncAnimation();
};
const paths = [
  { x: 26, y: 48 },
  { x: 50, y: 70 },
  { x: 74, y: 40 },
];
const motionProfiles = computed(() =>
  [0, 1, 2].map((i) => coinMotionProfile(props.room, i)),
);
const coinStyles = computed(() => {
  const duration = Math.max(
    1,
    (props.room.toss_reveals_at ?? 0) - (props.room.toss_started_at ?? 0),
  );
  return motionProfiles.value.map((profile) => {
    const path = paths[profile.lane]!;
    return {
      left: `${path.x}%`,
      top: `${path.y}%`,
      "--from-x": `${(profile.fromX / (COIN_RADIUS * 2)) * 100}%`,
      "--from-y": `${(profile.fromZ / (COIN_RADIUS * 2)) * 100}%`,
      "--turn": `${(profile.yaw * 180) / Math.PI}deg`,
      "--disc-turn": `${(profile.finalSpin * 180) / Math.PI}deg`,
      "--lift": profile.height / 3.6,
      "--flight-duration": `${duration * profile.duration}ms`,
      "--flight-delay": `-${animationOffset.value}ms`,
    };
  });
});
const syncAnimation = () => {
  animationOffset.value = Math.max(
    0,
    Date.now() - (props.room.toss_started_at ?? Date.now()),
  );
};
function rendererReady(ready: boolean) {
  threeReady.value = ready;
  if (!ready) syncAnimation();
}
watch(() => props.room.toss_started_at, syncAnimation);
let timer: ReturnType<typeof setInterval>;
onMounted(() => {
  now.value = Date.now();
  syncAnimation();
  motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  updateMotion();
  motionQuery.addEventListener("change", updateMotion);
  timer = setInterval(() => (now.value = Date.now()), 100);
});
onBeforeUnmount(() => {
  clearInterval(timer);
  motionQuery?.removeEventListener("change", updateMotion);
});
const revealed = computed(() =>
  Boolean(
    props.room.coin_faces &&
    (props.room.status === "settled" ||
      (props.room.status === "closed" &&
        now.value >= (props.room.toss_reveals_at ?? Infinity))),
  ),
);
const tossing = computed(
  () => props.room.status === "closed" && !revealed.value,
);
const winner = computed(
  () =>
    props.room.result ??
    (revealed.value && props.room.coin_faces
      ? props.room.coin_faces.filter((side) => side === "kara").length >= 2
        ? "kara"
        : "krus"
      : null),
);
const countdown = computed(() => {
  const deadline =
    props.room.status === "betting"
      ? props.room.closes_at
      : props.room.next_round_at;
  return Math.max(0, Math.ceil(((deadline ?? now.value) - now.value) / 1000));
});
const message = computed(() => {
  if (props.room.status === "waiting_players") return `Waiting for ${props.room.players_needed} more ${props.room.players_needed === 1 ? 'player' : 'players'}. Betting remains open.`;
  if (props.room.status === "betting")
    return `Betting closes in ${countdown.value}s`;
  if (tossing.value) return "Tossing three coins…";
  if (revealed.value)
    return props.room.status === "settled"
      ? `${winner.value?.toUpperCase()} wins`
      : `Result: ${winner.value?.toUpperCase()}`;
  if (props.room.status === "break") return "The table is on a break";
  return "Waiting for betting to open";
});
</script>

<template>
  <div
    class="coin-toss-stage"
    :class="{
      'is-tossing': tossing,
      'is-3d': threeReady,
      'is-awaiting-faces': room.status === 'closed' && !room.coin_faces,
    }"
    aria-label="Virtual coin toss"
  >
    <span class="toss-mode">VIRTUAL TOSS · THREE COINS</span>
    <div
      class="toss-coins"
      :class="{ 'has-3d': threeReady && !(reducedMotion && tossing) }"
      aria-hidden="true"
    >
      <RoomCoinTossScene
        :room="room"
        :revealed="revealed"
        :reduced-motion="reducedMotion"
        @ready="rendererReady"
      />
      <div class="toss-table" :key="`${room.id}:${room.round_number}`">
        <div
          v-for="i in 3"
          :key="i"
          class="toss-coin"
          :class="{ 'is-roller': motionProfiles[i - 1]?.rolling }"
          :style="coinStyles[i - 1]"
        >
          <div class="toss-travel">
            <div class="toss-shadow" />
            <div class="toss-spinner">
              <div class="toss-disc">
                <div class="toss-rim" />
                <div class="toss-face toss-front">
                  <CoinFace :side="room.coin_faces?.[i - 1] ?? 'kara'" />
                </div>
                <div class="toss-face toss-back">
                  <CoinFace
                    :side="
                      room.coin_faces?.[i - 1] === 'krus' ? 'kara' : 'krus'
                    "
                  />
                </div>
              </div>
            </div>
            <span v-if="revealed" class="toss-face-name">{{
              room.coin_faces?.[i - 1]?.toUpperCase()
            }}</span>
          </div>
        </div>
      </div>
    </div>
    <p class="toss-result" role="status" aria-live="polite">
      {{ message }}
      <span v-if="revealed" class="sr-only"
        >. Coins: {{ room.coin_faces?.join(", ") }}.</span
      >
    </p>
    <p class="toss-next" role="timer" aria-live="off">
      <template v-if="room.final && room.status === 'settled'"
        >Final round complete · waiting for staff</template
      >
      <template v-else-if="room.next_round_at"
        >Next betting window in {{ countdown }}s</template
      >
      <template v-else-if="room.status === 'settled'">Round complete</template>
      <template v-else>Two or more matching faces win</template>
    </p>
  </div>
</template>

<style scoped>
.coin-toss-stage {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: clamp(4px, 1.4cqw, 12px);
  padding: 38px 12px 16px;
  overflow: hidden;
  color: white;
  background: radial-gradient(ellipse at 50% 35%, #5933a2, #1c0c43 85%);
  text-align: center;
  container-type: inline-size;
}
.toss-mode {
  flex-shrink: 0;
  font-size: clamp(9px, 1.8cqw, 13px);
  letter-spacing: 0.14em;
  opacity: 0.8;
}
.coin-toss-stage.is-3d {
  background: #150d25;
}
.toss-coins {
  --table-tilt: 48deg;
  position: relative;
  flex: 1;
  width: min(100%, 720px);
  min-height: 0;
  max-height: 400px;
  margin-block: auto;
  container-type: size;
  perspective: 900px;
  perspective-origin: 50% 40%;
}
.toss-table {
  position: absolute;
  inset: 0;
  border: 3px solid #a982df70;
  border-radius: 12%;
  background:
    radial-gradient(ellipse at 50% 35%, #8c59d240, #25105090),
    repeating-linear-gradient(35deg, #593398 0 1px, #573195 1px 3px);
  box-shadow:
    0 8px 0 #23103d,
    0 12px 18px #10051c60,
    inset 0 0 0 5px #b892ed20;
  transform: rotateX(var(--table-tilt));
  transform-style: preserve-3d;
}
.has-3d .toss-table {
  display: none;
}
.toss-coin {
  --coin-size: clamp(24px, min(17cqw, 35cqh), 104px);
  --toss-height: calc(min(25cqw, 85cqh) * var(--lift));
  position: absolute;
  width: var(--coin-size);
  aspect-ratio: 1;
  transform: translate(-50%, -50%);
  transform-style: preserve-3d;
}
.toss-travel {
  width: 100%;
  height: 100%;
  transform-style: preserve-3d;
}
.toss-spinner {
  position: relative;
  width: 100%;
  height: 100%;
  transform: rotateZ(var(--turn));
  transform-style: preserve-3d;
}
.toss-disc {
  position: relative;
  width: 100%;
  height: 100%;
  transform-style: preserve-3d;
  transform: rotateZ(var(--disc-turn));
}
.toss-rim,
.toss-face {
  position: absolute;
  inset: 0;
  backface-visibility: hidden;
}
.toss-rim {
  inset: 5%;
  border-radius: 50%;
  background: #c99242;
  backface-visibility: visible;
}
.toss-front {
  transform: translateZ(2px);
}
.toss-face :deep(svg) {
  display: block;
  width: 100%;
  height: 100%;
}
.toss-back {
  transform: rotateY(180deg) translateZ(2px);
}
.toss-shadow {
  position: absolute;
  inset: 4%;
  border-radius: 50%;
  background: radial-gradient(ellipse, #10051c99 30%, #10051c00 72%);
  transform: translateY(8%) translateZ(0.5px) scale(1.12);
}
.toss-face-name {
  position: absolute;
  top: calc(100% + 4px);
  left: -15%;
  width: 130%;
  font-size: clamp(9px, 1.8cqw, 13px);
  font-weight: 700;
  transform: rotateX(calc(-1 * var(--table-tilt)));
  transform-origin: 50% 0;
}
.is-tossing .toss-travel {
  animation: coin-scatter var(--flight-duration) linear var(--flight-delay) both;
}
.is-tossing .toss-spinner {
  animation: coin-drop-bounce var(--flight-duration) linear var(--flight-delay)
    both;
}
.is-tossing .is-roller .toss-spinner {
  animation-name: coin-drop-roll;
}
.is-tossing .toss-disc {
  animation: coin-disc-spin var(--flight-duration) linear var(--flight-delay)
    both;
}
.is-tossing .toss-shadow {
  animation: coin-shadow var(--flight-duration) linear var(--flight-delay) both;
}
.toss-result {
  flex-shrink: 0;
  margin: 0;
  font-size: clamp(14px, 3.8cqw, 30px);
  font-weight: 800;
  line-height: 1.2;
}
.toss-next {
  flex-shrink: 0;
  margin: 0;
  font-size: clamp(10px, 2cqw, 14px);
  opacity: 0.8;
}
@keyframes coin-scatter {
  0%,
  58% {
    transform: translate(var(--from-x), var(--from-y));
  }
  72% {
    transform: translate(
      calc(var(--from-x) * 0.15),
      calc(var(--from-y) * 0.15)
    );
  }
  86%,
  100% {
    transform: translate(0, 0);
  }
}
@keyframes coin-drop-bounce {
  0% {
    transform: translateZ(var(--toss-height)) rotateX(20deg)
      rotateZ(var(--turn));
    animation-timing-function: ease-in;
  }
  22% {
    transform: translateZ(calc(var(--coin-size) * 0.2)) rotateX(384deg)
      rotateZ(var(--turn));
    animation-timing-function: ease-out;
  }
  32% {
    transform: translateZ(
        calc(var(--coin-size) * 0.5 + var(--toss-height) * 0.24)
      )
      rotateX(530deg) rotateZ(var(--turn));
    animation-timing-function: ease-in;
  }
  43% {
    transform: translateZ(calc(var(--coin-size) * 0.16)) rotateX(738deg)
      rotateZ(var(--turn));
    animation-timing-function: ease-out;
  }
  50% {
    transform: translateZ(
        calc(var(--coin-size) * 0.5 + var(--toss-height) * 0.08)
      )
      rotateX(900deg) rotateZ(var(--turn));
    animation-timing-function: ease-in;
  }
  58% {
    transform: translateZ(calc(var(--coin-size) * 0.12)) rotateX(1094deg)
      rotateZ(var(--turn));
  }
  72% {
    transform: translateZ(calc(var(--coin-size) * 0.1)) rotateX(1070deg)
      rotateZ(calc(var(--turn) + 8deg));
  }
  86% {
    transform: translateZ(calc(var(--coin-size) * 0.03)) rotateX(1084deg)
      rotateZ(calc(var(--turn) - 1deg));
  }
  100% {
    transform: translateZ(0) rotateX(1080deg) rotateZ(var(--turn));
  }
}
@keyframes coin-drop-roll {
  0% {
    transform: translateZ(var(--toss-height)) rotateX(20deg)
      rotateZ(var(--turn));
    animation-timing-function: ease-in;
  }
  22% {
    transform: translateZ(calc(var(--coin-size) * 0.2)) rotateX(384deg)
      rotateZ(var(--turn));
    animation-timing-function: ease-out;
  }
  32% {
    transform: translateZ(
        calc(var(--coin-size) * 0.5 + var(--toss-height) * 0.24)
      )
      rotateX(530deg) rotateZ(var(--turn));
    animation-timing-function: ease-in;
  }
  43% {
    transform: translateZ(calc(var(--coin-size) * 0.16)) rotateX(738deg)
      rotateZ(var(--turn));
    animation-timing-function: ease-out;
  }
  50% {
    transform: translateZ(
        calc(var(--coin-size) * 0.5 + var(--toss-height) * 0.08)
      )
      rotateX(990deg) rotateZ(var(--turn));
    animation-timing-function: ease-in;
  }
  58% {
    transform: translateZ(calc(var(--coin-size) * 0.5)) rotateX(1170deg)
      rotateZ(var(--turn));
  }
  72% {
    transform: translateZ(calc(var(--coin-size) * 0.5)) rotateX(1166deg)
      rotateZ(calc(var(--turn) + 8deg));
  }
  86% {
    transform: translateZ(calc(var(--coin-size) * 0.5)) rotateX(1174deg)
      rotateZ(calc(var(--turn) + 14deg));
  }
  100% {
    transform: translateZ(0) rotateX(1080deg) rotateZ(var(--turn));
  }
}
@keyframes coin-disc-spin {
  0% {
    transform: rotateZ(0deg);
  }
  58% {
    transform: rotateZ(414deg);
  }
  86%,
  100% {
    transform: rotateZ(var(--disc-turn));
  }
}
.is-awaiting-faces .toss-coin .toss-spinner {
  animation: coin-await 600ms linear infinite;
}
.is-awaiting-faces .toss-face {
  visibility: hidden;
}
@keyframes coin-await {
  from {
    transform: translateZ(calc(var(--coin-size) * 0.5)) rotateX(90deg)
      rotateZ(0deg);
  }
  to {
    transform: translateZ(calc(var(--coin-size) * 0.5)) rotateX(90deg)
      rotateZ(360deg);
  }
}
@keyframes coin-shadow {
  0% {
    transform: translateY(8%) translateZ(0.5px) scale(1.35);
    opacity: 0.15;
  }
  22%,
  43%,
  58%,
  86%,
  100% {
    transform: translateY(8%) translateZ(0.5px) scale(1.12);
    opacity: 0.9;
  }
  32% {
    transform: translateY(8%) translateZ(0.5px) scale(1.25);
    opacity: 0.4;
  }
  50% {
    transform: translateY(8%) translateZ(0.5px) scale(1.16);
    opacity: 0.65;
  }
}
@media (prefers-reduced-motion: reduce) {
  .is-tossing .toss-travel,
  .is-tossing .toss-spinner,
  .is-tossing .is-roller .toss-spinner,
  .is-tossing .toss-shadow,
  .is-tossing .toss-disc,
  .is-awaiting-faces .toss-coin .toss-spinner {
    animation: none;
  }
  .is-tossing .toss-face {
    visibility: hidden;
  }
}
@media (max-height: 699px) and (max-width: 560px) {
  :global(.is-compact-room .video-host:not(.is-fullscreen) .coin-toss-stage) {
    padding: 4px 8px;
    gap: 2px;
  }
  :global(.is-compact-room .video-host:not(.is-fullscreen) .toss-mode),
  :global(.is-compact-room .video-host:not(.is-fullscreen) .toss-face-name),
  :global(.is-compact-room .video-host:not(.is-fullscreen) .toss-next),
  :global(
    .is-compact-room .video-host.is-algorithm:not(.is-fullscreen) .live-badge
  ) {
    display: none;
  }
}
</style>
