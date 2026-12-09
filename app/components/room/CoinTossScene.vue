<script setup lang="ts">
import type { Room, Side } from "#shared/types/game";
import type { createCoinScene } from "~/utils/coinScene";

const props = defineProps<{
  room: Room;
  revealed: boolean;
  reducedMotion: boolean;
}>();
const emit = defineEmits<{ ready: [value: boolean] }>();
const host = ref<HTMLElement>();
const canvas = ref<HTMLCanvasElement>();
const artwork = ref<HTMLElement>();
const labels = ref<HTMLElement[]>([]);
const ready = ref(false);
let scene: ReturnType<typeof createCoinScene> | undefined;
let context: WebGL2RenderingContext | null | undefined;
let disposed = false;
let failed = false;
let frame = 0;
let visible = true;
let resizeObserver: ResizeObserver | undefined;
let intersectionObserver: IntersectionObserver | undefined;

function schedule() {
  if (disposed || failed || !scene || !visible || document.hidden || frame)
    return;
  frame = requestAnimationFrame(draw);
}
function fail() {
  if (failed) return;
  failed = true;
  cancelAnimationFrame(frame);
  frame = 0;
  ready.value = false;
  emit("ready", false);
  canvas.value?.removeEventListener("webglcontextlost", contextLost);
  if (scene) scene.dispose();
  else context?.getExtension("WEBGL_lose_context")?.loseContext();
  scene = undefined;
}
function draw() {
  frame = 0;
  if (!scene || disposed || failed || !visible || document.hidden) return;
  try {
    const at = Date.now();
    const result = scene.draw(props.room, at, props.reducedMotion);
    canvas.value!.dataset.motion = result.poses.some(
      (pose) => pose.phase === "tossing",
    )
      ? "tossing"
      : result.poses[0]!.phase;
    canvas.value!.dataset.phase = result.poses
      .map((pose) => pose.motion)
      .join(" ");
    if (props.revealed) {
      result.poses.forEach((pose, i) => {
        const label = labels.value[i];
        if (!label) return;
        label.style.left = `${pose.labelX}%`;
        label.style.top = `${pose.labelY}%`;
      });
    }
    if (!ready.value) {
      ready.value = true;
      emit("ready", true);
    }
    if (
      !props.reducedMotion &&
      result.poses.some((pose) => pose.phase !== "idle")
    )
      schedule();
  } catch {
    fail();
  }
}
function resize() {
  if (!host.value || !scene) return;
  const { width, height } = host.value.getBoundingClientRect();
  if (width < 1 || height < 1) return;
  scene.resize(width, height);
  schedule();
}
function contextLost(event: Event) {
  event.preventDefault();
  fail();
}
function visibilityChanged() {
  cancelAnimationFrame(frame);
  frame = 0;
  schedule();
}
async function faceImage(side: Side) {
  const source = artwork.value!.querySelector<SVGSVGElement>(`.coin-${side}`)!;
  const svg = source.cloneNode(true) as SVGSVGElement;
  svg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  // Crop to the reference's face circle; the mesh provides the coin's thickness.
  svg.setAttribute("viewBox", "6 4 108 108");
  svg.setAttribute("width", "512");
  svg.setAttribute("height", "512");
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`;
  await image.decode();
  return image;
}
watch(
  [() => props.room, () => props.reducedMotion, () => props.revealed],
  schedule,
  { flush: "post" },
);

onMounted(async () => {
  try {
    context = canvas.value?.getContext("webgl2", {
      antialias: true,
      alpha: false,
      powerPreference: "low-power",
    });
    if (!context) return;
    canvas.value!.addEventListener("webglcontextlost", contextLost);
    const [{ createCoinScene }, kara, krus] = await Promise.all([
      import("~/utils/coinScene"),
      faceImage("kara"),
      faceImage("krus"),
    ]);
    if (disposed || failed) {
      context.getExtension("WEBGL_lose_context")?.loseContext();
      return;
    }
    scene = createCoinScene(canvas.value!, context, { kara, krus });
    resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(host.value!);
    intersectionObserver = new IntersectionObserver(([entry]) => {
      visible = Boolean(entry?.isIntersecting);
      visibilityChanged();
    });
    intersectionObserver.observe(host.value!);
    document.addEventListener("visibilitychange", visibilityChanged);
    resize();
  } catch {
    if (!disposed) fail();
  }
});
onBeforeUnmount(() => {
  disposed = true;
  cancelAnimationFrame(frame);
  resizeObserver?.disconnect();
  intersectionObserver?.disconnect();
  document.removeEventListener("visibilitychange", visibilityChanged);
  canvas.value?.removeEventListener("webglcontextlost", contextLost);
  if (scene) scene.dispose();
  else context?.getExtension("WEBGL_lose_context")?.loseContext();
  scene = undefined;
});
</script>

<template>
  <div
    ref="host"
    class="coin-3d"
    :class="{ 'is-ready': ready }"
    aria-hidden="true"
  >
    <div ref="artwork" hidden>
      <CoinFace side="kara" />
      <CoinFace side="krus" />
    </div>
    <canvas
      ref="canvas"
      class="coin-3d-canvas"
      :class="{
        'is-concealed': reducedMotion && room.status === 'closed' && !revealed,
      }"
    />
    <span
      v-for="i in 3"
      v-show="revealed"
      :key="i"
      ref="labels"
      class="coin-3d-label"
      >{{ room.coin_faces?.[i - 1]?.toUpperCase() }}</span
    >
  </div>
</template>

<style scoped>
.coin-3d {
  position: absolute;
  inset: 0;
  opacity: 0;
  pointer-events: none;
}
.coin-3d.is-ready {
  opacity: 1;
}
.coin-3d-canvas {
  display: block;
  width: 100%;
  height: 100%;
  mask-image:
    linear-gradient(transparent, #000 18%, #000 92%, transparent),
    linear-gradient(to right, transparent, #000 7%, #000 93%, transparent);
  mask-composite: intersect;
}
.coin-3d-canvas.is-concealed {
  visibility: hidden;
}
.coin-3d-label {
  position: absolute;
  transform: translate(-50%, 0);
  color: #fff3d9;
  font-size: clamp(9px, 1.8cqw, 13px);
  font-weight: 700;
  text-shadow: 0 1px 4px #000;
}
@media (max-height: 699px) and (max-width: 560px) {
  :global(.is-compact-room .video-host:not(.is-fullscreen) .coin-3d-label) {
    display: none;
  }
}
</style>
