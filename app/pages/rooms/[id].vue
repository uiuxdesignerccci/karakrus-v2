<script setup lang="ts">
import type {
  Bet,
  Room,
  SettlementSummary,
  Side,
} from "#shared/types/game";

import { bettingOpen } from "#shared/utils/betting";

const route = useRoute();
const roomId = computed(() => String(route.params.id));
const { user, refresh: refreshUser } = useAccount("player");
const api = useApi("player");
const {
  roomFullscreen,
  videoFullscreen,
  busy: fullscreenBusy,
  toggleRoom,
  toggleVideo,
  exit: exitFullscreen,
} = useRoomFullscreen();

/**
 * The video fills the room. The right panel holds the bet slip with the room
 * chat under it; hidden, it waits as a launcher in the bottom-right corner.
 * Game info opens from the tool group.
 */
const panelOpen = ref(false);
/**
 * The bet slip's layout stays in place until its closing animation ends, so
 * the video doesn't jump while the slip slides away.
 */
const panelShown = ref(false);
watch(panelOpen, (open) => {
  if (open) panelShown.value = true;
  // With floating chat on (phones) the slip isn't removed, so nothing animates out.
  else if (chatOverlay.value) panelShown.value = false;
});
const panelId = useId();
/** Chat can be folded down to its header; the choice is remembered on this device. */
const chatHidden = ref(false);
/**
 * Phones: "watch mode" (panel closed) shows the video with an optional
 * livestream chat over it; "bet mode" (panel open) puts the video on top and
 * docks the panel below it.
 */
const mobile = ref(false);
const watchChat = ref(false);
/** Livestream chat over the video, on phones, in both watch and bet mode. */
const chatOverlay = computed(() => mobile.value && watchChat.value && !!user.value);
watch(watchChat, (on) => {
  try {
    localStorage.setItem("kk-room-watch-chat", on ? "1" : "0");
  } catch {
    /* storage unavailable */
  }
});
const chatBodyId = useId();
watch(chatHidden, (hidden) => {
  try {
    localStorage.setItem("kk-room-chat-hidden", hidden ? "1" : "0");
  } catch {
    /* storage unavailable */
  }
});
/** Game info and history open as popovers under the tool group, one at a time. */
type PopId = "info" | "history";
const pop = ref<PopId | null>(null);
const infoId = useId();
const historyId = useId();
const historyTab = ref<"results" | "bets">("results");
watch(pop, async (open) => {
  if (!open) return;
  await nextTick();
  document.querySelector<HTMLButtonElement>(".room-info-pop .room-chat-hide")?.focus({ preventScroll: true });
});
async function closePop() {
  const was = pop.value;
  pop.value = null;
  await nextTick();
  if (was) document.querySelector<HTMLButtonElement>(`[data-room-pop-toggle="${was}"]`)?.focus({ preventScroll: true });
}
// Opening the full how-to-play guide (from Game info) closes the popover under it.
const { open: howToPlayOpen } = useHowToPlay();
watch(howToPlayOpen, (open) => {
  if (open) pop.value = null;
});
function togglePop(id: PopId) {
  if (pop.value === id) void closePop();
  else pop.value = id;
}
const canBetNow = computed(() => !!room.value && bettingOpen(room.value) && room.value.access !== "revoking" && user.value?.role === "player");

useHead({ htmlAttrs: { class: "room-immersive" } });

const request = useAsyncData(
  () => "player-room:" + roomId.value,
  () => api<{ room: Room; bets: Bet[]; personal_result: SettlementSummary | null }>("/rooms/" + roomId.value),
  { watch: [roomId] },
);
const room = computed(() =>
  request.error.value ? null : request.data.value?.room || null,
);
useRoomSounds(room);
const bets = computed(() => request.data.value?.bets || []);
const settlement = ref<SettlementSummary | null>(null);
const error = ref("");
const notice = ref("");

const load = () => request.refresh();
useLive(load);
useRoomPresence(room);
await request;

