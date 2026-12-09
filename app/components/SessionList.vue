<script setup lang="ts">
import type { ActiveSession, Portal } from "#shared/types/game";
const props = withDefaults(
  defineProps<{
    portal?: Portal;
    staffId?: number;
    playerId?: number;
    canEnd?: boolean;
  }>(),
  { portal: "player", canEnd: true },
);
const api = useApi(props.portal);
const account = useAccount(props.portal);
const path = props.staffId
  ? `/admin/staff/${props.staffId}/sessions`
  : props.playerId
    ? `/admin/players/${props.playerId}/sessions`
    : "/sessions";
const { data, error, refresh, pending } = await useAsyncData(
  `sessions:${props.portal}:${path}`,
  () => api<{ sessions: ActiveSession[] }>(path),
);
useLive(refresh, props.portal);
const confirm = ref<ActiveSession | null>(null);
const busy = ref(false),
  failure = ref("");
function time(value: number | null) {
  return value
    ? new Date(value).toLocaleString("en-PH", { timeZone: "Asia/Manila" })
    : "Unknown";
}
async function end() {
  if (!confirm.value || busy.value) return;
  busy.value = true;
  failure.value = "";
  try {
    const result = await api<{ current: boolean }>(
      `${path}/${confirm.value.id}`,
      { method: "DELETE" },
    );
    confirm.value = null;
    if (result.current) {
      account.user.value = null;
      await navigateTo(props.portal === "admin" ? "/admin/login" : "/login");
    } else await refresh();
  } catch (problem) {
    failure.value = errorMessage(problem);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="stack">
    <section class="card">
      <header class="card-head"><h3>Active session</h3></header>
      <p class="muted">One session per account. Ending a session signs that device out.</p>
      <p v-if="failure || error" class="form-error" role="alert">{{ failure || errorMessage(error) }}</p>
      <Loading v-if="pending && !data" />
      <div v-for="session in data?.sessions || []" :key="session.id" class="session-item">
        <p>
          <b>{{ session.device || "Unknown device" }}</b>
          <span v-if="session.current" class="tag tag-accent">Current session</span>
        </p>
        <p>
          Location: {{ session.location || "Unknown" }}<span v-if="session.location && session.location !== 'Local network'" class="muted"> (approximate)</span>
        </p>
        <dl class="session-dates">
          <div><dt class="muted">Signed in</dt><dd>{{ time(session.created) }}</dd></div>
          <div><dt class="muted">Last active</dt><dd>{{ time(session.last_seen) }}</dd></div>
          <div><dt class="muted">Expires</dt><dd>{{ time(session.expires) }}</dd></div>
        </dl>
        <button v-if="canEnd" type="button" class="btn btn-ghost small danger" :disabled="busy" @click="confirm = session">End session</button>
      </div>
      <p v-if="data && !data.sessions.length" class="muted">No active session.</p>
      <AdminModal v-if="confirm" title="End this session?" description="This device will need to sign in again." @close="!busy && (confirm = null)">
        <p>{{ confirm.current ? "This will sign you out." : "This will sign the selected device out." }}</p>
        <p v-if="failure" class="form-error" role="alert">{{ failure }}</p>
        <template #actions>
          <button type="button" class="btn btn-ghost" :disabled="busy" @click="confirm = null">Cancel</button>
          <button type="button" class="btn btn-danger" :disabled="busy" @click="end">Confirm end session</button>
        </template>
      </AdminModal>
    </section>
    <SessionHistory :portal="portal" :path="`${path}/history`" />
  </div>
</template>
