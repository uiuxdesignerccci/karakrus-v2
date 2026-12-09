<script setup lang="ts">
import type {
  PlayerActivity,
  PlayerActivityPage,
  SessionEndReason,
} from "#shared/types/game";
const props = defineProps<{ playerId: number }>();
const api = useApi("admin");
const kind = ref("all"),
  busy = ref(false),
  failure = ref("");
const older = ref<PlayerActivity[]>([]),
  cursor = ref<string | null>(null);
const path = computed(
  () => `/admin/players/${props.playerId}/activities?kind=${kind.value}`,
);
const result = await useAsyncData(
  `player-activities:${props.playerId}`,
  () => api<PlayerActivityPage>(path.value),
  { watch: [path] },
);
watch(kind, () => {
  older.value = [];
  cursor.value = null;
  failure.value = "";
});
const entries = computed(() => [
  ...(result.data.value?.activities || []),
  ...older.value,
]);
const next = computed(() =>
  older.value.length ? cursor.value : result.data.value?.nextCursor,
);
const reasons: Record<SessionEndReason, string> = {
  logout: "Signed out",
  replaced: "Replaced by a new sign-in",
  revoked: "Session ended",
  password_changed: "Password changed",
  password_reset: "Password reset",
  deactivated: "Account blocked",
  expired: "Expired",
};
function time(value: number) {
  return new Date(value).toLocaleString("en-PH", { timeZone: "Asia/Manila" });
}
async function refresh() {
  if (busy.value) return;
  older.value = [];
  cursor.value = null;
  failure.value = "";
  await result.refresh();
}
useLive(() => {
  if (!older.value.length && !busy.value) return result.refresh();
}, "admin");
async function more() {
  if (!next.value || busy.value || result.pending.value) return;
  busy.value = true;
  failure.value = "";
  const requested = path.value;
  try {
    const response = await api<PlayerActivityPage>(
      `${requested}&before=${encodeURIComponent(next.value)}`,
    );
    if (path.value === requested) {
      older.value.push(...response.activities);
      cursor.value = response.nextCursor;
    }
  } catch (problem) {
    failure.value = errorMessage(problem);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <section class="stack">
    <div class="admin-filters">
      <label>Activity type
        <select v-model="kind" :disabled="busy">
          <option value="all">All activities</option>
          <option value="gameplay">Gameplay</option>
          <option value="session">Sessions</option>
          <option value="account">Account access</option>
        </select>
      </label>
      <div class="filter-actions"><button type="button" class="btn btn-ghost small" :disabled="busy" @click="refresh">Refresh activities</button></div>
    </div>
    <p class="fine">Retained gameplay and access history. Times shown in Asia/Manila. Older events may be unavailable.</p>
    <p v-if="failure || result.error.value" class="form-error" role="alert">{{ failure || errorMessage(result.error.value) }}</p>
    <Loading v-if="result.pending.value && !result.data.value" />
    <ul class="row-list activity-list">
      <li v-for="entry in entries" :key="`${entry.source}:${entry.source_id}`">
        <div class="activity-head">
          <b>{{ entry.action }}</b>
          <time class="muted" :datetime="new Date(entry.created).toISOString()">{{ time(entry.created) }}</time>
        </div>
        <p v-if="entry.kind === 'gameplay'">
          {{ entry.room_name || "Unknown room" }} · Round #{{ entry.round_number }} · {{ entry.side?.toUpperCase() }} · {{ credits(entry.amount) }} coins<span v-if="entry.payout !== null"> · Result: {{ entry.result?.toUpperCase() }} · Payout: {{ credits(entry.payout) }} coins</span>
        </p>
        <p v-else-if="entry.kind === 'session'" class="muted">
          {{ entry.device || "Unknown device" }}<span v-if="entry.end_reason"> · {{ reasons[entry.end_reason] }}</span>
        </p>
        <p v-else class="muted">By {{ entry.actor || "Unknown staff" }}</p>
      </li>
    </ul>
    <p v-if="result.data.value && !entries.length" class="muted">No activities found.</p>
    <div v-if="next"><button type="button" class="btn btn-ghost small" :disabled="busy || result.pending.value" @click="more">Load more activities</button></div>
  </section>
</template>
