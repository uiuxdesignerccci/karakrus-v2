<script setup lang="ts">
import type { Room } from "#shared/types/game";
const props = defineProps<{ room?: Room }>();
const emit = defineEmits<{ close: []; saved: [id: number]; refresh: [] }>();
const api = useApi("admin");
const { allowed } = usePermissions();
const waitingPlayers = computed(() => props.room?.status === "waiting_players");
const roomLocked = computed(
  () =>
    !!props.room &&
    (props.room.auto_toss || ["betting", "waiting_players", "closed"].includes(props.room.status)),
);
const tabs = computed(() => [
  ...(!props.room || allowed("rooms.update")
    ? [{ label: "Room details", value: "details" }]
    : []),
  ...(props.room && props.room.game_mode !== "algorithm" &&
  (allowed("streams.update") || allowed("staff_streams.update"))
    ? [{ label: "Streaming", value: "streaming" }]
    : []),
  ...(props.room && props.room.game_mode !== "algorithm" && allowed("rooms.update")
    ? [{ label: "AI detection", value: "detection" }]
    : []),
]);
const tab = ref(tabs.value[0]?.value || "details");
watch(tabs, (items) => {
  if (!items.some((item) => item.value === tab.value)) {
    if (items[0]) tab.value = items[0].value;
    else emit("close");
  }
});
const state = reactive({
  visibility: props.room?.visibility || "public",
  name: props.room?.name || "",
  subtitle: props.room?.subtitle || "",
  min_bet: props.room ? props.room.min_bet / 100 : 10,
  max_bet: props.room ? props.room.max_bet / 100 : 1000,
  duration: props.room?.duration || 30,
  game_mode: props.room?.game_mode || "live",
  auto_toss_delay: props.room?.auto_toss_delay ?? 30,
  min_players: props.room?.min_players ?? 2,
});
const error = ref(""),
  busy = ref(false);
