<script setup lang="ts">
definePageMeta({ layout: "admin", middleware: "admin" });
useHead({ title: "Sessions · Kara Krus Admin" });
</script>

<template>
  <div>
    <header class="room-head">
      <div>
        <p class="eyebrow">ACCOUNT ACCESS</p>
        <h1 class="page-title">Sessions</h1>
        <p class="muted">Review session history for admins, staff, and players.</p>
      </div>
    </header>
    <SessionHistory portal="admin" path="/admin/sessions" all-accounts />
  </div>
</template>
