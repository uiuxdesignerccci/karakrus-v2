<script setup lang="ts">
import type { Bet, Room, Side } from '#shared/types/game'
import { bettingOpen } from '#shared/utils/betting'

/**
 * Betting table: pick a chip, tap KARA or KRUS to bet it there (as often as
 * you like). ×2 doubles your bets this round; Reset takes them back while
 * betting is still open.
 */
const props = defineProps<{ room: Room; balance: number; bets?: Bet[]; placing?: boolean; guest?: boolean }>()
const now = useState('clock', () => Date.now())
let clock: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  now.value = Date.now()
  clock = setInterval(() => (now.value = Date.now()), 500)
})
onBeforeUnmount(() => clearInterval(clock))
const route = useRoute()
const emit = defineEmits<{ place: [side: Side, amountCr: number]; double: []; reset: [] }>()
const sides = ['kara', 'krus'] as const

const minCr = computed(() => props.room.min_bet / 100)
const maxCr = computed(() => props.room.max_bet / 100)
const pool = computed(() => props.room.pool_kara + props.room.pool_krus)
const canBet = computed(
  () => !props.guest && props.room.access !== 'revoking' && bettingOpen(props.room, now.value),
)

/** Chip denominations inside the table's bet range (the minimum bet is always the first chip). */
const chips = computed(() => {
  const nice = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000]
  const fits = nice.filter((v) => v > minCr.value && v <= maxCr.value)
  const pick = fits.length <= 6 ? fits : Array.from({ length: 6 }, (_, i) => fits[Math.round((i * (fits.length - 1)) / 5)]!)
  return [minCr.value, ...new Set(pick)]
})
const chip = ref(minCr.value)
const chipLabel = (v: number) => (v >= 1000 ? `${v / 1000}K` : String(v))

watch(minCr, (v) => (chip.value = v))

const mine = (s: Side) =>
  (props.bets ?? []).filter((b) => b.round_number === props.room.round_number && !b.settled && b.side === s).reduce((sum, b) => sum + b.amount, 0)
const myTotal = computed(() => mine('kara') + mine('krus'))
const hint = ref('')
function drop(target: Side) {
  if (!canBet.value || props.placing) return
  if (chip.value * 100 > props.balance) {
    hint.value = 'Not enough coins for that chip.'
    return
  }
  hint.value = ''
  emit('place', target, chip.value)
}
function double() {
  if (myTotal.value > props.balance) {
    hint.value = 'Not enough coins to double your bet.'
    return
  }
  hint.value = ''
  emit('double')
}
watch(() => props.room.round_number, () => (hint.value = ''))

/** What one coin on a side returns if it wins, from the current pools (after the house fee). */
const sidePool = (s: Side) => (s === 'kara' ? props.room.pool_kara : props.room.pool_krus)
const pays = (s: Side) => (sidePool(s) > 0 ? (pool.value * (1 - FEE_RATE)) / sidePool(s) : null)
const closedText = computed(() => {
  if (props.room.access === 'revoking') return 'Additional bets disabled'
  return { waiting_players: 'Waiting for players', closed: 'Betting closed', waiting: 'Wait for next round', break: 'On a break', settled: props.room.final && props.room.game_mode === 'live' ? 'Room ended' : 'Wait for next round', betting: 'Wait for next round' }[props.room.status]
})
</script>

