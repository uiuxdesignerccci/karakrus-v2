<script setup lang="ts">
import type { Invitation } from "#shared/types/game";

const { user, ready } = useAccount();
const invitations = useInvitations();
const { rooms } = await useRooms();
const api = useApi();
const busy = ref(false),
  error = ref("");

const list = computed(() => invitations.data.value ?? []);
const roomById = computed(
  () => new Map(rooms.value.flatMap((r) => (r.locked ? [] : [[r.id, r] as const]))),
);
const lockedById = computed(
  () => new Map(rooms.value.map((r) => [r.id, r] as const)),
);
const counts = computed(() => ({
  pending: list.value.filter((i) => i.status === "pending").length,
  accepted: list.value.filter((i) => ["accepted", "revoking"].includes(i.status)).length,
}));

const STATUS_LABEL: Record<Invitation["status"], string> = {
  pending: "New invite",
  accepted: "Accepted",
  declined: "Declined",
  revoking: "Access ends after settlement",
  revoked: "Access ended",
};

const steps = [
  { title: "Get the nod", text: "A host invites you to one of the club’s private tables." },
  { title: "Find it here", text: "Your invitation appears on this page the moment it’s sent." },
  { title: "Take your seat", text: "Accept it, then open the room and play alongside a smaller, closer crowd." },
];

async function respond(roomId: number, action: "accept" | "decline") {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    await api(`/invitations/${roomId}`, { method: "POST", body: { action } });
    await invitations.refresh();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

useHead({ title: "Invitations · Kara Krus" });
</script>

<template>
  <div class="page invites-page">
    <header class="invites-head">
      <div>
        <p class="eyebrow">VIP INVITATIONS</p>
        <h1 class="page-title">Your private tables{{ user ? `, ${user.firstName}` : "" }}.</h1>
        <p class="muted">Invite-only rooms with a smaller crowd and the same three coins.</p>
      </div>
      <div v-if="list.length" class="invites-counts">
        <span><b>{{ counts.pending }}</b> new</span>
        <span><b>{{ counts.accepted }}</b> accepted</span>
      </div>
    </header>

    <template v-if="user">
      <p v-if="error || invitations.error.value" class="form-error" role="alert">
        {{ error || errorMessage(invitations.error.value) }}
      </p>
      <Loading v-if="invitations.pending.value && !list.length" />

      <ul v-else-if="list.length" class="invite-grid">
        <li v-for="i in list" :key="i.room_id" class="invite-card" :class="`is-${i.status}`">
          <div class="invite-band">
            <span class="invite-vip">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z" /></svg>
              VIP TABLE
            </span>
            <span class="invite-status">{{ STATUS_LABEL[i.status] }}</span>
          </div>
          <div class="invite-body">
            <h2>{{ i.room_name }}</h2>
            <p class="muted">{{ lockedById.get(i.room_id)?.subtitle ?? "A private table at the club." }}</p>
            <dl v-if="roomById.get(i.room_id)" class="invite-meta">
              <div><dt>Bets</dt><dd>{{ formatCredits(roomById.get(i.room_id)!.min_bet) }}–{{ formatCredits(roomById.get(i.room_id)!.max_bet) }} coins</dd></div>
              <div><dt>Rounds</dt><dd>{{ roomById.get(i.room_id)!.duration }}s</dd></div>
            </dl>
          </div>
          <div class="invite-foot">
            <div v-if="i.status === 'pending'" class="invite-actions">
              <button type="button" class="btn btn-gold" :disabled="busy" @click="respond(i.room_id, 'accept')">Accept invitation</button>
              <button type="button" class="btn btn-ghost" :disabled="busy" @click="respond(i.room_id, 'decline')">Decline</button>
            </div>
            <NuxtLink v-else-if="['accepted', 'revoking'].includes(i.status)" :to="`/rooms/${i.room_id}`" class="btn btn-gold">Open room</NuxtLink>
            <span v-else class="muted">{{ i.status === "declined" ? "You passed on this one." : "Your access to this room has ended." }}</span>
          </div>
        </li>
      </ul>

      <section v-else class="invite-empty">
        <div class="invite-empty-art" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="44" height="44" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></svg>
        </div>
        <h2>No invitations yet</h2>
        <p class="muted">When a host invites you to a VIP table, it will show up here. The public tables are always open in the meantime.</p>
        <NuxtLink to="/lobby" class="btn btn-gold">Browse the lobby</NuxtLink>
      </section>
    </template>
    <section v-else-if="ready" class="invite-empty">
      <h2>Sign in to view your invitations</h2>
      <NuxtLink :to="{ path: '/login', query: { redirect: '/invitations' } }" class="btn btn-gold">Sign in</NuxtLink>
    </section>
    <Loading v-else />

    <section class="invite-steps">
      <h3>How VIP invitations work</h3>
      <ol>
        <li v-for="(s, n) in steps" :key="s.title">
          <span class="invite-step-num">{{ n + 1 }}</span>
          <div><b>{{ s.title }}</b><p class="muted">{{ s.text }}</p></div>
        </li>
      </ol>
    </section>
  </div>
</template>
