<template>
  <div class="loading" role="status">
    <span class="loading-spinner" aria-hidden="true" /> Loading…
  </div>
</template>

<style scoped>
.loading { display: flex; align-items: center; justify-content: center; gap: 10px; padding: 40px 0; color: var(--muted); }
.loading-spinner { width: 18px; height: 18px; border-radius: 50%; border: 2px solid var(--line-strong); border-top-color: var(--accent); animation: kk-spin 0.9s linear infinite; }
@keyframes kk-spin { to { transform: rotate(360deg); } }
</style>