<template>
  <section class="bet-panel bet-table" aria-label="Bet slip">
    <div class="bt-pool">
      <span>Total pool</span>
      <b>{{ formatCredits(pool) }} <small>coins</small></b>
    </div>

    <div class="bt-zones">
      <button
        v-for="s in sides"
        :key="s"
        type="button"
        class="bt-zone"
        :class="[`bt-${s}`, { 'is-staked': mine(s) > 0 }]"
        :disabled="!canBet"
        :aria-busy="placing"
        :aria-label="`Bet ${chip.toLocaleString('en-US')} coins on ${SIDE_LABEL[s]}`"
        @click="drop(s)"
      >
        <span class="bt-zone-coin"><CoinFace :side="s" :size="52" /></span>
        <strong class="bt-zone-name">{{ SIDE_LABEL[s].toUpperCase() }}</strong>
        <span class="bt-zone-pays">{{ pays(s) ? `Pays ${pays(s)!.toFixed(2)}×` : 'Be the first' }}</span>
        <span class="bt-zone-pool">{{ formatCredits(sidePool(s)) }} coins in pool</span>
        <span v-if="mine(s)" class="bt-stack">You {{ formatCredits(mine(s)) }}</span>
      </button>
      <p v-if="!canBet && !guest" class="bt-closed" role="status">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
        {{ closedText }}
      </p>
    </div>

    <div class="bt-tray" role="radiogroup" aria-label="Chip value">
      <button
        v-for="(v, i) in chips"
        :key="v"
        type="button"
        role="radio"
        class="bt-chip"
        :class="[`bt-chip-${i}`, { 'is-selected': chip === v }]"
        :aria-checked="chip === v"
        :aria-label="`${v.toLocaleString('en-US')} coin chip`"
        @click="chip = v"
      >
        <span>{{ chipLabel(v) }}</span>
      </button>
    </div>

    <NuxtLink v-if="guest" :to="{ path: '/login', query: { redirect: route.fullPath } }" class="btn btn-gold wide">Sign in to bet</NuxtLink>
    <template v-else>
      <div class="bt-actions">
        <div class="bt-total" aria-live="polite">
          <span>Your bet</span>
          <b>{{ formatCredits(myTotal) }}</b>
        </div>
        <button type="button" class="btn btn-ghost bt-reset" :disabled="!myTotal || !canBet || placing" @click="emit('reset')">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5" /></svg>
          <span class="bt-reset-label">Reset</span>
        </button>
        <button type="button" class="btn btn-ghost bt-double" :disabled="!myTotal || !canBet || placing" aria-label="Double your bet" @click="double">×2</button>
      </div>
      <p v-if="hint" class="bt-hint" role="alert">{{ hint }}</p>
    </template>
  </section>
</template>

<style scoped>
.bet-table {
  container-type: inline-size;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.bt-pool {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--muted);
}

.bt-pool b {
  font-family: var(--heading);
  font-size: 18px;
  letter-spacing: 0;
  text-transform: none;
  color: var(--text);
}

.bt-pool small {
  font-size: 12px;
  color: var(--muted);
}

/* ---------- side zones ---------- */
.bt-zones {
  position: relative;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.bt-zone {
  --tint: var(--orange);
  --tint-ink: var(--orange-ink);
  --tint-soft: var(--orange-soft);
  --tint-glow: #ff9a1f;
  position: relative;
  display: grid;
  justify-items: center;
  align-content: start;
  gap: 3px;
  padding: 12px 8px;
  overflow: hidden;
  border: 2px solid color-mix(in srgb, var(--tint) 30%, var(--line));
  border-radius: 18px;
  background:
    radial-gradient(circle at 50% 30%, color-mix(in srgb, var(--tint-glow) 22%, transparent), transparent 60%),
    linear-gradient(180deg, var(--tint-soft), var(--panel) 85%);
  color: var(--text);
  cursor: pointer;
  transition: transform 0.15s, border-color 0.15s, box-shadow 0.2s, opacity 0.15s;
}

.bt-krus {
  --tint: var(--krus);
  --tint-ink: var(--krus);
  --tint-soft: var(--krus-soft);
  --tint-glow: #2f7cf6;
}

/* soft sheen that sweeps across on hover */
.bt-zone::after {
  content: "";
  position: absolute;
  inset: 0;
  background: linear-gradient(115deg, transparent 35%, #ffffff66 50%, transparent 65%);
  transform: translateX(-120%);
  pointer-events: none;
}

.bt-zone:hover:not(:disabled)::after {
  transform: translateX(120%);
  transition: transform 0.7s ease;
}

.bt-zone:hover:not(:disabled) {
  transform: translateY(-3px);
  border-color: var(--tint);
  box-shadow: 0 14px 28px color-mix(in srgb, var(--tint-glow) 28%, transparent);
}

.bt-zone:hover:not(:disabled) .bt-zone-coin {
  transform: translateY(-3px) rotate(-6deg) scale(1.05);
}

.bt-zone:active:not(:disabled) {
  transform: scale(0.98);
}

.bt-zone:focus-visible {
  outline: 3px solid #6d3df255;
  outline-offset: 2px;
}

.bt-zone.is-staked {
  border-color: var(--tint);
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--tint) 18%, transparent), 0 14px 28px color-mix(in srgb, var(--tint-glow) 30%, transparent);
}

