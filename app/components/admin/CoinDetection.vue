<script setup lang="ts">
import type { Room } from "#shared/types/game";
import type { RoomDetection } from "#shared/types/detection";
const props = defineProps<{ room: Room; reload: () => void }>();
const api = useApi("admin");
const state = ref<RoomDetection | null>(null),
  error = ref(""),
  busy = ref(false);
const imageUrl = ref("");
const confirm = ref(false);
const now = ref(Date.now());
let timer: ReturnType<typeof setInterval>;
let fetching = false,
  disposed = false,
  imageAttempt = "";
const titles = {
  connecting: "Connecting to coin camera…",
  waiting: "Waiting for toss",
  detecting: "Reading the three coins…",
  proposed: "Detected result",
  stopped: "Detection stopped",
  unavailable: "Detection needs staff review",
  settled: "Result settled",
};
const seconds = computed(() =>
  Math.max(
    0,
    Math.ceil(((state.value?.attempt?.settle_at || 0) - now.value) / 1000),
  ),
);
async function load() {
  if (fetching || disposed) return;
  fetching = true;
  try {
    const result = await api<RoomDetection>(
      `/admin/rooms/${props.room.id}/detection`,
    );
    if (disposed) return;
    state.value = result;
    const a = result.attempt;
    if (a?.evidence && imageAttempt !== a.id) {
      const blob = await api<Blob>(
        `/admin/rooms/${props.room.id}/detection/image?attempt=${a.id}`,
        { responseType: "blob" },
      );
      if (disposed) return;
      if (imageUrl.value) URL.revokeObjectURL(imageUrl.value);
      imageUrl.value = URL.createObjectURL(blob);
      imageAttempt = a.id;
    }
  } catch (e) {
    if (!disposed) error.value = errorMessage(e);
  } finally {
    fetching = false;
  }
}
async function action(action: "confirm" | "stop" | "retry") {
  busy.value = true;
  error.value = "";
  confirm.value = false;
  try {
    await api(`/admin/rooms/${props.room.id}/detection`, {
      method: "POST",
      body: {
        action,
        round_number: props.room.round_number,
        attempt_id: state.value?.attempt?.id,
      },
    });
    await load();
    props.reload();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
onMounted(() => {
  void load();
  timer = setInterval(() => {
    now.value = Date.now();
    void load();
  }, 1000);
});
onBeforeUnmount(() => {
  disposed = true;
  clearInterval(timer);
  if (imageUrl.value) URL.revokeObjectURL(imageUrl.value);
});
</script>

<template>
  <section v-if="state && state.settings.mode !== 'off'" class="detect-box" aria-label="Coin detection" aria-live="polite">
    <h4>{{ state.attempt ? titles[state.attempt.status] : "Detection starts after betting closes" }}</h4>
    <p class="muted">{{ state.attempt?.message || "Connecting shortly. Wait for the detector before tossing." }}</p>
    <p v-if="state.attempt?.status === 'waiting'">Toss all three coins now. Two or more matching faces win.</p>
    <img v-if="imageUrl" :src="imageUrl" alt="Detected coins with face labels" class="detect-img" />
    <p v-if="state.attempt?.evidence">
      <strong>{{ state.attempt.evidence.winner.toUpperCase() }}</strong> ·
      {{ state.attempt.evidence.coins.filter((c) => c.side === "kara").length }} Kara,
      {{ state.attempt.evidence.coins.filter((c) => c.side === "krus").length }} Krus
    </p>
    <p v-if="state.attempt?.evidence?.backend === 'gemini'" class="fine">Gemini suggestion · Check each face in the captured image before confirming.</p>
    <p v-if="state.attempt?.settle_at && state.attempt.status === 'proposed'"><strong>Automatic settlement in {{ seconds }} seconds.</strong></p>
    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    <div class="host-row">
      <button v-if="state.attempt?.status === 'proposed' && state.settings.mode === 'staff'" type="button" class="btn btn-gold small" :disabled="busy" @click="confirm = true">Review and confirm result</button>
      <button v-if="state.attempt && ['connecting', 'waiting', 'detecting', 'proposed'].includes(state.attempt.status)" type="button" class="btn btn-ghost small" :disabled="busy" @click="action('stop')">Stop detection</button>
      <button v-if="state.attempt && ['stopped', 'unavailable'].includes(state.attempt.status)" type="button" class="btn btn-gold small" :disabled="busy" @click="action('retry')">Retry for a new toss</button>
    </div>
    <p class="fine">You can also confirm the observed majority manually below. Settlement is permanent.</p>
    <AdminModal v-if="confirm" title="Confirm detected winner?" :description="`This permanently settles round #${room.round_number} for ${state.attempt?.evidence?.winner.toUpperCase()} and distributes the payouts.`" @close="confirm = false">
      <template #actions>
        <button type="button" class="btn btn-ghost" @click="confirm = false">Cancel</button>
        <button type="button" class="btn btn-gold" :disabled="busy" @click="action('confirm')">Confirm and settle</button>
      </template>
    </AdminModal>
  </section>
</template>
