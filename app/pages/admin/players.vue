<script setup lang="ts">
import type { ManagedPlayer, PlayerDirectory } from "#shared/types/game";
definePageMeta({ layout: "admin", middleware: "admin" });
const api = useApi("admin");
const { allowed } = usePermissions();
const status = ref("active"),
  page = ref(1);
const filters = reactive({ search: "", verified: "all", signed_in: "all" });
const applied = ref({ ...filters });
const selected = ref<ManagedPlayer | null>(null);
const flash = ref("");
const query = computed(() =>
  new URLSearchParams({
    ...applied.value,
    status: status.value,
    page: String(page.value),
  }).toString(),
);
const result = await useAsyncData(
  "admin-players",
  () => api<PlayerDirectory>(`/admin/players/directory?${query.value}`),
  { watch: [query] },
);
useLive(() => result.refresh(), "admin");
watch(status, () => {
  page.value = 1;
});
watch(
  () => result.data.value?.page,
  (value) => {
    if (value) page.value = value;
  },
);
const pages = computed(() =>
  Math.max(1, Math.ceil((result.data.value?.total || 0) / 25)),
);
const tabs = computed(() => [
  { label: `Active players (${result.data.value?.metrics.active ?? 0})`, value: "active" },
  { label: `Blocked players (${result.data.value?.metrics.blocked ?? 0})`, value: "blocked" },
]);
const metrics = computed(() => [
  { label: "Total players", value: result.data.value?.metrics.total ?? 0 },
  { label: "Active players", value: result.data.value?.metrics.active ?? 0 },
  { label: "Blocked players", value: result.data.value?.metrics.blocked ?? 0 },
  { label: "Signed-in players", value: result.data.value?.metrics.signedIn ?? 0 },
]);
function search() {
  page.value = 1;
  applied.value = { ...filters };
}
function reset() {
  Object.assign(filters, { search: "", verified: "all", signed_in: "all" });
  search();
}
async function changed(message?: string) {
  if (message) flash.value = message;
  await result.refresh();
}
useHead({ title: "Players · Kara Krus Admin" });
</script>

<template>
  <div>
    <header class="room-head">
      <div>
        <p class="eyebrow">PLAYER ACCOUNTS</p>
        <h1 class="page-title">Players</h1>
        <p class="muted">Review player accounts, activity, and platform access.</p>
      </div>
      <button type="button" class="btn btn-ghost" :disabled="result.pending.value" @click="result.refresh()">Refresh players</button>
    </header>

    <p v-if="result.error.value" class="form-error" role="alert">{{ errorMessage(result.error.value) }}</p>

    <div class="admin-stats">
      <div v-for="metric in metrics" :key="metric.label" class="card"><b>{{ metric.value }}</b><span class="muted">{{ metric.label }}</span></div>
    </div>

    <p v-if="flash" class="admin-flash" role="status">{{ flash }}</p>

    <section class="card">
      <header class="card-intro">
        <div>
          <h3>Player accounts</h3>
          <p class="muted">Active accounts are unblocked, including unverified players. Signed-in counts reflect unexpired sessions. Metrics cover all players.</p>
        </div>
        <span class="tag tag-accent">{{ result.data.value?.total ?? 0 }} matching</span>
      </header>

      <div class="tabs" role="tablist">
        <button v-for="t in tabs" :key="t.value" type="button" role="tab" :aria-selected="status === t.value" :class="{ active: status === t.value }" @click="status = t.value">{{ t.label }}</button>
      </div>

      <form class="admin-filters" @submit.prevent="search">
        <label class="grow">Search players<input v-model="filters.search" class="search" placeholder="Name or email" maxlength="100" /></label>
        <label>Verification
          <select v-model="filters.verified">
            <option value="all">All verification states</option>
            <option value="true">Verified</option>
            <option value="false">Unverified</option>
          </select>
        </label>
        <label>Session status
          <select v-model="filters.signed_in">
            <option value="all">All sessions</option>
            <option value="true">Signed in</option>
            <option value="false">Signed out</option>
          </select>
        </label>
        <div class="filter-actions">
          <button type="submit" class="btn btn-gold small" :disabled="result.pending.value">Filter players</button>
          <button type="button" class="btn btn-ghost small" @click="reset">Reset filters</button>
        </div>
      </form>

      <div class="table-wrap">
        <table class="bets">
          <thead><tr><th>Player</th><th>Email</th><th>Verification</th><th>Access</th><th>Balance</th><th>Session</th><th>Actions</th></tr></thead>
          <tbody>
            <tr v-for="p in result.data.value?.players || []" :key="p.id">
              <td>
                <button type="button" class="link-btn" :aria-label="`View ${p.name}`" @click="selected = p">
                  <b>{{ p.firstName }} {{ p.lastName }}</b><br /><small class="muted">#{{ p.id }}</small>
                </button>
              </td>
              <td>{{ p.email }}</td>
              <td><span class="tag" :class="p.verified ? 'tag-ok' : 'tag-warn'">{{ p.verified ? "Verified" : "Unverified" }}</span></td>
              <td><span class="tag" :class="p.active ? 'tag-ok' : 'tag-bad'">{{ p.active ? "Active" : "Blocked" }}</span></td>
              <td>{{ credits(p.balance) }} coins</td>
              <td><span class="tag" :class="p.signedIn ? 'tag-ok' : ''">{{ p.signedIn ? "Signed in" : "Signed out" }}</span></td>
              <td>
                <div class="actions">
                  <button type="button" class="btn btn-ghost small" :aria-label="`View details for ${p.name}`" @click="selected = p">View details</button>
                  <AdminPlayerStatus v-if="allowed('players.set_status')" :player="p" @changed="changed" />
                  <AdminPlayerCoins v-if="allowed('players.give_coins')" :player="p" @changed="changed" />
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-if="result.data.value && !result.data.value.players.length" class="muted empty">No players match these filters.</p>

      <nav v-if="result.data.value" class="pager" aria-label="Player pages">
        <button type="button" class="btn btn-ghost small" :disabled="page <= 1 || result.pending.value" @click="page--">Previous</button>
        <span class="muted">{{ result.data.value.total }} matching players · Page {{ page }} of {{ pages }}</span>
        <button type="button" class="btn btn-ghost small" :disabled="page >= pages || result.pending.value" @click="page++">Next</button>
      </nav>
    </section>

    <AdminPlayerDetails
      v-if="selected"
      :key="selected.id"
      :player-id="selected.id"
      :name="selected.name"
      @close="selected = null"
      @changed="changed"
    />
  </div>
</template>
