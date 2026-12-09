<script setup lang="ts">
import type { Room, User, Side, Bet } from "#shared/types/game";
const { allowed } = usePermissions();
const canEditStreams = computed(
  () =>
    props.room.game_mode !== "algorithm" &&
    (allowed("streams.update") || allowed("staff_streams.update")),
);
const sides: Side[] = ["kara", "krus"];
const api = useApi("admin");
const props = defineProps<{ room: Room; reload: () => void }>();
const error = ref(""),
  success = ref(""),
  busy = ref(false),
  edit = ref(false),
  confirm = ref<{
    action: "settle" | "final";
    result?: Side;
    round_number: number;
  } | null>(null);
const clearMessages = () => {
  success.value = "";
  error.value = "";
};
onMounted(clearMessages);
watch([() => props.room.id], clearMessages, {
  flush: "post",
});
const ended = computed(
  () => props.room.final && props.room.status === "settled",
);
const between = computed(
  () =>
    ["waiting", "settled", "break"].includes(props.room.status) &&
    (!ended.value || props.room.game_mode === "algorithm"),
);
async function action(
  action: string,
  result?: Side,
  roundNumber = props.room.round_number,
) {
  busy.value = true;
  error.value = "";
  success.value = "";
  try {
    await api(`/admin/rooms/${props.room.id}/action`, {
      method: "POST",
      body: {
        action,
        result,
        round_number: roundNumber,
      },
    });
    confirm.value = null;
    success.value =
      action === "auto_start"
        ? "Auto toss is on. Mark a round as final to finish the run."
        : action === "final" && props.room.game_mode === "algorithm"
          ? "Final round set. No further round starts until staff opens betting or auto toss again."
          : action === "settle"
            ? `${result!.toUpperCase()} confirmed. Payouts have been settled.`
            : action === "break"
              ? "The room is on a break."
              : "Betting is open. The countdown has started.";
    props.reload();
  } catch (e) {
    error.value = errorMessage(e);
    confirm.value = null;
  } finally {
    busy.value = false;
  }
}
async function confirmAction() {
  if (confirm.value)
    await action(confirm.value.action, confirm.value.result, confirm.value.round_number);
}
</script>

