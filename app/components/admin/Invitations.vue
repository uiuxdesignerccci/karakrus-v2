<script setup lang="ts">
import type { Invitation, InvitationStatus } from "#shared/types/game";

const props = defineProps<{ roomId: number }>();
const { allowed } = usePermissions();
const api = useApi("admin");
const id = useId();
const canInvite = computed(
  () => allowed("players.search") && allowed("invitations.create"),
);
const inviteDialog = ref<HTMLDialogElement>();
const revokeDialog = ref<HTMLDialogElement>();
const panel = ref<HTMLElement>();
const inviteOpen = ref(false);
const revokeTarget = ref<Invitation | null>(null);
const search = ref("");
const players = ref<{ id: number; name: string }[]>([]);
const searching = ref(false);
const searchError = ref("");
const busy = ref<number | null>(null);
const error = ref("");
const flash = ref("");
const filter = ref("all");
const result = useAsyncData(`admin-invitations:${props.roomId}`, () =>
  api<{ invitations: Invitation[] }>(
    `/admin/rooms/${props.roomId}/invitations`,
  ),
);
useLive(() => result.refresh(), "admin");

const invitations = computed(() => result.data.value?.invitations ?? []);
const statusInfo: Record<
  InvitationStatus,
  { label: string; tone: string; description: string }
> = {
  pending: {
    label: "Pending",
    tone: "tag-warn",
    description: "Waiting for the player to respond.",
  },
  accepted: {
    label: "Accepted",
    tone: "tag-ok",
    description: "Can enter this VIP room.",
  },
  revoking: {
    label: "Ending access",
    tone: "tag-bad",
    description: "Existing bets will still settle.",
  },
  declined: {
    label: "Declined",
    tone: "",
    description: "The player declined this invitation.",
  },
  revoked: {
    label: "Revoked",
    tone: "",
    description: "Room access has ended.",
  },
};
const filters = computed(() => [
  { value: "all", label: "All", count: invitations.value.length },
  {
    value: "pending",
    label: "Pending",
    count: invitations.value.filter((i) => i.status === "pending").length,
  },
  {
    value: "accepted",
    label: "Accepted",
    count: invitations.value.filter((i) => i.status === "accepted").length,
  },
  {
    value: "revoking",
    label: "Ending access",
    count: invitations.value.filter((i) => i.status === "revoking").length,
  },
  {
    value: "inactive",
    label: "Inactive",
    count: invitations.value.filter((i) =>
      ["declined", "revoked"].includes(i.status),
    ).length,
  },
]);
const filtered = computed(() =>
  invitations.value.filter(
    (invite) =>
      filter.value === "all" ||
      (filter.value === "inactive"
        ? ["declined", "revoked"].includes(invite.status)
        : invite.status === filter.value),
  ),
);
const playerInvitations = computed(
  () => new Map(invitations.value.map((invite) => [invite.user_id, invite])),
);
function activeInvitation(userId: number) {
  const invitation = playerInvitations.value.get(userId);
  return invitation &&
    ["pending", "accepted", "revoking"].includes(invitation.status)
    ? invitation
    : undefined;
}

watch([search, inviteOpen], ([value, open], _, onCleanup) => {
  players.value = [];
  searchError.value = "";
  searching.value = false;
  if (!open || !value.trim() || !canInvite.value) return;
  let current = true;
  searching.value = true;
  const timer = setTimeout(async () => {
    try {
      const response = await api<{
        players: { id: number; name: string }[];
      }>(`/admin/players?search=${encodeURIComponent(value.trim())}`);
      if (current) players.value = response.players;
    } catch (problem) {
      if (current) searchError.value = errorMessage(problem);
    } finally {
      if (current) searching.value = false;
    }
  }, 250);
  onCleanup(() => {
    current = false;
    clearTimeout(timer);
  });
});

