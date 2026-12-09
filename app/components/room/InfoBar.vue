<script setup lang="ts">
import type { Room } from '#shared/types/game'

const props = defineProps<{ room: Room; expanded?: boolean }>()
const { show } = useHowToPlay()

type Tab = 'info' | 'rules'
const openTab = ref<Tab | null>(null)
const shownTab = computed(() => openTab.value ?? (props.expanded ? 'info' : null))
const toggle = (t: Tab) => (openTab.value = !props.expanded && openTab.value === t ? null : t)
const panelId = useId()

const info = computed(() => [
  { label: 'Table', value: `${String(props.room.id).padStart(2, '0')} · ${props.room.name}` },
  { label: 'Round', value: `#${String(props.room.round_number).padStart(3, '0')}` },
  { label: 'Status', value: statusLabel(props.room.status, props.room.game_mode === 'live' && props.room.final) },
  { label: 'Game mode', value: props.room.game_mode === 'algorithm' ? 'Virtual toss' : 'Live toss' },
  { label: 'Betting window', value: `${props.room.duration} seconds` },
  { label: 'Bet range', value: `${formatCredits(props.room.min_bet)} – ${formatCredits(props.room.max_bet)} coins` },
  { label: 'Room type', value: props.room.visibility === 'vip' ? 'VIP · invitation only' : 'Public' },
  { label: 'Betting this round', value: String(props.room.players) },
  { label: 'House fee', value: '5% of the pool' },
])
</script>

<template>
  <section class="room-info">
    <div class="room-info-tabs">
      <button type="button" class="room-info-tab" :aria-expanded="shownTab === 'info'" :aria-controls="panelId" @click="toggle('info')">
        <span class="ico" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></svg></span>
        Game info
        <svg class="chev" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      <button type="button" class="room-info-tab" :aria-expanded="shownTab === 'rules'" :aria-controls="panelId" @click="toggle('rules')">
        <span class="ico tone-orange" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 6.5C10.5 5 8 4.5 3 4.5v14c5 0 7.5.5 9 2 1.5-1.5 4-2 9-2v-14c-5 0-7.5.5-9 2ZM12 6.5v14" /></svg></span>
        Rules &amp; payouts
        <svg class="chev" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button>
    </div>

    <div v-if="shownTab" :id="panelId" class="room-info-panel">
      <dl v-if="shownTab === 'info'" class="room-info-grid">
        <div v-for="i in info" :key="i.label"><dt>{{ i.label }}</dt><dd>{{ i.value }}</dd></div>
      </dl>
      <div v-else class="room-rules">
        <ol class="rules">
          <li>Wait for betting to open.</li>
          <li>Choose Kara or Krus and place coins before the countdown ends. You can place multiple bets on either side.</li>
          <li>This room requires {{ room.min_players }} players before tossing. Count each player present or with bets in this round once; bettors still count after leaving. If too few are counted when the countdown ends, betting stays open. Once enough join, the full countdown restarts and existing bets stay in the round.</li>
          <li v-if="room.game_mode === 'algorithm'">Betting closes automatically and the app tosses three fair coins. Two or more matching faces decide the winner. Every toss has a valid result. Auto toss opens the next betting window after the configured pause.</li>
          <li v-else>Betting closes automatically. The host tosses three coins: two or more matching faces decide the winning side. Staff or the room’s detector confirms the result.</li>
          <li>The winning side shares 95% of the total pool, in proportion to each bet. Losing bets return zero, including when nobody bets on the winning side.</li>
        </ol>
        <div class="room-rules-side">
          <p class="formula">Your return = (your bet ÷ winning-side pool)<br>× (total pool × 0.95)</p>
          <p class="muted">Example: a 100 coins winning bet in a 500 coins winning pool, with 1,000 coins total, returns 190 coins including your stake.</p>
          <button type="button" class="btn btn-ghost small" @click="show">Full how-to-play guide</button>
        </div>
      </div>
    </div>
  </section>
</template>
