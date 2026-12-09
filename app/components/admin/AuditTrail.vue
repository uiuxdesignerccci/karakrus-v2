<script setup lang="ts">
import type { AuditPage } from "#shared/types/game";
const props = withDefaults(defineProps<{ preview?: boolean }>(), {
  preview: false,
});
const api = useApi("admin");
const { user, allowed } = usePermissions();
const page = ref(1),
  applied = ref("");
const exporting = ref(false),
  failure = ref("");
const filters = reactive({
  search: "",
  outcome: "all",
  actorKind: "all",
  room: "all",
  from: "",
  to: "",
});
const result = await useAsyncData(
  props.preview ? "admin-audit-preview" : "admin-audit-page",
  () =>
    api<AuditPage>(
      `/admin/audit?${applied.value}${applied.value ? "&" : ""}page=${page.value}`,
    ),
  { watch: [page] },
);
const pages = computed(() => Math.max(1, Math.ceil((result.data.value?.total || 0) / 10)));
const entries = computed(() => result.data.value?.audit || []);
const roomOptions = computed(() => [
  { label: "All rooms", value: "all" },
  ...(result.data.value?.rooms || []).map((room) => ({
    label: room.name,
    value: String(room.id),
  })),
]);
watch(
  () => JSON.stringify([user.value?.isSuperAdmin, user.value?.roomIds]),
  () => {
    page.value = 1;
    void result.refresh();
  },
);
useLive(() => {
  if (props.preview) return result.refresh();
}, "admin");
async function search() {
  const query = new URLSearchParams();
  if (filters.search.trim()) query.set("search", filters.search.trim());
  if (filters.outcome !== "all") query.set("outcome", filters.outcome);
  if (filters.actorKind !== "all") query.set("actor_kind", filters.actorKind);
  if (filters.room !== "all") query.set("room_id", filters.room);
  if (filters.from) query.set("from", filters.from);
  if (filters.to) query.set("to", filters.to);
  applied.value = query.toString();
  failure.value = "";
  if (page.value !== 1) page.value = 1;
  else await result.refresh();
}
async function reset() {
  Object.assign(filters, {
    search: "",
    outcome: "all",
    actorKind: "all",
    room: "all",
    from: "",
    to: "",
  });
  await search();
}
async function exportCsv() {
  exporting.value = true;
  failure.value = "";
  try {
    const blob = await api<Blob>(
      "/admin/audit/export" + (applied.value ? "?" + applied.value : ""),
      { responseType: "blob" },
    );
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `audit-trail-${new Date(Date.now() + 8 * 3600000).toISOString().replaceAll(/[-:]/g, "").slice(0, 15)}.csv`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (problem) {
    failure.value = errorMessage(problem);
  } finally {
    exporting.value = false;
  }
}
</script>

<template>
  <section class="card" :aria-label="preview ? 'Recent audit activity' : 'Audit records'">
    <header class="card-intro">
      <div>
        <h3>{{ preview ? "Host activity" : "Audit records" }}</h3>
        <p class="muted">{{ preview ? "The latest actions taken across your tables." : "Every administrative action, who performed it and how it turned out." }}</p>
      </div>
      <NuxtLink v-if="preview" to="/admin/audit" class="btn btn-ghost small">View audit trail</NuxtLink>
      <button v-else-if="allowed('audit.export')" type="button" class="btn btn-ghost small" :disabled="exporting || result.pending.value" @click="exportCsv">
        {{ exporting ? "Exporting…" : "Export CSV" }}
      </button>
    </header>

    <form v-if="!preview" class="admin-filters" @submit.prevent="search">
      <label class="grow">Search activity<input v-model="filters.search" class="search" placeholder="Actor, action or target" maxlength="100" /></label>
      <label>Outcome
        <select v-model="filters.outcome">
          <option value="all">All outcomes</option>
          <option value="success">Succeeded</option>
          <option value="failure">Failed</option>
          <option value="unknown">Unknown outcome</option>
        </select>
      </label>
      <label>Room
        <select v-model="filters.room">
          <option v-for="o in roomOptions" :key="o.value" :value="o.value">{{ o.label }}</option>
        </select>
      </label>
      <label>Actor type
        <select v-model="filters.actorKind">
          <option value="all">All actor types</option>
          <option value="staff">Staff</option>
          <option value="detector">AI detector</option>
          <option value="system">System</option>
          <option value="unauthenticated">Unauthenticated</option>
          <option value="unknown">Unknown actor</option>
        </select>
      </label>
      <label>From date · Asia/Manila<input v-model="filters.from" type="date" class="search" /></label>
      <label>To date · Asia/Manila<input v-model="filters.to" type="date" class="search" /></label>
      <div class="filter-actions">
        <button type="submit" class="btn btn-gold small" :disabled="result.pending.value">Apply filters</button>
        <button type="button" class="btn btn-ghost small" :disabled="result.pending.value" @click="reset">Reset filters</button>
      </div>
    </form>

    <p v-if="failure || result.error.value" class="form-error" role="alert">{{ failure || errorMessage(result.error.value) }}</p>
    <Loading v-if="result.pending.value && !result.data.value" />

    <div v-if="entries.length" class="table-wrap">
      <table class="bets">
        <thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Target</th><th>Outcome</th></tr></thead>
        <tbody>
          <tr v-for="entry in entries" :key="entry.id">
            <td><time :datetime="new Date(entry.created).toISOString()">{{ new Date(entry.created).toLocaleString("en-PH", { timeZone: "Asia/Manila" }) }}</time></td>
            <td><b>{{ entry.name }}</b><br /><small class="muted">{{ entry.actor_kind }}</small></td>
            <td>
              {{ entry.action }}
              <template v-if="entry.reason"><br /><small class="muted">{{ entry.reason }}<span v-if="entry.status"> ({{ entry.status }})</span></small></template>
            </td>
            <td>{{ entry.room_name || entry.target || "Account / portal" }}</td>
            <td>
              <span class="tag" :class="entry.outcome === 'success' ? 'tag-ok' : entry.outcome === 'failure' ? 'tag-bad' : ''">
                {{ entry.outcome === "unknown" ? "Unknown outcome" : entry.outcome === "success" ? "Succeeded" : "Failed" }}
              </span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <p v-else-if="!result.pending.value" class="muted empty">No recorded activity matches.</p>

    <nav v-if="!preview && result.data.value" class="pager" aria-label="Audit pages">
      <button type="button" class="btn btn-ghost small" :disabled="page <= 1 || result.pending.value" @click="page--">Previous</button>
      <span class="muted">{{ result.data.value.total }} records · Page {{ page }} of {{ pages }} · 10 per page</span>
      <button type="button" class="btn btn-ghost small" :disabled="page >= pages || result.pending.value" @click="page++">Next</button>
    </nav>
    <p v-if="!preview && allowed('audit.export')" class="fine card-foot">Export includes all records matching the applied filters, across all pages.</p>
  </section>
</template>
