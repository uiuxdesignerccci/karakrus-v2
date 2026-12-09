<script setup lang="ts">
const { user } = useAccount("player");
const { show } = useHowToPlay();
const { rooms } = await useRooms();

const open = computed(() => rooms.value.flatMap((r) => (r.locked ? [] : [r])));
const featured = computed(() => rooms.value.slice(0, 3));
const taking = computed(
  () => open.value.filter((r) => ["betting", "waiting_players"].includes(r.status)).length,
);
const inPlay = computed(() =>
  open.value.reduce((n, r) => n + r.pool_kara + r.pool_krus, 0),
);

const steps = [
  {
    n: "01",
    title: "Find your room",
    body: "Take a seat with other players at a table that feels right.",
  },
  {
    n: "02",
    title: "Make your call",
    body: "Kara or Krus? Place your coins before the timer ends.",
  },
  {
    n: "03",
    title: "Watch the moment",
    body: "Three coins. One toss. Two or more matching faces win, and winners share the pool.",
  },
];

useHead({ title: "Kara Krus · The live coin club" });
</script>

<template>
  <div>
    <section class="hero">
      <div class="hero-copy">
        <h1>Three coins.<br />Two sides.<br /><em>Your call.</em></h1>
        <p class="lede">
          A classic Filipino game, reimagined. Pick your side and watch it flip.
        </p>
        <div class="hero-cta">
          <NuxtLink :to="user ? '/lobby' : '/register'" class="btn btn-gold"
            >Take a seat</NuxtLink
          >
          <button type="button" class="btn btn-ghost" @click="show">
            ▷ How it works
          </button>
        </div>
        <!-- <p class="hero-people">
          <span class="avatars"><i>A</i><i>M</i><i>J</i></span> Made for the
          moment.<br />Better with a room full of people.
        </p> -->
      </div>
      <div class="hero-art" aria-hidden="true">
        <div class="hero-coin-a">
          <div class="hero-coin-spin"><CoinFace side="kara" :size="280" /></div>
        </div>
        <div class="hero-coin-b">
          <div class="hero-coin-spin"><CoinFace side="krus" :size="220" /></div>
        </div>
        <span class="hero-ribbon">✦ ONE TOSS. ENDLESS POSSIBILITIES.</span>
      </div>
    </section>

    <section class="stats-strip">
      <div>
        <b>{{ String(taking).padStart(2, "0") }}</b
        ><span>Rooms taking bets</span>
      </div>
      <div>
        <b>{{ String(rooms.length).padStart(2, "0") }}</b
        ><span>Tables to discover</span>
      </div>
      <div>
        <b>{{ formatCredits(inPlay) }} coins</b
        ><span>On the tables this round</span>
      </div>
      <p>Clear pools. A clear result.<br />95% of the pool goes to the winners.</p>
    </section>

    <section class="section">
      <p class="eyebrow">FIND YOUR TABLE</p>
      <div class="section-head">
        <div>
          <h2>Good company. Great calls.</h2>
          <p class="muted">Different rooms. The same electric moment.</p>
        </div>
        <NuxtLink to="/lobby" class="btn btn-ghost">Explore the lobby</NuxtLink>
      </div>
      <div class="room-grid">
        <RoomCard v-for="r in featured" :key="r.id" :room="r" />
      </div>
    </section>

    <section class="section how">
      <p class="eyebrow">NOTHING COMPLICATED. JUST THREE COINS.</p>
      <div class="section-head">
        <h2>Trust your instinct.<br />Enjoy the flip.</h2>
        <button type="button" class="btn btn-ghost" @click="show">
          Know the game
        </button>
      </div>
      <ol class="steps">
        <li v-for="s in steps" :key="s.n">
          <b>{{ s.n }}</b>
          <h3>{{ s.title }}</h3>
          <p class="muted">{{ s.body }}</p>
        </li>
      </ol>
    </section>

    <section class="cta-band">
      <p class="eyebrow">THERE’S A SEAT WITH YOUR NAME ON IT</p>
      <h2>The next flip could be your moment.</h2>
      <NuxtLink :to="user ? '/lobby' : '/register'" class="btn btn-gold"
        >Enter the club</NuxtLink
      >
    </section>
  </div>
</template>