const fieldErrors = reactive<Record<string, string>>({});
function validate() {
  for (const key of Object.keys(fieldErrors)) delete fieldErrors[key];
  if (!Number.isInteger(state.min_players) || state.min_players < 1 || state.min_players > 1000)
    fieldErrors.min_players = "Use a whole number from 1 to 1,000.";
  if (!state.name.trim() || state.name.length > 60)
    fieldErrors.name = "Enter a room name up to 60 characters.";
  if (
    !Number.isInteger(Number(state.duration)) ||
    state.duration < 5 ||
    state.duration > 300
  )
    fieldErrors.duration = "Use 5–300 seconds.";
  if (
    !Number.isInteger(state.auto_toss_delay) ||
    state.auto_toss_delay < 5 ||
    state.auto_toss_delay > 300
  )
    fieldErrors.auto_toss_delay = "Use 5–300 seconds.";
  if (!Number.isFinite(state.min_bet) || state.min_bet < 1)
    fieldErrors.min_bet = "Minimum bet is 1 coin.";
  if (
    !Number.isFinite(state.max_bet) ||
    state.max_bet < state.min_bet ||
    state.max_bet > 1000000
  )
    fieldErrors.max_bet =
      "Choose a maximum from the minimum bet to 1,000,000 coins.";
  return !Object.keys(fieldErrors).length;
}
async function save() {
  if (!validate()) return;
  busy.value = true;
  error.value = "";
  try {
    const result = await api<{ id?: number }>(
      props.room ? `/admin/rooms/${props.room.id}` : "/admin/rooms",
      {
        method: props.room ? "PUT" : "POST",
        body: waitingPlayers.value ? { min_players: state.min_players } : {
          ...state,
          duration: Number(state.duration),
          min_bet: Math.round(state.min_bet * 100),
          max_bet: Math.round(state.max_bet * 100),
        },
      },
    );
    emit("saved", props.room?.id || result.id!);
  } catch (problem) {
    error.value = errorMessage(problem);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <AdminModal
    :title="room ? 'Set the room.' : 'Create a room.'"
    description="Your table, your rhythm. All amounts use coins."
    @close="!busy && emit('close')"
  >
    <div v-if="room && tabs.length > 1" class="tabs" role="tablist">
      <button
        v-for="t in tabs"
        :key="t.value"
        type="button"
        role="tab"
        :aria-selected="tab === t.value"
        :class="{ active: tab === t.value }"
        @click="tab = t.value"
      >
        {{ t.label }}
      </button>
    </div>

    <div v-if="!room || allowed('rooms.update')" v-show="tab === 'details'" role="tabpanel" aria-label="Room details">
      <p v-if="roomLocked && !waitingPlayers" class="fine">
        Finish the current round before editing room details. If auto toss is on, mark the round as final and wait for it to finish.
      </p>
      <p v-if="error" class="form-error" role="alert">{{ error }}</p>
      <form class="form" novalidate @submit.prevent="save">
        <fieldset v-if="waitingPlayers" class="bare" :disabled="busy">
          <p class="fine">Only the player minimum can change while waiting. Existing bets are preserved. Meeting the minimum restarts the full betting countdown.</p>
          <label>Minimum players before tossing
            <input v-model.number="state.min_players" type="number" min="1" max="1000" step="1" required aria-label="Minimum players before tossing" />
            <small v-if="fieldErrors.min_players" class="form-error">{{ fieldErrors.min_players }}</small>
          </label>
          <button type="submit" class="btn btn-gold" :disabled="busy">Save player minimum</button>
        </fieldset>
        <fieldset v-else class="bare" :disabled="busy || roomLocked">
          <label>
            Game mode
            <select v-model="state.game_mode" :disabled="!!room">
              <option value="live">Live toss</option>
              <option value="algorithm">Virtual toss</option>
            </select>
          </label>
          <p class="fine">Room type is fixed after creation.</p>
          <label v-if="state.game_mode === 'algorithm'">
            Auto toss pause · seconds
            <input v-model.number="state.auto_toss_delay" name="auto_toss_delay" type="number" min="5" max="300" required />
            <small v-if="fieldErrors.auto_toss_delay" class="form-error">{{ fieldErrors.auto_toss_delay }}</small>
          </label>
          <p v-if="state.game_mode === 'algorithm'" class="fine">Result display time before the next betting window. Start auto toss from the room controls.</p>
          <label>
            Room access
            <select v-model="state.visibility">
              <option value="public">Public</option>
              <option value="vip">VIP · Invitation required</option>
            </select>
          </label>
          <label>
            Room name
            <input v-model="state.name" name="name" placeholder="The Golden Room" maxlength="60" required />
            <small v-if="fieldErrors.name" class="form-error">{{ fieldErrors.name }}</small>
          </label>
          <label>
            Short description
            <input v-model="state.subtitle" name="subtitle" placeholder="A little atmosphere for your table." maxlength="160" />
          </label>
          <div class="row">
            <label>
              Minimum bet · coins
              <input v-model.number="state.min_bet" name="min_bet" type="number" min="1" step="0.01" required />
              <small v-if="fieldErrors.min_bet" class="form-error">{{ fieldErrors.min_bet }}</small>
            </label>
            <label>
              Maximum bet · coins
              <input v-model.number="state.max_bet" name="max_bet" type="number" min="1" max="1000000" step="0.01" required />
              <small v-if="fieldErrors.max_bet" class="form-error">{{ fieldErrors.max_bet }}</small>
            </label>
          </div>
          <label>Minimum players before tossing
            <input v-model.number="state.min_players" name="min_players" type="number" min="1" max="1000" step="1" required aria-label="Minimum players before tossing" />
            <small v-if="fieldErrors.min_players" class="form-error">{{ fieldErrors.min_players }}</small>
          </label>
          <p class="fine">Count distinct players present in the room or with bets in the current round. Present players without coins count; players with current-round bets keep counting after leaving. If the minimum is not met when betting ends, betting stays open until more players join, then the countdown restarts.</p>
          <label>
            Betting countdown · seconds
            <input v-model.number="state.duration" name="duration" type="number" min="5" max="300" required />
            <small v-if="fieldErrors.duration" class="form-error">{{ fieldErrors.duration }}</small>
          </label>
          <p v-if="!room && state.game_mode === 'live'" class="fine">
            After creating the room, open Edit settings → Streaming to configure live video.
          </p>
          <div class="row">
            <button type="button" class="btn btn-ghost" :disabled="busy" @click="emit('close')">Cancel</button>
            <button type="submit" class="btn btn-gold" :disabled="busy || roomLocked">
              {{ busy ? "Saving…" : room ? "Save room settings" : "Create room" }}
            </button>
          </div>
        </fieldset>
      </form>
    </div>

    <div v-if="room && room.game_mode !== 'algorithm' && (allowed('streams.update') || allowed('staff_streams.update'))" v-show="tab === 'streaming'" role="tabpanel" aria-label="Streaming" class="stack">
      <AdminStreamSettings v-if="allowed('streams.update')" :room="room" :reload="() => emit('refresh')" />
      <AdminStaffStreamSettings v-if="allowed('staff_streams.update')" :room="room" :reload="() => emit('refresh')" />
    </div>
    <AdminCoinDetectionSettings
      v-if="room && room.game_mode !== 'algorithm' && allowed('rooms.update') && tab === 'detection'"
      :room="room"
      :reload="() => emit('refresh')"
    />
  </AdminModal>
</template>
