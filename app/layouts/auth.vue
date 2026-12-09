<script setup lang="ts">
const route = useRoute();
</script>

<template>
  <div class="shell shell-auth">
    <ThemeToggle class="floating" />
    <MusicControl
      v-if="!route.path.startsWith('/admin')"
      class="auth-music-control"
    />
    <SoundToggle
      v-if="!route.path.startsWith('/admin')"
      class="auth-sound-toggle"
    />
    <main class="shell-main">
      <slot />
    </main>
    <AppFooter />
    <HowToPlayModal />
  </div>
</template>

<style scoped>
.shell-auth .auth-music-control {
  position: fixed;
  top: 22px;
  right: 120px;
  z-index: 30;
}
.auth-sound-toggle {
  position: fixed;
  top: 20px;
  right: 72px;
  z-index: 20;
}
</style>