// A revoked VIP guest loses room access once the round settles; show their settlement instead.
watch(
  request.error,
  async (value) => {
    error.value = value ? errorMessage(value) : "";
    if (!value || !user.value) return;
    const requestedRoom = roomId.value;
    const requestedUser = user.value.id;
    try {
      const summary = (
        await api<{ summary: SettlementSummary | null }>(
          `/rooms/${requestedRoom}/settlement`,
        )
      ).summary;
      if (roomId.value !== requestedRoom || user.value?.id !== requestedUser) return;
      settlement.value = summary;
      if (settlement.value) await refreshUser();
    } catch {
      /* The room may have been deleted or the session expired. */
    }
  },
  { immediate: true },
);
watch(
  () => user.value?.id,
  () => {
    request.clear();
    settlement.value = null;
    void request.refresh();
  },
);

const { enqueue: enqueueResult } = useResultEffects();
watch(
  roomId,
  () => {
    settlement.value = null;
  },
  { flush: "sync" },
);
let outcomeScope = "";
let outcomeInitialized = false;
let seenOutcomeRound = 0;
let observedOutcomeRound = 0;
watch(
  [
    roomId,
    () => user.value?.id,
    room,
    () => request.data.value?.personal_result,
    settlement,
  ],
  () => {
    if (import.meta.server) return;
    const scope = `${user.value?.id ?? "guest"}:${roomId.value}`;
    if (scope !== outcomeScope) {
      outcomeScope = scope;
      outcomeInitialized = false;
      seenOutcomeRound = observedOutcomeRound = 0;
    }
    if (user.value?.role !== "player") {
      return;
    }
    const current = room.value?.id === Number(roomId.value) ? room.value : null;
    const summary =
      current?.status === "settled"
        ? request.data.value?.personal_result
        : !current
          ? settlement.value
          : null;
    if (!outcomeInitialized) {
      if (!current && !summary) return;
      // Opening a completed round is history, rather than a new personal result.
      seenOutcomeRound = current
        ? current.status === "settled"
          ? current.round_number
          : (current.history[0]?.round_number ?? 0)
        : summary!.round_number;
      observedOutcomeRound = current?.round_number ?? summary!.round_number;
      outcomeInitialized = true;
      return;
    }
    if (current) {
      if (current.round_number < observedOutcomeRound) return;
      observedOutcomeRound = current.round_number;
      if (current.status === "settled" && !summary)
        seenOutcomeRound = Math.max(seenOutcomeRound, current.round_number);
    }
    if (!summary || summary.round_number <= seenOutcomeRound) return;
    seenOutcomeRound = summary.round_number;
    if (
      summary.round_number !== observedOutcomeRound ||
      (current && current.status !== "settled")
    )
      return;
    enqueueResult(Number(roomId.value), summary, current?.name);
  },
  { immediate: true, flush: "post" },
);

/**
 * Betting is direct: each chip dropped on a side is a bet. ×2 bets your
 * current round total again on each side; Reset refunds the round's bets
 * while betting is still open.
 */
const placing = ref(false);
watch([roomId, () => user.value?.id], () => {
  void exitFullscreen();
});
watch(room, (value) => {
  if (!value) void exitFullscreen();
});
const roundBets = computed(() =>
  bets.value.filter((b) => room.value && b.round_number === room.value.round_number && !b.settled),
);
function openRound() {
  const current = room.value;
  if (!current || !bettingOpen(current)) {
    error.value = "Betting is closed. Wait for the next round.";
    return null;
  }
  return current;
}
async function betAction(work: () => Promise<string>) {
  if (placing.value) return;
  error.value = "";
  notice.value = "";
  placing.value = true;
  try {
    notice.value = await work();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    await load();
    await refreshUser();
    placing.value = false;
  }
}
const postBet = (current: Room, side: Side, cents: number) =>
  api(`/rooms/${current.id}/bets`, {
    method: "POST",
    body: { side, amount: cents, round_number: current.round_number },
  });

