<script setup lang="ts">
const { open, hide } = useHowToPlay();

function onKey(e: KeyboardEvent) {
  if (e.key === "Escape") hide();
}
onMounted(() => document.addEventListener("keydown", onKey));
onBeforeUnmount(() => document.removeEventListener("keydown", onKey));
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="modal-backdrop" @click.self="hide">
      <div
        class="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="how-title"
      >
        <div class="modal-coins">
          <CoinFace side="kara" :size="72" />
          <CoinFace side="krus" :size="72" />
        </div>
        <h2 id="how-title">Three coins. Here’s how it works.</h2>
        <ol class="rules">
          <li>Join a room and wait for betting to open.</li>
          <li>
            Choose Kara or Krus and place coins before the countdown ends. You
            can place multiple bets on either side.
          </li>
          <li>
            The room waits for its minimum number of players before tossing. Players present in the room and players with bets in this round each count once; bettors still count after leaving. If too few players are counted when the countdown ends, betting stays open. When enough join, the full countdown restarts without clearing bets. Betting then closes automatically. Live rooms show the host’s toss; virtual rooms animate three app-generated coins. Two
            or more Kara faces mean Kara wins; two or more Krus faces mean Krus
            wins. Live results are confirmed by staff or the room’s detector; virtual results settle automatically and always have a winner.
          </li>
          <li>
            The winning side shares 95% of the total pool, in proportion to each
            bet.
          </li>
        </ol>
        <p class="formula">
          Your return = (your bet ÷ winning-side pool)<br />× (total pool × 0.95)
        </p>
        <p class="muted">
          Example: a 100-coin winning bet in a 500-coin winning pool, with
          1,000 coins total, returns 190 coins including your stake. Returns
          change until betting closes.
        </p>
        <p class="muted">
          A 5% fee is deducted once per round. Fractions are allocated to the
          nearest 0.01 coin using largest remainders. Losing bets return zero, including when nobody bets on the winning side.
        </p>
        <p class="muted">
          Breaks happen between rounds. A “Final round” banner marks the last game. Virtual rooms wait for staff to reopen betting afterward; live rooms end permanently.
        </p>
        <button type="button" class="btn btn-gold" @click="hide">Got it</button>
      </div>
    </div>
  </Teleport>
</template>