.bt-zone:disabled {
  cursor: default;
  opacity: 0.5;
}

.bt-zone-coin {
  display: grid;
  place-items: center;
  margin-bottom: 4px;
  border-radius: 50%;
  box-shadow: 0 10px 22px color-mix(in srgb, var(--tint-glow) 40%, transparent);
  transition: transform 0.25s cubic-bezier(0.3, 0.7, 0.2, 1.4);
}

.bt-zone-name {
  font-family: var(--heading);
  font-size: 18px;
  font-weight: 800;
  letter-spacing: 0.12em;
  color: var(--tint-ink);
}

.bt-zone-pays {
  padding: 3px 10px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--tint) 14%, transparent);
  color: var(--tint-ink);
  font-family: var(--heading);
  font-size: 12px;
  font-weight: 800;
}

.bt-zone-pool {
  margin-top: 2px;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}

/* what you have on this side this round */
.bt-stack {
  margin-top: 4px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 9px 3px 4px;
  border-radius: 999px;
  background: var(--panel);
  color: var(--tint-ink);
  font-family: var(--heading);
  font-size: 12px;
  font-weight: 800;
  box-shadow: 0 4px 12px color-mix(in srgb, var(--tint-glow) 35%, transparent);
  animation: bt-pop 0.2s ease-out;
}

@keyframes bt-pop {
  from {
    transform: scale(0.6);
  }
}

.bt-closed {
  position: absolute;
  top: 50%;
  left: 50%;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  padding: 9px 16px;
  transform: translate(-50%, -50%);
  border: 1px solid var(--line-strong);
  border-radius: 999px;
  background: var(--panel);
  box-shadow: var(--shadow);
  color: var(--text);
  font-family: var(--heading);
  font-size: 13px;
  font-weight: 700;
  white-space: nowrap;
  pointer-events: none;
}

.bt-closed svg {
  color: var(--accent);
}

/* ---------- chip tray: brand-coloured chips on a soft track ---------- */
.bt-tray {
  container-type: inline-size;
  display: flex;
  justify-content: center;
  gap: 8px;
  padding: 14px 10px;
  border: 1px solid var(--line);
  border-radius: 16px;
  background: var(--panel-2);
  /* chips shrink to fit, so nothing needs to scroll; visible keeps the
     selected chip's lift and ring from being clipped */
  overflow: visible;
}