function placeChip(side: Side, amountCr: number) {
  const current = openRound();
  if (!current) return;
  const cents = Math.round(amountCr * 100);
  void betAction(async () => {
    await postBet(current, side, cents);
    return `${formatCredits(cents)} coins on ${side.toUpperCase()}.`;
  });
}
function doubleBets() {
  const current = openRound();
  if (!current) return;
  const totals = { kara: 0, krus: 0 };
  for (const b of roundBets.value) totals[b.side] += b.amount;
  const sum = totals.kara + totals.krus;
  if (!sum) return;
  if (sum > (user.value?.balance ?? 0)) {
    error.value = "Not enough coins to double your bet.";
    return;
  }
  void betAction(async () => {
    for (const side of ["kara", "krus"] as const) {
      // One bet may not exceed the table maximum; split larger doubles.
      let left = totals[side];
      while (left > 0) {
        const part = Math.min(left, current.max_bet);
        await postBet(current, side, part);
        left -= part;
      }
    }
    return `Bet doubled to ${formatCredits(sum * 2)} coins.`;
  });
}
function resetBets() {
  const current = openRound();
  if (!current) return;
  void betAction(async () => {
    const { refunded } = await api<{ refunded: number }>(`/rooms/${current.id}/bets`, {
      method: "DELETE",
      body: { round_number: current.round_number },
    });
    return refunded ? `${formatCredits(refunded)} coins returned.` : "";
  });
}

// Wide screens open the panel beside the video; phones start on the video alone.
let phoneQuery: MediaQueryList | undefined;
const updatePhone = () => (mobile.value = phoneQuery?.matches ?? false);
onMounted(() => {
  phoneQuery = window.matchMedia("(max-width: 720px)");
  updatePhone();
  phoneQuery.addEventListener("change", updatePhone);
  if (window.matchMedia("(min-width: 1024px)").matches) panelOpen.value = panelShown.value = true;
  try {
    chatHidden.value = localStorage.getItem("kk-room-chat-hidden") === "1";
    watchChat.value = localStorage.getItem("kk-room-watch-chat") === "1";
  } catch {
    /* storage unavailable */
  }
});
onBeforeUnmount(() => phoneQuery?.removeEventListener("change", updatePhone));

useHead(() => ({
  title: `${room.value?.name ?? "Room"} · Kara Krus`,
}));
</script>