<template>
  <div class="room-page">
    <nav class="crumbs" aria-label="Breadcrumb">
      <NuxtLink to="/admin/rooms">Rooms</NuxtLink><span>/</span><span>{{ props.room.name }}</span>
    </nav>

    <header class="room-head">
      <div>
        <p class="eyebrow">TABLE {{ String(props.room.id).padStart(2, "0") }} · ROUND {{ String(props.room.round_number).padStart(3, "0") }}</p>
        <h1 class="page-title">{{ props.room.name }}</h1>
        <p class="muted">{{ props.room.subtitle }}</p>
        <span class="tag">{{ room.game_mode === "algorithm" ? "Virtual toss" : "Live toss" }}</span>
      </div>
      <button
        v-if="allowed('rooms.update') || canEditStreams"
        type="button"
        class="btn btn-ghost"
        :disabled="['betting', 'closed'].includes(props.room.status) && !canEditStreams"
        @click="edit = true"
      >
        Edit settings
      </button>
    </header>

    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    <p v-if="success" class="form-ok" role="status">{{ success }}</p>
    <RoomPlayerRequirement :room="room" />
    <div v-if="props.room.final" class="banner">
      {{ ended ? room.game_mode === "algorithm" ? "Final round complete. Start betting or auto toss to resume." : "Final round complete. This table is closed." : "Final round announced to all players." }}
    </div>

    <div class="room-layout admin-room-layout">
      <div class="room-main">
        <GameStreams :room="props.room" />

        <div class="sides">
          <div v-for="side in sides" :key="side" class="card pool-card" :class="`side-${side}`">
            <CoinFace :side="side" :size="40" />
            <small>{{ side.toUpperCase() }} POOL</small>
            <b>{{ credits(props.room[`pool_${side}`]) }} coins</b>
          </div>
        </div>

        <section class="card">
          <header class="card-head"><h3>Round history</h3><small class="muted">LAST 12 ROUNDS</small></header>
          <div v-if="props.room.history.length" class="table-wrap">
            <table class="bets">
              <thead><tr><th>Round</th><th>Result</th><th>Coins</th><th>Total pool</th><th>Fee</th></tr></thead>
              <tbody>
                <tr v-for="h in props.room.history" :key="h.round_number">
                  <td>#{{ h.round_number }}</td>
                  <td><span :class="`tag tag-${h.result}`">{{ h.result.toUpperCase() }}</span></td>
                  <td>{{ h.coin_faces?.map(s => s.toUpperCase()).join(" · ") || "—" }}</td>
                  <td>{{ credits(h.pool) }} coins</td>
                  <td>{{ credits(h.fee) }} coins</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-else class="muted">No completed rounds yet.</p>
        </section>
      </div>

      <aside class="host-side">
        <div class="host-panel">
          <header class="host-head"><h3>Host controls</h3><StatusPill :status="props.room.status" :final="room.game_mode === 'live' && room.final" /></header>
          <div class="host-countdown">
            <p class="eyebrow">BETTING COUNTDOWN</p>
            <p class="countdown" :class="{ 'waiting-count': room.status === 'waiting_players' }"><GameCountdown :status="props.room.status" :closes-at="props.room.closes_at" /></p>
            <p class="fine center">{{ props.room.duration }}-second countdown · Tosses when the player requirement is met</p>
          </div>
          <div class="host-stats">
            <div><small>Participants</small><b>{{ props.room.players }}</b></div>
            <div><small>Total pool</small><b>{{ credits(props.room.pool_kara + props.room.pool_krus) }} coins</b></div>
          </div>

          <div v-if="room.game_mode === 'algorithm'" class="stack">
            <p class="fine">Three coins toss automatically when betting closes. Auto toss pauses {{ room.auto_toss_delay }} seconds after each result.</p>
            <button v-if="!room.auto_toss && allowed('rounds.start')" type="button" class="btn btn-gold wide" :disabled="busy || (!!room.final && !ended)" @click="action('auto_start')">Start auto toss</button>
            <p v-if="room.auto_toss" class="fine" role="status">Auto toss is on. Mark the current round as final to finish the run.</p>
          </div>
          <template v-if="props.room.status === 'closed' && room.game_mode === 'live' && allowed('rounds.settle')">
            <AdminCoinDetection :room="room" :reload="reload" />
            <p><strong>Which side won the three-coin toss?</strong></p>
            <p class="muted">Confirm the result from the live toss. Settlement is permanent.</p>
            <div class="sides">
              <button v-for="s in sides" :key="s" type="button" class="side" :class="`side-${s}`" :disabled="busy" @click="confirm = { action: 'settle', result: s, round_number: room.round_number }">
                <CoinFace :side="s" :size="48" />
                <strong>{{ s.toUpperCase() }} wins</strong>
              </button>
            </div>
          </template>
          <template v-else-if="props.room.status !== 'closed'">
            <button v-if="allowed('rounds.start')" type="button" class="btn btn-gold wide" :disabled="!between || busy || room.auto_toss" @click="action('start')">
              <template v-if="props.room.status === 'waiting_players'">Waiting for players</template>
              <template v-else-if="props.room.status === 'betting'">Betting in progress</template>
              <template v-else-if="ended && room.game_mode === 'live'">Room ended</template>
              <template v-else>{{ props.room.status === "break" ? "Resume with a new round" : "Start betting" }}</template>
            </button>
            <div class="host-row">
              <button v-if="!room.auto_toss && allowed('rounds.break')" type="button" class="btn btn-ghost" :disabled="!between || !!room.final || props.room.status === 'break' || busy" @click="action('break')">Take a break</button>
            </div>
          </template>
          <button v-if="allowed('rounds.final')" type="button" class="btn btn-ghost wide" :disabled="busy || !!room.final || (room.game_mode === 'live' && !between)" @click="confirm = { action: 'final', round_number: room.round_number }">Final round</button>
          <p class="fine">
            {{ room.game_mode === "algorithm" ? "The app generates the three faces and settles the majority result automatically." : props.room.status === "betting" ? "Betting closes automatically. Result controls unlock when the countdown ends." : "Three coins decide the round. Two or more matching faces win. All actions are recorded." }}
          </p>
        </div>
      </aside>
    </div>

    <AdminRoomEditor
      v-if="edit"
      :room="props.room"
      @refresh="props.reload"
      @close="edit = false"
      @saved="edit = false; props.reload()"
    />

    <AdminModal
      v-if="confirm"
      :title="confirm.action === 'settle' ? `Confirm ${confirm.result?.toUpperCase()} wins?` : 'Make this the final round?'"
      @close="!busy && (confirm = null)"
    >
      <p>
        {{
          confirm.action === "settle"
            ? `This settles round #${props.room.round_number}, distributes 95% of the pool to ${confirm.result?.toUpperCase()} bets, and records your confirmation. This action cannot be undone.`
            : room.game_mode === "algorithm"
              ? "After the final round settles, no next round opens until staff chooses Start auto toss or Start betting again."
              : "Players will see a final-round announcement as betting opens. After settlement, this room cannot start another round."
        }}
      </p>
      <p v-if="confirm.action === 'settle' && !props.room[`pool_${confirm.result || 'kara'}`]" class="form-ok" role="status">
        No bets on the winning side. All bets lose and return zero; no fee is charged.
      </p>
      <template #actions>
        <button type="button" class="btn btn-ghost" :disabled="busy" @click="confirm = null">Cancel</button>
        <button type="button" class="btn btn-gold" :disabled="busy" @click="confirmAction">{{ busy ? "Please wait…" : "Confirm & continue" }}</button>
      </template>
    </AdminModal>
  </div>
</template>

<style scoped>
.waiting-count { font-size: 1.25rem; }
</style>
