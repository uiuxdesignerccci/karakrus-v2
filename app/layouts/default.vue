<script setup lang="ts">
import type { Config } from "#shared/types/game";

const account = useAccount("player");
await account.refresh();
useLive(account.refresh);
const api = useApi();
const { data: config, refresh } = await useAsyncData("public-config", () =>
  api<Config>("/config"),
);
useLive(refresh);
</script>

<template>
  <div class="shell">
    <p v-if="config?.announcement" class="announcement" role="status">
      {{ config.announcement }}
    </p>
    <AppHeader />
    <main class="shell-main">
      <slot />
    </main>
    <AppFooter />
    <HowToPlayModal />
    <ResultEffectHost />
  </div>
</template>
