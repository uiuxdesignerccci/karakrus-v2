<script setup lang="ts">
import type { Room } from "#shared/types/game";
import type {
  DetectionMode,
  DetectionRoi,
  RoomDetection,
} from "#shared/types/detection";
const props = defineProps<{ room: Room; reload: () => void }>();
const api = useApi("admin");
const { allowed } = usePermissions();
const state = reactive({
  mode: "off" as DetectionMode,
  crop: [0, 0, 100, 100],
});
const configured = ref(false),
  automaticSupported = ref(false),
  gemini = ref(false),
  busy = ref(false),
  error = ref(""),
  saved = ref(false);
const locked = computed(() =>
  ["betting", "closed"].includes(props.room.status),
);
const labels = ["Left (%)", "Top (%)", "Width (%)", "Height (%)"];
onMounted(async () => {
  try {
    const result = await api<RoomDetection>(
      `/admin/rooms/${props.room.id}/detection`,
    );
    state.mode = result.settings.mode;
    state.crop = result.settings.roi.map((n) => n * 100);
    configured.value = result.configured;
    automaticSupported.value =
      result.capabilities?.supported_modes.includes("automatic") === true;
    gemini.value = result.capabilities?.backend === "gemini";
  } catch (e) {
    error.value = errorMessage(e);
  }
});
async function save() {
  busy.value = true;
  error.value = "";
  saved.value = false;
  try {
    await api(`/admin/rooms/${props.room.id}/detection`, {
      method: "PUT",
      body: {
        mode: state.mode,
        roi: state.crop.map((n) => Number(n) / 100) as DetectionRoi,
      },
    });
    saved.value = true;
    props.reload();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <section aria-label="AI detection settings" class="stack">
    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    <p v-if="!configured" class="fine">The coin detector is not configured. Configure it using the coin-detection setup guide before enabling detection.</p>
    <p class="muted">Detection connects after betting closes. Wait for “Waiting for toss” before tossing all three coins. José Rizal is Kara; Waling-waling/BSP is Krus.</p>
    <p v-if="locked" class="muted">Detection settings can be changed after this round finishes.</p>
    <p v-if="gemini" class="muted">Gemini analyzes one settled image per toss. Review all three coin faces before confirming. Automatic settlement is unavailable with Gemini.</p>
    <p v-if="saved" role="status" class="form-ok">Detection settings saved.</p>
    <form class="form" @submit.prevent="save">
      <fieldset class="bare" :disabled="busy || locked">
        <label>
          Result detection
          <select v-model="state.mode">
            <option value="off">Off · Manual result</option>
            <option value="staff" :disabled="!configured">AI suggestion · Staff confirms</option>
            <option value="automatic" :disabled="!configured || !automaticSupported || !allowed('rounds.settle')">Automatic · Five-second review</option>
          </select>
        </label>
        <p v-if="state.mode === 'automatic'" class="fine">A valid result settles automatically after five seconds. Staff can stop it. Unclear results remain closed for staff review.</p>
        <div v-if="room.stream_provider === 'srs'" class="coin-crop-preview">
          <GameRtcPlayer :url="room.srs_whep_url" :label="`${room.name} detection crop preview`" preview />
          <div class="crop-box" :style="{ left: `${state.crop[0]}%`, top: `${state.crop[1]}%`, width: `${state.crop[2]}%`, height: `${state.crop[3]}%` }" aria-label="Detection crop preview" />
        </div>
        <p class="fine">Crop tightly around the landing surface. Keep all three coins fully inside the highlighted area.</p>
        <div class="row">
          <label v-for="(label, i) in labels" :key="label">
            {{ label }}
            <input v-model="state.crop[i]" type="number" min="0" max="100" step="1" />
          </label>
        </div>
        <button type="submit" class="btn btn-gold" :disabled="busy || locked">Save detection settings</button>
      </fieldset>
    </form>
  </section>
</template>

<style scoped>
.coin-crop-preview { position: relative; overflow: hidden; border-radius: 12px; background: #000; }
.coin-crop-preview :deep(.stream-player) { height: auto; }
.coin-crop-preview :deep(video) { width: 100%; height: auto; display: block; flex: none; }
.crop-box { position: absolute; border: 2px solid var(--accent); pointer-events: none; }
</style>
