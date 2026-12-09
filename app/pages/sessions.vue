<script setup lang="ts">
const { user, ready } = useAccount();
useHead({ title: "Sessions · Kara Krus" });
</script>

<template>
  <div class="page">
    <p class="eyebrow">ACCOUNT ACCESS</p>
    <h1 class="page-title">Sessions</h1>
    <p class="muted">See where you are signed in and end a session you do not recognise.</p>
    <div v-if="user" class="page-console">
      <SessionList />
    </div>
    <p v-else-if="ready" class="muted">
      Please <NuxtLink :to="{ path: '/login', query: { redirect: '/sessions' } }">sign in</NuxtLink> to view your session.
    </p>
    <Loading v-else />
  </div>
</template>
