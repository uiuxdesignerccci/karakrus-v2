<script setup lang="ts">
const ready = ref(false);
if (import.meta.client) {
  const nuxtApp = useNuxtApp();
  nuxtApp.hook("app:suspense:resolve", () => {
    ready.value = true;
  });
}
</script>
<template>
  <div :data-ready="ready" class="min-h-svh">
    <NuxtLayout><NuxtPage /></NuxtLayout>
  </div>
</template>