function openInvite() {
  error.value = "";
  inviteOpen.value = true;
  inviteDialog.value?.showModal();
}
function closeInvite() {
  if (busy.value !== null) return;
  inviteDialog.value?.close();
}
function resetSearch() {
  inviteOpen.value = false;
  search.value = "";
}
function confirmRevoke(invite: Invitation) {
  error.value = "";
  revokeTarget.value = invite;
  revokeDialog.value?.showModal();
}
function closeRevoke() {
  if (busy.value !== null) return;
  revokeDialog.value?.close();
}
async function change(
  userId: number,
  name: string,
  action: "invite" | "revoke",
) {
  if (busy.value !== null) return;
  busy.value = userId;
  error.value = "";
  flash.value = "";
  try {
    await api(`/admin/rooms/${props.roomId}/invitations`, {
      method: "POST",
      body: { user_id: userId, action },
    });
    await result.refresh();
    const updated = playerInvitations.value.get(userId);
    flash.value =
      action === "invite"
        ? `Invitation sent to ${name}.`
        : updated?.status === "revoking"
          ? `Access removal requested for ${name}. Existing bets will still settle.`
          : updated
            ? `Invitation or access revoked for ${name}.`
            : `Access change saved for ${name}. Refresh invitations to see the latest status.`;
    if (action === "invite") filter.value = "all";
    // Re-enable the opener before the dialog restores keyboard focus.
    busy.value = null;
    await nextTick();
    if (action === "invite") {
      inviteDialog.value?.close();
    } else {
      revokeDialog.value?.close();
      panel.value
        ?.querySelector<HTMLButtonElement>(
          '.vip-filters button[aria-pressed="true"]',
        )
        ?.focus();
    }
  } catch (problem) {
    error.value = errorMessage(problem);
  } finally {
    busy.value = null;
  }
}
</script>

