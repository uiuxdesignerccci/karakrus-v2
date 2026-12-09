<script setup lang="ts">
definePageMeta({ layout: "admin", middleware: "admin" });
const { user } = useAccount("admin");
useHead({ title: "Payments · Kara Krus Admin" });
</script>

<template>
  <div>
    <header class="room-head">
      <div>
        <p class="eyebrow">PLAYER CREDIT PURCHASES</p>
        <h1 class="page-title">Payments</h1>
        <p class="muted">Review player transactions and payment statuses.</p>
      </div>
    </header>
    <PaymentHistory v-if="user" :key="user.id" portal="admin" />
  </div>
</template>
