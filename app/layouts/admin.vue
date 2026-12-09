<script setup lang="ts">
import { staffHome, staffPageAllowed } from "#shared/utils/permissions";

const { allowed } = usePermissions();
const route = useRoute();
const { user, refresh, logout: signOut } = useAccount("admin");
await refresh();
useLive(refresh, "admin");
const menuOpen = ref(false);

/** Sidebar entries; `icon` is the inner markup of a 24×24 stroke icon. */
const links = computed(() =>
  [
    { to: "/admin", label: "Overview", visible: allowed("dashboard.view") || allowed("audit.view"), icon: '<rect x="3.5" y="3.5" width="7" height="8" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="5" rx="1.5"/><rect x="13.5" y="11.5" width="7" height="9" rx="1.5"/><rect x="3.5" y="14.5" width="7" height="6" rx="1.5"/>' },
    { to: "/admin/rooms", label: "Rooms", visible: allowed("rooms.view"), icon: '<rect x="3" y="4.5" width="18" height="12" rx="2"/><path d="M8.5 20h7M12 16.5V20"/><path d="m10.5 8.5 4 2-4 2z" fill="currentColor"/>' },
    { to: "/admin/players", label: "Players", visible: allowed("players.view"), icon: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.2a6.5 6.5 0 0 1 3.5 5.8"/>' },
    { to: "/admin/payments", label: "Payments", visible: allowed("payments.view"), icon: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h3"/>' },
    { to: "/admin/staff", label: "Staff", visible: allowed("staff.view"), icon: '<rect x="4" y="3.5" width="16" height="17" rx="2.5"/><circle cx="12" cy="10" r="2.8"/><path d="M7.5 17a4.5 4.5 0 0 1 9 0"/>' },
    { to: "/admin/roles", label: "Roles", visible: allowed("roles.view"), icon: '<path d="M12 3 4.5 6v5.5c0 4.6 3.1 8.3 7.5 9.5 4.4-1.2 7.5-4.9 7.5-9.5V6L12 3Z"/><path d="m8.8 12.2 2.2 2.2 4.2-4.4"/>' },
    { to: "/admin/audit", label: "Audit Trail", visible: allowed("audit.view"), icon: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V2.8h6V4M8.5 10h7M8.5 13.5h7M8.5 17h4"/>' },
    { to: "/admin/sessions", label: "Sessions", visible: user.value?.isSuperAdmin === true, icon: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>' },
    { to: "/admin/settings", label: "Settings", visible: true, icon: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/>' },
    { to: "/admin/guide", label: "Operator Guide", visible: true, icon: '<path d="M12 6.5C10.5 5 8 4.5 3 4.5v14c5 0 7.5.5 9 2 1.5-1.5 4-2 9-2v-14c-5 0-7.5.5-9 2ZM12 6.5v14"/>' },
  ].filter((link) => link.visible),
);
const isActive = (to: string) =>
  to === "/admin" ? route.path === "/admin" : route.path.startsWith(to);

const title = computed(
  () =>
    links.value.find((l) => isActive(l.to))?.label ??
    (route.path.includes("/rooms/") ? "Game room" : "Admin console"),
);
useHead({ title: () => `${title.value} · Kara Krus Admin` });
watch(() => route.path, () => (menuOpen.value = false));

const error = ref("");
async function logout() {
  try {
    await signOut();
  } catch (problem) {
    error.value = errorMessage(problem);
  }
}
watch(user, (value) => {
  if (value?.role !== "admin") void navigateTo("/admin/login");
  else if (!staffPageAllowed(route.path, value))
    void navigateTo(staffHome(value));
});
const roleName = computed(() =>
  user.value?.isSuperAdmin ? "Super Admin" : user.value?.staffRole?.name || "Staff",
);
</script>

<template>
  <div class="admin" :class="{ 'menu-open': menuOpen }">
    <aside class="admin-side">
      <BrandLogo />
      <p class="admin-side-label">CONTROL ROOM</p>
      <nav aria-label="Admin">
        <NuxtLink
          v-for="l in links"
          :key="l.to"
          :to="l.to"
          :class="{ active: isActive(l.to) }"
        >
          <!-- eslint-disable-next-line vue/no-v-html -- static icon markup defined above -->
          <svg class="nav-icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" v-html="l.icon" />
          <span>{{ l.label }}</span>
        </NuxtLink>
      </nav>
      <div class="admin-side-foot">
        <NuxtLink to="/">Open player portal</NuxtLink>
        <button type="button" @click="logout">
          Sign out{{ user ? ` (${user.firstName})` : "" }}
        </button>
      </div>
    </aside>
    <div class="admin-body">
      <header class="admin-top">
        <button type="button" class="icon-btn admin-burger" aria-label="Menu" @click="menuOpen = !menuOpen">☰</button>
        <strong>{{ title }}</strong>
        <AdminGuideHelp />
        <span class="admin-badge">Admin console <b>{{ roleName }}</b></span>
        <ThemeToggle />
      </header>
      <main class="admin-main">
        <p v-if="error" class="form-error" role="alert">{{ error }}</p>
        <slot />
      </main>
    </div>
  </div>
</template>

<style scoped>
@media (max-width: 560px) {
  .admin-top {
    flex-wrap: wrap;
    gap: 10px;
    padding: 12px 16px;
  }
  .admin-top > strong {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .admin-badge {
    order: 1;
    flex-basis: 100%;
    overflow-wrap: anywhere;
  }
}
</style>