<template>
  <section
    ref="panel"
    class="card vip-invitations"
    :aria-labelledby="`${id}-title`"
  >
    <header class="card-intro">
      <div class="vip-heading">
        <span class="vip-icon" aria-hidden="true">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.7"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="m3 7 4 4 5-7 5 7 4-4-2 12H5L3 7Z" />
            <path d="M8 16h8" />
          </svg>
        </span>
        <div>
          <p class="eyebrow">PRIVATE ROOM ACCESS</p>
          <h3 :id="`${id}-title`">VIP invitations</h3>
          <p class="muted">
            Invite your guests and manage who can join this table.
          </p>
        </div>
      </div>
      <button
        v-if="canInvite"
        type="button"
        class="btn btn-gold"
        :disabled="busy !== null || !result.data.value"
        @click="openInvite"
      >
        <span aria-hidden="true">+</span> Invite player
      </button>
    </header>

    <p v-if="flash" class="admin-flash" role="status">{{ flash }}</p>
    <p
      v-if="error && !inviteOpen && !revokeTarget"
      class="form-error"
      role="alert"
    >
      {{ error }}
    </p>
    <div v-if="result.error.value" class="vip-load-error">
      <p class="form-error" role="alert">
        {{ errorMessage(result.error.value) }}
      </p>
      <button
        type="button"
        class="btn btn-ghost small"
        :disabled="result.pending.value"
        @click="result.refresh()"
      >
        Retry invitations
      </button>
    </div>
    <Loading v-if="result.pending.value && !result.data.value" />
    <template v-else-if="result.data.value">
      <div
        class="vip-filters"
        role="group"
        aria-label="Filter invitations by status"
      >
        <button
          v-for="item in filters"
          :key="item.value"
          type="button"
          :aria-pressed="filter === item.value"
          @click="filter = item.value"
        >
          {{ item.label }} <span>{{ item.count }}</span>
        </button>
      </div>

      <table v-if="filtered.length" class="bets vip-table">
        <caption class="sr-only">
          VIP guest invitations
        </caption>
        <thead>
          <tr>
            <th scope="col">Player</th>
            <th scope="col">Invitation status</th>
            <th scope="col">Actions</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="invite in filtered" :key="invite.user_id">
            <td>
              <div class="vip-player">
                <span class="vip-avatar" aria-hidden="true">{{
                  invite.name.slice(0, 2).toUpperCase()
                }}</span>
                <strong>{{ invite.name }} · #{{ invite.user_id }}</strong>
              </div>
            </td>
            <td>
              <div class="vip-status">
                <span class="tag" :class="statusInfo[invite.status].tone">{{
                  statusInfo[invite.status].label
                }}</span>
                <small class="muted">{{
                  invite.status === "revoking"
                    ? `Access ends after round #${invite.revoke_round} settles.`
                    : statusInfo[invite.status].description
                }}</small>
              </div>
            </td>
            <td>
              <button
                v-if="
                  allowed('invitations.revoke') &&
                  ['pending', 'accepted'].includes(invite.status)
                "
                type="button"
                class="btn btn-ghost danger small"
                :disabled="busy !== null"
                :aria-label="`${invite.status === 'pending' ? 'Withdraw invitation' : 'Revoke access'} for ${invite.name}`"
                @click="confirmRevoke(invite)"
              >
                {{
                  invite.status === "pending"
                    ? "Withdraw invitation"
                    : "Revoke access"
                }}
              </button>
              <button
                v-else-if="
                  allowed('invitations.create') &&
                  ['declined', 'revoked'].includes(invite.status)
                "
                type="button"
                class="btn btn-ghost small"
                :disabled="busy !== null"
                :aria-label="`Reinvite ${invite.name}`"
                @click="change(invite.user_id, invite.name, 'invite')"
              >
                {{ busy === invite.user_id ? "Sending…" : "Reinvite" }}
              </button>
              <span v-else class="muted vip-no-action">{{
                invite.status === "revoking" ? "Awaiting settlement" : "—"
              }}</span>
            </td>
          </tr>
        </tbody>
      </table>
      <div v-else class="vip-empty">
        <h4>
          {{
            invitations.length
              ? "No invitations with this status"
              : "Your guest list starts here"
          }}
        </h4>
        <p class="muted">
          {{
            invitations.length
              ? "Choose another filter to see more guests."
              : "Invited players appear here. They can enter after accepting their invitation."
          }}
        </p>
        <button
          v-if="invitations.length"
          type="button"
          class="btn btn-ghost small"
          @click="filter = 'all'"
        >
          Show all invitations
        </button>
      </div>
      <p class="card-foot muted vip-note">
        Only verified players can be invited. Accepted guests keep access until
        you revoke it.
      </p>
    </template>

    <dialog
      v-if="canInvite"
      ref="inviteDialog"
      class="modal admin-modal vip-dialog"
      :aria-labelledby="`${id}-invite-title`"
      :aria-describedby="`${id}-invite-description`"
      @close="resetSearch"
      @cancel="busy !== null && $event.preventDefault()"
      @keydown.esc.stop.prevent="closeInvite"
      @click.self="closeInvite"
    >
      <header>
        <h2 :id="`${id}-invite-title`">Invite a player</h2>
        <p :id="`${id}-invite-description`" class="muted">
          Find a verified player to invite to this VIP room.
        </p>
      </header>
      <div class="form">
        <label
          >Search players by name or email
          <input
            v-model="search"
            type="search"
            placeholder="Enter a name or email"
            maxlength="60"
            autocomplete="off"
            autofocus
          />
        </label>
      </div>
      <p v-if="error || searchError" class="form-error" role="alert">
        {{ error || searchError }}
      </p>
      <div class="vip-search-results" :aria-busy="searching">
        <p v-if="searching" class="muted" role="status">
          Searching verified players…
        </p>
        <ul
          v-else-if="players.length"
          class="vip-player-list"
          aria-label="Matching players"
        >
          <li v-for="player in players" :key="player.id">
            <div class="vip-player">
              <span class="vip-avatar" aria-hidden="true">{{
                player.name.slice(0, 2).toUpperCase()
              }}</span>
              <div>
                <strong>{{ player.name }} · #{{ player.id }}</strong
                ><small v-if="activeInvitation(player.id)" class="muted">{{
                  statusInfo[activeInvitation(player.id)!.status].label
                }}</small>
              </div>
            </div>
            <button
              type="button"
              class="btn small"
              :class="activeInvitation(player.id) ? 'btn-ghost' : 'btn-gold'"
              :disabled="
                busy !== null ||
                !!activeInvitation(player.id) ||
                !result.data.value ||
                !!result.error.value
              "
              :aria-label="`${playerInvitations.has(player.id) && !activeInvitation(player.id) ? 'Reinvite' : 'Invite'} ${player.name}`"
              @click="change(player.id, player.name, 'invite')"
            >
              {{
                activeInvitation(player.id)
                  ? "Already invited"
                  : busy === player.id
                    ? "Sending…"
                    : playerInvitations.has(player.id)
                      ? "Reinvite"
                      : "Invite"
              }}
            </button>
          </li>
        </ul>
        <p v-else-if="search.trim() && !searchError" class="muted">
          No matching verified players. Try another name or email.
        </p>
        <p v-else-if="!searchError" class="muted">
          Search by name or email to find your next guest.
        </p>
      </div>
      <p class="muted vip-note">
        Players receive an invitation and must accept before joining.
      </p>
      <footer class="admin-modal-actions">
        <button
          type="button"
          class="btn btn-ghost"
          :disabled="busy !== null"
          @click="closeInvite"
        >
          Cancel
        </button>
      </footer>
    </dialog>

    <dialog
      v-if="allowed('invitations.revoke')"
      ref="revokeDialog"
      class="modal admin-modal vip-dialog"
      :aria-labelledby="`${id}-revoke-title`"
      :aria-describedby="`${id}-revoke-description`"
      @close="revokeTarget = null"
      @cancel="busy !== null && $event.preventDefault()"
      @keydown.esc.stop.prevent="closeRevoke"
      @click.self="closeRevoke"
    >
      <header>
        <h2 :id="`${id}-revoke-title`">
          {{
            revokeTarget?.status === "pending"
              ? "Withdraw invitation?"
              : "Revoke room access?"
          }}
        </h2>
        <p class="muted">{{ revokeTarget?.name }}</p>
      </header>
      <p :id="`${id}-revoke-description`" class="vip-revoke-copy">
        {{
          revokeTarget?.status === "pending"
            ? "This player will no longer be able to accept their invitation. You can invite them again later."
            : "Access ends immediately unless this guest has unsettled bets. In that case, access ends after their round settles, and additional bets are disabled. Existing bets will still settle."
        }}
      </p>
      <p v-if="error" class="form-error" role="alert">{{ error }}</p>
      <footer class="admin-modal-actions">
        <button
          type="button"
          class="btn btn-ghost"
          :disabled="busy !== null"
          autofocus
          @click="closeRevoke"
        >
          Cancel
        </button>
        <button
          v-if="revokeTarget"
          type="button"
          class="btn btn-danger"
          :disabled="busy !== null"
          @click="change(revokeTarget.user_id, revokeTarget.name, 'revoke')"
        >
          {{
            busy !== null
              ? "Saving…"
              : revokeTarget.status === "pending"
                ? "Confirm withdrawal"
                : "Confirm revoke access"
          }}
        </button>
      </footer>
    </dialog>
  </section>
