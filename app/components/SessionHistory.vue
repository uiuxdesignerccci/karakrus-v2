<script setup lang="ts">
import type {
  Portal,
  SessionHistoryEntry,
  SessionHistoryPage,
  SessionEndReason,
  SessionAccountOption,
} from "#shared/types/game";
const props = withDefaults(
  defineProps<{ portal?: Portal; path: string; allAccounts?: boolean }>(),
  { portal: "player", allAccounts: false },
);
const api = useApi(props.portal);
const filters = reactive({
  search: "",
  role: "all",
  player: undefined as SessionAccountOption | undefined,
  staff: undefined as SessionAccountOption | undefined,
  signedIn: "",
  active: false,
});
watch(
  () => filters.role,
  (role) => {
    if (role !== "player") filters.player = undefined;
    if (role !== "admin") filters.staff = undefined;
  },
);
function selectAccount(
  role: Portal,
  account: SessionAccountOption | undefined,
) {
  if (role === "player") {
    filters.player = account;
    filters.staff = undefined;
  } else {
    filters.staff = account;
    filters.player = undefined;
  }
  if (account) filters.role = role;
}
const applied = ref("");
const older = ref<SessionHistoryEntry[]>([]),
  cursor = ref<number | null>(null);
const busy = ref(false),
  failure = ref("");
const { data, error, pending, refresh } = await useAsyncData(
  `session-history:${props.portal}:${props.path}`,
  () => api<SessionHistoryPage>(props.path + applied.value),
);
const history = computed(() => [
  ...(data.value?.history || []),
  ...older.value,
]);
const next = computed(() =>
  older.value.length ? cursor.value : data.value?.nextCursor,
);
useLive(() => {
  if (!older.value.length) return refresh();
}, props.portal);
const labels: Record<SessionEndReason, string> = {
  logout: "Signed out",
  replaced: "Replaced by a new sign-in",
  revoked: "Session ended",
  password_changed: "Password changed",
  password_reset: "Password reset",
  deactivated: "Account deactivated",
  expired: "Expired",
};
function time(value: number | null) {
  return value
    ? new Date(value).toLocaleString("en-PH", { timeZone: "Asia/Manila" })
    : "Unknown";
}
async function search() {
  if (busy.value) return;
  const query = new URLSearchParams();
  if (props.allAccounts && filters.search.trim())
    query.set("search", filters.search.trim());
  if (props.allAccounts && filters.role !== "all")
    query.set("role", filters.role);
  if (props.allAccounts && filters.player)
    query.set("player_id", String(filters.player.id));
  if (props.allAccounts && filters.staff)
    query.set("staff_id", String(filters.staff.id));
  if (props.allAccounts && filters.signedIn)
    query.set("signed_in", filters.signedIn);
  if (props.allAccounts && filters.active) query.set("active", "true");
  failure.value = "";
  applied.value = query.size ? `?${query}` : "";
  older.value = [];
  cursor.value = null;
  await refresh();
}
async function more() {
  if (!next.value || busy.value || pending.value) return;
  busy.value = true;
  failure.value = "";
  try {
    const page = await api<SessionHistoryPage>(
      `${props.path}${applied.value}${applied.value ? "&" : "?"}before=${next.value}`,
    );
    older.value.push(...page.history);
    cursor.value = page.nextCursor;
  } catch (problem) {
    failure.value = errorMessage(problem);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <section class="card">
    <header class="card-intro">
      <div>
        <h3>Session history</h3>
        <p class="muted">Sign-ins, activity, and reasons sessions ended. Location is approximate and may reflect a VPN or network provider. Older sessions may be unavailable.</p>
      </div>
      <button type="button" class="btn btn-ghost small" :disabled="busy" @click="search">Refresh history</button>
    </header>

    <form v-if="allAccounts" class="admin-filters" @submit.prevent="search">
      <label class="grow">Search accounts<input v-model="filters.search" class="search" placeholder="Name or email" maxlength="100" /></label>
      <label>Account type
        <select v-model="filters.role">
          <option value="all">All accounts</option>
          <option value="admin">Admins / staff</option>
          <option value="player">Players</option>
        </select>
      </label>
      <label>By Player
        <SessionAccountSelect :model-value="filters.player" role="player" :disabled="filters.role === 'admin'" @update:model-value="(account) => selectAccount('player', account)" />
      </label>
      <label>By Staff or Admin
        <SessionAccountSelect :model-value="filters.staff" role="admin" :disabled="filters.role === 'player'" @update:model-value="(account) => selectAccount('admin', account)" />
      </label>
      <label>Date signed in · Asia/Manila<input v-model="filters.signedIn" type="date" class="search" /></label>
      <label class="check inline-check"><input v-model="filters.active" type="checkbox" :disabled="busy" @change="search" /> Show active sessions</label>
      <div class="filter-actions"><button type="submit" class="btn btn-gold small" :disabled="busy || pending">Search</button></div>
    </form>

    <p v-if="failure || error" class="form-error" role="alert">{{ failure || errorMessage(error) }}</p>
    <Loading v-if="pending && !data" />

    <ul class="row-list session-list">
      <li v-for="entry in history" :key="entry.history_id">
        <div class="activity-head">
          <b>{{ entry.device || "Unknown device" }}</b>
          <span class="tag" :class="entry.active ? 'tag-ok' : ''">{{ entry.active ? "Active" : entry.end_reason ? labels[entry.end_reason] : "Ended" }}</span>
        </div>
        <p v-if="allAccounts">{{ entry.name }} · {{ entry.email }} · {{ entry.role === "admin" ? "Admin / staff" : "Player" }}</p>
        <p>Location: {{ entry.location || "Unknown" }}<span v-if="entry.location && entry.location !== 'Local network'" class="muted"> (approximate)</span></p>
        <dl class="session-dates four">
          <div><dt class="muted">Signed in</dt><dd>{{ time(entry.created) }}</dd></div>
          <div><dt class="muted">Last active</dt><dd>{{ time(entry.last_seen) }}</dd></div>
          <div><dt class="muted">Expires</dt><dd>{{ time(entry.expires) }}</dd></div>
          <div><dt class="muted">Ended</dt><dd>{{ entry.active ? "Still active" : time(entry.ended) }}</dd></div>
        </dl>
      </li>
    </ul>
    <p v-if="data && !history.length" class="muted">No session history found.</p>
    <div v-if="next"><button type="button" class="btn btn-ghost small" :disabled="busy || pending" @click="more">Load more sessions</button></div>
  </section>
</template>
