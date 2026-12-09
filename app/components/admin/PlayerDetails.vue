<script setup lang="ts">
import type { ManagedPlayer } from "#shared/types/game";
const props = defineProps<{ playerId: number; name: string }>();
const emit = defineEmits<{ close: []; changed: [message?: string] }>();
const api = useApi("admin"),
  { allowed } = usePermissions();
const result = await useAsyncData(`admin-player:${props.playerId}`, () =>
  api<{ player: ManagedPlayer & { birthdate: string } }>(
    `/admin/players/${props.playerId}`,
  ),
);
useLive(() => result.refresh(), "admin");
const player = computed(() => result.data.value?.player);
async function changed(message?: string) {
  await result.refresh();
  emit("changed", message);
}
const tab = ref("profile");
const tabs = [
  { label: "Profile", value: "profile" },
  { label: "Sessions", value: "sessions" },
  { label: "Activities", value: "activities" },
];
</script>

<template>
  <AdminModal
    :title="`Player: ${name}`"
    description="Player details and platform access."
    wide
    @close="emit('close')"
  >
    <p v-if="result.error.value" class="form-error" role="alert">{{ errorMessage(result.error.value) }}</p>
    <Loading v-if="result.pending.value && !player" />
    <template v-if="player">
      <div class="tabs" role="tablist">
        <button v-for="t in tabs" :key="t.value" type="button" role="tab" :aria-selected="tab === t.value" :class="{ active: tab === t.value }" @click="tab = t.value">{{ t.label }}</button>
      </div>

      <div v-if="tab === 'profile'" class="stack">
        <div class="actions">
          <span class="tag" :class="player.active ? 'tag-ok' : 'tag-bad'">{{ player.active ? "Active" : "Blocked" }}</span>
          <span class="tag" :class="player.verified ? 'tag-ok' : 'tag-warn'">{{ player.verified ? "Verified" : "Unverified" }}</span>
        </div>
        <dl class="config">
          <dt class="muted">Player ID</dt><dd>{{ player.id }}</dd>
          <dt class="muted">First name</dt><dd>{{ player.firstName }}</dd>
          <dt class="muted">Last name</dt><dd>{{ player.lastName }}</dd>
          <dt class="muted">Email</dt><dd>{{ player.email }}</dd>
          <dt class="muted">Birthdate</dt><dd>{{ player.birthdate || "Unknown" }}</dd>
          <dt class="muted">Balance</dt><dd>{{ credits(player.balance) }} coins</dd>
          <dt class="muted">Session status</dt><dd>{{ player.signedIn ? "Signed in" : "Signed out" }}</dd>
        </dl>
        <div><AdminPlayerStatus v-if="allowed('players.set_status')" :player="player" @changed="changed" /></div>
        <div><AdminPlayerCoins v-if="allowed('players.give_coins')" :player="player" @changed="changed" /></div>
      </div>
      <SessionList v-else-if="tab === 'sessions'" portal="admin" :player-id="playerId" :can-end="allowed('players.end_sessions')" />
      <AdminPlayerActivities v-else :player-id="playerId" />
    </template>
    <template #actions>
      <button type="button" class="btn btn-ghost" @click="emit('close')">Close</button>
    </template>
  </AdminModal>
</template>
