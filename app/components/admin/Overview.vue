<script setup lang="ts">
import type { Dashboard, Room } from "#shared/types/game";
const props = withDefaults(defineProps<{ roomsOnly?: boolean }>(), {
  roomsOnly: false,
});
const { user } = useAccount("admin");
const api = useApi("admin");
const { allowed } = usePermissions();
const { rooms, refresh } = await useRooms("admin");
const dashboardResult = useAsyncData("admin-dashboard", () =>
  allowed("dashboard.view") && !props.roomsOnly
    ? api<Dashboard>("/admin/dashboard")
    : Promise.resolve(null),
);
useLive(() => dashboardResult.refresh(), "admin");
await dashboardResult;
const dashboard = dashboardResult.data;
const create = ref(false);
const metrics = computed(() => [
  {
    icon: "i-lucide-users",
    value: dashboard.value?.users || 0,
    label: user.value?.isSuperAdmin
      ? "Verified players"
      : "Players in assigned rooms",
  },
  {
    icon: "i-lucide-radio",
    value: rooms.value.filter((room) => ["betting", "waiting_players"].includes(room.status)).length,
    label: "Rooms taking bets",
  },
  {
    icon: "i-lucide-activity",
    value: dashboard.value?.rounds || 0,
    label: "Rounds completed",
  },
  {
    icon: "i-lucide-coins",
    value: credits(dashboard.value?.fees) + " coins",
    label: "Platform fees",
  },
]);
async function created(id: number) {
  create.value = false;
  await refresh();
  await navigateTo(`/admin/rooms/${id}`);
}
</script>

<template>
  <div>
    <header class="room-head">
      <div>
        <p class="eyebrow">YOUR CONTROL ROOM</p>
        <h1 class="page-title">{{ roomsOnly ? "A room for every moment." : `Welcome back, ${user?.firstName}.` }}</h1>
        <p class="muted">{{ roomsOnly ? "Create a table. Set the pace. Bring people together." : "Here’s what’s happening across your tables." }}</p>
      </div>
      <button v-if="allowed('rooms.create')" type="button" class="btn btn-gold" @click="create = true">Create room</button>
    </header>

    <p v-if="dashboardResult.error.value" class="form-error" role="alert">{{ errorMessage(dashboardResult.error.value) }}</p>

    <div v-if="!roomsOnly && allowed('dashboard.view')" class="admin-stats">
      <div v-for="metric in metrics" :key="metric.label" class="card"><b>{{ metric.value }}</b><span class="muted">{{ metric.label }}</span></div>
    </div>

    <section v-if="allowed('rooms.view')" class="card">
      <header class="card-intro">
        <div>
          <h3>{{ roomsOnly ? "All rooms" : "Your tables" }}</h3>
          <p class="muted">Every table in the club with its current round, players and pool.</p>
        </div>
        <span class="tag tag-accent">{{ rooms.length }} rooms</span>
      </header>
      <div class="table-wrap">
        <table class="bets">
          <thead><tr><th>Room</th><th>Status</th><th>Round</th><th>Participants</th><th>Pool</th><th>Actions</th></tr></thead>
          <tbody>
            <tr v-for="r in rooms" :key="r.id">
              <td>
                <NuxtLink :to="`/admin/rooms/${r.id}`"><b>{{ r.name }}</b></NuxtLink><br />
                <small class="muted">{{ credits(r.min_bet) }}–{{ credits(r.max_bet) }} coins · {{ r.duration }}s · {{ r.game_mode === "algorithm" ? "Virtual" : "Live" }}</small>
              </td>
              <td><StatusPill v-if="!r.locked" :status="r.status" :final="r.game_mode === 'live' && r.final" /></td>
              <td>#{{ String(r.round_number).padStart(3, "0") }}</td>
              <td>{{ r.players }}</td>
              <td>{{ credits(r.pool_kara + r.pool_krus) }} coins</td>
              <td><NuxtLink :to="`/admin/rooms/${r.id}`" class="btn btn-ghost small" :aria-label="`Manage ${r.name}`">Manage</NuxtLink></td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <AdminAuditTrail v-if="!roomsOnly && allowed('audit.view')" preview />
    <AdminRoomEditor v-if="create" @close="create = false" @saved="created" />
  </div>
</template>
