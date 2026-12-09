<script setup lang="ts">
const { user, logout: signOut } = useAccount("player");
const invitations = useInvitations();
const { show } = useHowToPlay();
const route = useRoute();
const showMusic = computed(() => !/^\/rooms(?:\/|$)/.test(route.path));
const emptyBalance = computed(() => Boolean(user.value && user.value.balance <= 0));

const pendingInvites = computed(
  () =>
    invitations.data.value?.filter((i) => i.status === "pending").length || 0,
);
const links = computed(() => [
  ...(user.value ? [] : [{ to: "/", label: "Discover", badge: 0 }]),
  { to: "/lobby", label: "Lobby", badge: 0 },
  ...(user.value
    ? [
        {
          to: "/invitations",
          label: "Invitations",
          badge: pendingInvites.value,
        },
        { to: "/sessions", label: "Sessions", badge: 0 },
      ]
    : []),
]);

const isActive = (to: string) =>
  to === "/" ? route.path === "/" : route.path.startsWith(to);
const initial = computed(
  () => user.value?.firstName?.[0]?.toUpperCase() ?? "?",
);

const menuOpen = ref(false);
const error = ref("");
watch(
  () => route.fullPath,
  () => {
    menuOpen.value = false;
  },
);
const openHowToPlay = () => {
  menuOpen.value = false;
  show();
};
async function logout() {
  try {
    await signOut();
  } catch (problem) {
    error.value = errorMessage(problem);
  }
}
const onKey = (e: KeyboardEvent) => {
  if (e.key === "Escape") menuOpen.value = false;
};
onMounted(() => window.addEventListener("keydown", onKey));
onBeforeUnmount(() => window.removeEventListener("keydown", onKey));
</script>

<template>
  <header class="site-header" :class="{ 'menu-open': menuOpen }">
    <div class="site-header-inner">
      <BrandLogo />
      <nav id="site-nav" class="site-nav" aria-label="Primary">
        <NuxtLink
          v-for="l in links"
          :key="l.to"
          :to="l.to"
          :class="{ active: isActive(l.to) }"
        >
          {{ l.label }}<span v-if="l.badge" class="nav-badge">{{ l.badge }}</span>
        </NuxtLink>
        <button type="button" class="nav-btn" @click="openHowToPlay">
          How to play
        </button>
        <div class="mobile-nav-foot">
          <ThemeToggle />
          <MusicControl v-if="showMusic" />
          <button v-if="user" type="button" class="nav-btn" @click="logout">
            Sign out
          </button>
        </div>
      </nav>
      <div class="site-actions">
        <MusicControl v-if="showMusic" class="desktop-only" />
        <SoundToggle />
        <template v-if="user">
          <!-- Rooms hide this header and show the bell in their own tool group. -->
          <NotificationCenter v-if="!route.path.startsWith('/rooms/')" />
          <NuxtLink
            to="/buy-credits"
            class="wallet"
            title="Buy credits"
            :aria-label="`Coin balance: ${formatCredits(user.balance)} coins. Buy credits`"
          >
            <b>{{ formatCredits(user.balance) }}</b> <small>coins</small>
            <span class="wallet-add" aria-hidden="true">+</span>
          </NuxtLink>
          <NuxtLink
            to="/profile"
            class="avatar"
            :class="{ active: route.path === '/profile' }"
            :title="`${user.firstName} ${user.lastName} · Profile`"
            aria-label="Your profile"
            >{{ initial }}</NuxtLink
          >
          <ThemeToggle class="desktop-only" />
          <button
            type="button"
            class="signout-btn desktop-only"
            aria-label="Sign out"
            title="Sign out"
            @click="logout"
          >
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 21H5.5A2.5 2.5 0 0 1 3 18.5v-13A2.5 2.5 0 0 1 5.5 3H9" /><path d="m16 17 5-5-5-5M21 12H9" /></svg>
          </button>
        </template>
        <template v-else>
          <ThemeToggle class="desktop-only" />
          <NuxtLink to="/login" class="btn btn-ghost">Sign in</NuxtLink>
          <NuxtLink to="/register" class="btn btn-gold">Join the club</NuxtLink>
        </template>
        <button
          type="button"
          class="menu-toggle"
          aria-controls="site-nav"
          :aria-expanded="menuOpen"
          :aria-label="menuOpen ? 'Close menu' : 'Open menu'"
          @click="menuOpen = !menuOpen"
        >
          <span aria-hidden="true" />
        </button>
      </div>
    </div>
    <div
      v-if="emptyBalance && !route.path.startsWith('/buy-credits')"
      class="wallet-empty-notice"
      role="status"
    >
      <span>No coins left.</span>
      <NuxtLink to="/buy-credits">Buy credits <span aria-hidden="true">→</span></NuxtLink>
      <span class="wallet-empty-detail">to keep playing.</span>
    </div>
    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
  </header>
</template>

<style scoped>
.wallet:hover {
  text-decoration: none;
  filter: brightness(0.97);
}
.wallet:focus-visible {
  outline: 3px solid var(--accent);
  outline-offset: 3px;
}
.wallet-add {
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: #ffffff40;
  font-size: 17px;
  font-weight: 700;
  line-height: 1;
}
.wallet-empty-notice {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 6px;
  padding: 10px 16px;
  background: var(--accent-soft);
  color: var(--text);
  border-top: 1px solid var(--line);
  font-size: 13px;
}
.wallet-empty-notice a {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 0;
  font-weight: 700;
  text-decoration: underline;
  text-underline-offset: 3px;
}
@media (max-width: 560px) {
  .site-header-inner {
    grid-template-columns: minmax(0, 1fr) auto;
  }
  .site-header-inner :deep(.brand-logo) {
    width: 100%;
    height: 34px;
    object-fit: contain;
    object-position: left;
  }
  .wallet::before {
    display: none;
  }
  .wallet {
    gap: 5px;
  }
  .wallet-add {
    width: 16px;
    height: 16px;
    font-size: 14px;
  }
}
@media (max-width: 360px) {
  .wallet-empty-detail {
    display: none;
  }
}
</style>