</template>

<style scoped>
.vip-heading,
.vip-player {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}
.vip-heading .eyebrow {
  margin: 0 0 8px;
  font-size: 10px;
}
.vip-icon {
  display: grid;
  place-items: center;
  flex: none;
  width: 48px;
  height: 48px;
  border-radius: 16px;
  background: var(--accent-soft);
  color: var(--accent);
}
.vip-icon svg {
  width: 26px;
  height: 26px;
}
.vip-filters {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 6px;
  margin-bottom: 18px;
  background: var(--panel-2);
  border-radius: 14px;
}
.vip-filters button {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 12px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  color: var(--muted);
  font-size: 12px;
  font-weight: 600;
}
.vip-filters button span {
  padding: 1px 6px;
  border-radius: 6px;
  background: var(--panel);
  font-size: 11px;
}
.vip-filters button[aria-pressed="true"] {
  background: var(--accent);
  color: var(--panel);
}
.vip-filters button[aria-pressed="true"] span {
  color: var(--accent);
}
.vip-filters button:focus-visible {
  outline: 3px solid var(--accent);
  outline-offset: 2px;
}
.vip-table {
  table-layout: fixed;
}
.vip-table th:first-child {
  width: 32%;
}
.vip-table th:last-child {
  width: 26%;
}
.vip-table td:last-child,
.vip-table th:last-child {
  text-align: right;
}
.vip-player strong {
  overflow-wrap: anywhere;
  font-size: 14px;
}
.vip-player small {
  display: block;
  margin-top: 3px;
}
.vip-avatar {
  display: grid;
  place-items: center;
  flex: none;
  width: 36px;
  height: 36px;
  border: 1px solid var(--line-strong);
  border-radius: 12px;
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 11px;
  font-weight: 700;
}
.vip-status {
  display: grid;
  justify-items: start;
  gap: 6px;
}
.vip-status small,
.vip-no-action,
.vip-note {
  font-size: 12px;
}
.vip-empty {
  display: grid;
  justify-items: center;
  gap: 12px;
  padding: 36px 20px;
  border: 1px dashed var(--line-strong);
  border-radius: 14px;
  text-align: center;
}
.vip-empty p {
  max-width: 400px;
  font-size: 14px;
}
.vip-load-error {
  display: grid;
  justify-items: start;
  gap: 10px;
  margin-bottom: 16px;
}
.vip-dialog {
  margin: auto;
  width: min(560px, calc(100% - 32px));
  max-height: calc(100dvh - 32px);
  color: var(--text);
}
.vip-dialog:not([open]) {
  display: none;
}
.vip-dialog::backdrop {
  background: #2b1f6359;
  backdrop-filter: blur(6px);
}
.vip-search-results {
  min-height: 120px;
  max-height: 320px;
  overflow-y: auto;
}
.vip-search-results > p {
  padding: 24px 8px;
  text-align: center;
  font-size: 14px;
}
.vip-player-list {
  list-style: none;
  padding: 0;
  margin: 0;
}
.vip-player-list li {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  padding: 14px 0;
  border-bottom: 1px solid var(--line);
}
.vip-player-list .btn {
  flex: none;
}
.vip-revoke-copy {
  font-size: 14px;
  line-height: 1.7;
}
@media (max-width: 640px) {
  .vip-invitations > .card-intro {
    flex-wrap: wrap;
  }
  .vip-heading {
    align-items: flex-start;
  }
  .vip-icon {
    width: 40px;
    height: 40px;
    border-radius: 12px;
  }
  .vip-table,
  .vip-table tbody,
  .vip-table tr,
  .vip-table td {
    display: block;
    width: 100%;
  }
  .vip-table thead {
    display: none;
  }
  .vip-table tbody tr {
    padding: 16px 0;
    border-bottom: 1px solid var(--line);
  }
  .vip-table tbody tr:last-child {
    border: 0;
  }
  .vip-table tbody td {
    padding: 6px 0;
    border: 0;
  }
  .vip-table tbody td:last-child {
    text-align: left;
  }
  .vip-dialog {
    padding: 22px;
  }
  .vip-dialog .admin-modal-actions {
    flex-wrap: wrap;
  }
}
</style>
