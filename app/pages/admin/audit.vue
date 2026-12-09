<script setup lang="ts">
definePageMeta({ layout: "admin", middleware: "admin" });
useHead({ title: "Audit Trail · Kara Krus Admin" });
</script>

<template>
  <div>
    <header class="room-head">
      <div>
        <p class="eyebrow">OPERATOR ACTIVITY</p>
        <h1 class="page-title">Audit Trail</h1>
        <p class="muted">Review administrative actions, outcomes, and who performed them.</p>
      </div>
    </header>
    <AdminAuditTrail />
  </div>
</template>