<template>
  <div v-if="room" class="room-view" :class="{ 'is-room-fullscreen': roomFullscreen, 'is-panel-open': panelShown, 'is-chat-hidden': chatHidden && !chatOverlay, 'is-watch-chat': chatOverlay && !panelOpen, 'is-bet-chat': chatOverlay && panelOpen, 'is-guest': !user }">
    <section class="room-stage" aria-label="Table">
      <RoomVideo v-if="user" :room="room" :fullscreen="videoFullscreen" :fullscreen-busy="fullscreenBusy" @fullscreen="toggleVideo" />
      <RoomSignInGate v-else />

      <header class="room-hud">
        <div class="room-id">
          <NuxtLink to="/lobby" class="room-back" aria-label="Back to lobby" title="Back to lobby">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18 9 12l6-6" /></svg>
          </NuxtLink>
          <div class="room-id-text">
            <RoomTablePicker :room="room" />
            <p class="room-id-meta">
              <span>Round {{ String(room.round_number).padStart(3, "0") }}</span>
              <span class="room-id-status" :class="`is-${room.status}`">{{ statusLabel(room.status, room.game_mode === 'live' && room.final) }}</span>
            </p>
          </div>
        </div>
      </header>

      <div class="room-overlay-notes">
        <RoomPlayerRequirement :room="room" />
        <div v-if="room.final" class="banner">
          {{
            room.status === "settled"
              ? room.game_mode === "algorithm" ? "Final round complete. Waiting for staff to open betting again." : "The final round is complete. Thanks for taking a seat."
              : "Final round · the last flip at this table"
          }}
        </div>
        <p v-if="room.access === 'revoking'" class="banner banner-note" role="alert">
          Your access ends after this round settles. You can watch and chat, but additional bets are disabled.
        </p>
        <template v-if="!panelOpen">
          <p v-if="error" class="form-error room-toast" role="alert">{{ error }}</p>
          <p v-else-if="notice" class="form-ok room-toast" role="status">{{ notice }}</p>
        </template>
      </div>
    </section>

    <div class="room-top-group">
      <div class="room-tools">
        <NotificationCenter />
        <SoundToggle class="room-tool" />
        <button type="button" class="room-tool" :aria-label="roomFullscreen ? 'Exit room fullscreen' : 'Enter room fullscreen'" :title="roomFullscreen ? 'Exit fullscreen' : 'Fullscreen'" :aria-pressed="roomFullscreen" :disabled="fullscreenBusy" @click="toggleRoom">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path v-if="roomFullscreen" d="M9 3v6H3M15 3v6h6M9 21v-6H3M15 21v-6h6" /><path v-else d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg>
        </button>
        <button
          type="button"
          class="room-tool"
          :class="{ 'is-active': pop === 'history' }"
          data-room-pop-toggle="history"
          aria-label="History"
          title="History"
          :aria-expanded="pop === 'history'"
          :aria-controls="historyId"
          @click="togglePop('history')"
        >
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2" /></svg>
        </button>
        <button
          type="button"
          class="room-tool"
          :class="{ 'is-active': pop === 'info' }"
          data-room-pop-toggle="info"
          aria-label="Game info"
          title="Game info"
          :aria-expanded="pop === 'info'"
          :aria-controls="infoId"
          @click="togglePop('info')"
        >
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 11v5M12 8h.01" /></svg>
        </button>
      </div>
      <NuxtLink
        v-if="user"
        to="/buy-credits"
        class="wallet room-wallet"
        :title="`${formatCredits(user.balance)} coins · Buy credits`"
        :aria-label="`Coin balance: ${formatCredits(user.balance)} coins. Buy credits`"
      >
        <b>{{ formatCredits(user.balance) }}</b> <small>coins</small>
        <span class="wallet-add" aria-hidden="true">+</span>
      </NuxtLink>
    </div>

    <Transition name="room-panel" @after-leave="panelShown = panelOpen">
    <aside v-show="panelOpen || chatOverlay" :id="panelId" class="room-panel" :aria-label="panelOpen ? 'Bet slip' : 'Room chat'">
      <header class="room-panel-head">
        <h2>Bet slip</h2>
        <button
          v-if="user && mobile"
          type="button"
          class="room-sheet-chat"
          :class="{ 'is-on': watchChat }"
          :aria-pressed="watchChat"
          :aria-label="watchChat ? 'Hide chat over the video' : 'Show chat over the video'"
          @click="watchChat = !watchChat"
        >
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z" /></svg>
          Chat
        </button>
        <button type="button" class="room-panel-hide" aria-label="Hide bet slip" title="Hide bet slip" @click="panelOpen = false">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
        </button>
      </header>
      <div class="room-panel-scroll">
        <div class="room-panel-bet" data-room-panel="bet">
          <RoomBetPanel
            :room="room"
            :balance="user?.balance ?? 0"
            :bets="bets"
            :placing="placing"
            :guest="!user || user.role !== 'player'"
            @place="placeChip"
            @double="doubleBets"
            @reset="resetBets"
          />
          <p v-if="error" class="form-error" role="alert">{{ error }}</p>
          <p v-if="notice" class="form-ok" role="status">{{ notice }}</p>
        </div>

        <section v-if="user" class="room-panel-chat" aria-labelledby="room-chat-title">
          <header class="rpanel-head room-panel-chat-head">
            <span class="rpanel-icon tone-purple" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 9a2 2 0 0 1-2 2H6l-4 4V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2z" /><path d="M18 9h2a2 2 0 0 1 2 2v11l-4-4h-6a2 2 0 0 1-2-2v-1" /></svg>
            </span>
            <div class="rpanel-title">
              <h3 id="room-chat-title">Room chat</h3>
              <span class="rpanel-sub">A conversation at your table</span>
            </div>
            <button
              type="button"
              class="room-chat-fold"
              :aria-expanded="!chatHidden"
              :aria-controls="chatBodyId"
              :aria-label="chatHidden ? 'Show chat' : 'Hide chat'"
              :title="chatHidden ? 'Show chat' : 'Hide chat'"
              @click="chatHidden = !chatHidden"
            >
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path :d="chatHidden ? 'm6 15 6-6 6 6' : 'm6 9 6 6 6-6'" /></svg>
            </button>
          </header>
          <RoomChat v-show="!chatHidden || chatOverlay" :id="chatBodyId" :room-id="room.id" :user="user" class="room-panel-chat-body" data-room-panel="chat" />
        </section>
      </div>
    </aside>
    </Transition>

    <template v-if="pop">
      <div class="room-info-scrim" aria-hidden="true" @click="closePop" />
      <div
        :id="pop === 'info' ? infoId : historyId"
        class="room-info-pop"
        :class="`is-${pop}`"
        role="dialog"
        :aria-label="pop === 'info' ? 'Game info' : 'History'"
        @keydown.esc.stop.prevent="closePop"
      >
        <header class="room-info-pop-head">
          <h2>{{ pop === "info" ? "Game info" : "History" }}</h2>
          <button type="button" class="room-chat-hide" :aria-label="pop === 'info' ? 'Close game info' : 'Close history'" @click="closePop">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6" /></svg>
          </button>
        </header>
        <RoomInfoBar v-if="pop === 'info'" :room="room" expanded data-room-panel="info" />
        <template v-else>
          <div v-if="user" class="room-pop-tabs" role="tablist" aria-label="History">
            <button type="button" role="tab" :aria-selected="historyTab === 'results'" @click="historyTab = 'results'">Results</button>
            <button type="button" role="tab" :aria-selected="historyTab === 'bets'" @click="historyTab = 'bets'">My bets</button>
          </div>
          <div class="room-pop-body" role="tabpanel">
            <RoomRecentFlips v-if="!user || historyTab === 'results'" :history="room.history" strip data-room-panel="history" />
            <RoomBetsList v-else :bets="bets" data-room-panel="bets" />
          </div>
        </template>
      </div>
    </template>

    <!-- Phones, watch mode: chat on/off sits opposite the bet launcher. -->
    <button
      v-if="user && mobile && !panelOpen"
      type="button"
      class="room-launcher room-chat-switch"
      :class="{ 'is-on': watchChat }"
      :aria-pressed="watchChat"
      @click="watchChat = !watchChat"
    >
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z" /></svg>
      Chat
      <span class="room-chat-switch-state" aria-hidden="true">{{ watchChat ? "On" : "Off" }}</span>
    </button>

    <!-- A hidden bet slip waits as a launcher in the bottom-right corner. -->
    <Transition name="room-launch">
      <button
        v-if="!panelOpen"
        type="button"
        class="room-launcher room-bet-launcher"
        :class="{ 'is-hot': canBetNow }"
        :aria-controls="panelId"
        aria-expanded="false"
        :title="canBetNow ? 'Betting is open' : undefined"
        @click="panelOpen = true"
      >
        <span class="room-bet-launcher-coin" aria-hidden="true">K</span>
        Bet slip
      </button>
    </Transition>
  </div>

  <div v-else class="page">
    <section v-if="settlement" class="card profile-card" role="status">
      <h2>Round #{{ settlement.round_number }} settled</h2>
      <p>
        Your bet: {{ formatCredits(settlement.amount) }} coins · Your return:
        {{ formatCredits(settlement.payout) }} coins.
      </p>
      <p class="muted">Your VIP room access has ended.</p>
      <NuxtLink to="/lobby" class="btn btn-gold">Return to lobby</NuxtLink>
    </section>
    <template v-else>
      <p v-if="error" class="form-error" role="alert">{{ error }}</p>
      <Loading v-else />
      <NuxtLink to="/lobby">Back to lobby</NuxtLink>
    </template>
  </div>
</template>

<style src="~/assets/css/room-immersive.css"></style>
