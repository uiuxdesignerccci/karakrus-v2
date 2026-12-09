<script setup lang="ts">
const { user, ready } = useAccount("player");
useHead({ title: "Payment history · Kara Krus" });
</script>

<template>
  <div class="page">
    <header class="room-head">
      <div>
        <p class="eyebrow">YOUR CREDIT PURCHASES</p>
        <h1 class="page-title">Payment history</h1>
        <p class="muted">Review your previous and ongoing purchases.</p>
      </div>
      <NuxtLink to="/buy-credits" class="btn btn-gold">Buy credits</NuxtLink>
    </header>
    <PaymentHistory
      v-if="user?.role === 'player'"
      :key="user.id"
      portal="player"
    />
    <section v-else-if="ready" class="card">
      <h2>Sign in to view your payment history</h2>
      <NuxtLink
        :to="{ path: '/login', query: { redirect: '/buy-credits/history' } }"
        class="btn btn-gold"
        >Sign in</NuxtLink
      >
    </section>
    <Loading v-else />
  </div>
</template>