.bt-chip {
  --chip: var(--purple-grad);
  --chip-glow: #6d3df240;
  position: relative;
  /* one row: chips share the width, up to 58px each */
  flex: 1 1 0;
  display: grid;
  place-items: center;
  min-width: 0;
  max-width: 58px;
  aspect-ratio: 1;
  padding: 0;
  border: 0;
  border-radius: 50%;
  /* six edge notches over the tier colour */
  background:
    repeating-conic-gradient(from 15deg, #ffffff59 0 14deg, transparent 14deg 60deg),
    var(--chip);
  box-shadow: inset 0 -3px 0 #00000026, 0 4px 10px var(--chip-glow);
  cursor: pointer;
  transition: transform 0.15s, box-shadow 0.15s;
}

/* inner face with a fine dashed ring */
.bt-chip::before {
  content: "";
  position: absolute;
  inset: 17%;
  border: 1.5px dashed #ffffffa6;
  border-radius: 50%;
  background: var(--chip);
}

.bt-chip span {
  position: relative;
  font-family: var(--heading);
  font-size: clamp(9.5px, 3.3cqi, 13px);
  font-weight: 800;
  color: #fff;
  text-shadow: 0 1px 2px #00000040;
}

.bt-chip-0 { --chip: linear-gradient(180deg, #a59dd0, #6f669e); --chip-glow: #6f669e40; }
.bt-chip-1 { --chip: var(--orange-grad); --chip-glow: #ff9a1f40; }
.bt-chip-2 { --chip: linear-gradient(180deg, #6aa8ff, #2f7cf6); --chip-glow: #2f7cf640; }
.bt-chip-3 { --chip: linear-gradient(180deg, #4fe09a, #17a85f); --chip-glow: #1fbf6f40; }
.bt-chip-4 { --chip: var(--purple-grad); --chip-glow: #6d3df240; }
.bt-chip-5 { --chip: linear-gradient(180deg, #ff7f9b, #e0344f); --chip-glow: #ef446240; }
.bt-chip-6 { --chip: linear-gradient(180deg, #4b3d93, #241a57); --chip-glow: #2b1f6340; }

.bt-chip:hover {
  transform: translateY(-2px);
}

.bt-chip.is-selected {
  transform: translateY(-3px) scale(1.06);
  box-shadow: inset 0 -3px 0 #00000026, 0 0 0 3px var(--panel-2), 0 0 0 6px var(--accent), 0 10px 20px var(--chip-glow);
}

.bt-chip:focus-visible {
  outline: 3px solid #6d3df255;
  outline-offset: 4px;
}

/* ---------- footer ---------- */
.bt-hint {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 8px;
  margin: 0;
  font-size: 13px;
}

.bt-hint {
  color: var(--danger);
  font-weight: 600;
}

.bt-actions {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 8px;
}

.bt-total {
  display: grid;
  line-height: 1.15;
}

.bt-total span {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--muted);
}

.bt-total b {
  font-family: var(--heading);
  font-size: 20px;
  font-weight: 800;
  color: var(--text);
  font-variant-numeric: tabular-nums;
}

.bt-actions .btn {
  justify-content: center;
  gap: 5px;
  min-height: 32px;
  padding: 0 11px;
  border-radius: 10px;
  font-size: 13px;
}

.bt-actions .btn svg {
  width: 14px;
  height: 14px;
}

.bt-actions .btn:disabled {
  border-color: transparent;
  background: var(--disabled-bg);
  color: var(--disabled-ink);
  box-shadow: none;
  cursor: default;
}

.bt-double {
  font-family: var(--heading);
  font-weight: 800;
}

/* narrow drawers (phones): smaller chips and buttons so everything fits */
@container (max-width: 340px) {
  .bt-tray {
    gap: 5px;
    padding-inline: 8px;
  }


  .bt-actions .btn {
    padding-inline: 12px;
    font-size: 14px;
  }
}

/* short screens: tighter cards so chat keeps its space */
@media (max-height: 820px) {
  .bet-table {
    gap: 10px;
  }

  .bt-zone {
    padding: 8px 6px;
  }

  .bt-zone :deep(.coin) {
    width: 40px;
    height: 40px;
  }

  .bt-zone-pool {
    display: none;
  }

  .bt-tray {
    padding-block: 10px;
  }
}

/* phones: the board, then Reset · chips · ×2 in one row, then the total */
@media (max-width: 720px) {
  .bet-table {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    grid-template-areas:
      "pool pool pool"
      "zones zones zones"
      "reset tray double"
      "total total total"
      "hint hint hint";
    align-items: center;
    gap: 10px 8px;
  }

  .bt-pool { grid-area: pool; }
  .bt-zones { grid-area: zones; }
  .bt-tray {
    grid-area: tray;
    padding: 12px 8px;
    gap: 4px;
  }
  .bt-hint { grid-area: hint; }

  /* guests: "Sign in to bet" takes its own full row under the chips */
  .bet-table > .btn.wide {
    grid-column: 1 / -1;
  }

  .bt-actions {
    display: contents;
  }

  .bt-total {
    grid-area: total;
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    padding: 8px 14px;
    border: 1px solid var(--line);
    border-radius: 12px;
    background: var(--panel-2);
  }

  /* Reset and ×2 become round buttons flanking the chips */
  .bt-actions .btn.bt-reset,
  .bt-actions .btn.bt-double {
    width: 40px;
    min-height: 40px;
    height: 40px;
    padding: 0;
    border-radius: 50%;
  }

  .bt-actions .btn.bt-reset { grid-area: reset; }
  .bt-actions .btn.bt-double { grid-area: double; }

  .bt-actions .btn.bt-reset svg {
    width: 17px;
    height: 17px;
  }

  .bt-reset-label {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }

  .bt-zone {
    padding: 10px 6px;
  }

  .bt-zone :deep(.coin) {
    width: 40px;
    height: 40px;
  }

  .bt-zone-pool {
    display: none;
  }
}

/* touch screens keep the last tap "hovered": skip the hover sheen and lift */
@media (hover: none) {
  .bt-zone::after {
    display: none;
  }

  .bt-zone:hover:not(:disabled),
  .bt-zone:hover:not(:disabled) .bt-zone-coin {
    transform: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .bt-stack {
    animation: none;
  }

  .bt-zone::after,
  .bt-zone-coin {
    transition: none;
  }
}
</style>
