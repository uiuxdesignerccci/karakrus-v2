<script setup lang="ts">
const { user } = useAccount("player");
const { state, load, reset, markRead, dismiss } = useNotifications();
const route = useRoute();
const root = ref<HTMLElement>();
const trigger = ref<HTMLButtonElement>();
const open = ref(false);
const panelId = useId();
const show = computed(
  () => user.value?.role === "player" && state.value.owner === user.value.id,
);
const visibleToasts = computed(() => (show.value ? state.value.toasts : []));
let stopWatch: (() => void) | undefined;
let expiry: ReturnType<typeof setInterval>;
const expires = new Map<number, number>();
const toastTarget = shallowRef<Element | null>(null);
function updateToastTarget() {
  const fullscreen = document.fullscreenElement;
  toastTarget.value =
    fullscreen && fullscreen !== document.documentElement
      ? fullscreen
      : document.body;
}
let hydrated = false;
let disposed = false;
function outside(event: PointerEvent) {
  if (!root.value?.contains(event.target as Node)) open.value = false;
}
function key(event: KeyboardEvent) {
  if (event.key === "Escape" && open.value) {
    open.value = false;
    trigger.value?.focus();
  }
}
watch(
  () => route.fullPath,
  () => {
    open.value = false;
  },
);
onNuxtReady(() => {
  if (disposed) return;
  hydrated = true;
  stopWatch = watch(
    () => user.value?.id,
    () => {
      open.value = false;
      expires.clear();
      reset();
      void load();
    },
    { immediate: true, flush: "sync" },
  );
});
onMounted(() => {
  updateToastTarget();
  document.addEventListener("fullscreenchange", updateToastTarget);
  document.addEventListener("pointerdown", outside);
  document.addEventListener("keydown", key);
  expiry = setInterval(() => {
    for (const toast of state.value.toasts) {
      if (!expires.has(toast.id)) expires.set(toast.id, Date.now() + 7000);
      if (expires.get(toast.id)! <= Date.now()) {
        dismiss(toast.id);
        expires.delete(toast.id);
      }
    }
    for (const id of expires.keys())
      if (!state.value.toasts.some((toast) => toast.id === id))
        expires.delete(id);
  }, 500);
});
useLive(() => (hydrated ? load() : undefined));
onBeforeUnmount(() => {
  disposed = true;
  stopWatch?.();
  clearInterval(expiry);
  document.removeEventListener("pointerdown", outside);
  document.removeEventListener("keydown", key);
  document.removeEventListener("fullscreenchange", updateToastTarget);
});
</script>

<template>
  <div v-if="user?.role === 'player'" ref="root" class="notification-center">
    <button
      ref="trigger"
      type="button"
      class="notification-bell"
      :aria-label="`Notifications${show && state.unreadCount ? `, ${state.unreadCount} unread` : ''}`"
      :aria-expanded="open"
      :aria-controls="panelId"
      @click="open = !open"
    >
      <svg
        viewBox="0 0 24 24"
        width="21"
        height="21"
        fill="none"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />
      </svg>
      <span v-if="show && state.unreadCount" class="notification-badge">{{
        state.unreadCount > 99 ? "99+" : state.unreadCount
      }}</span>
    </button>
    <section
      v-if="open"
      :id="panelId"
      class="notification-popover"
      aria-label="Recent notifications"
    >
      <div class="notification-popover-head">
        <b>Notifications</b
        ><button
          v-if="show && state.unreadCount"
          type="button"
          class="notification-text-btn"
          @click="markRead()"
        >
          Mark all read
        </button>
      </div>
      <p v-if="state.error" class="form-error" role="alert">
        {{ state.error }}
        <button type="button" class="notification-text-btn" @click="load()">
          Retry
        </button>
      </p>
      <p
        v-if="!show || (!state.initialized && state.loading)"
        class="muted notification-empty"
      >
        Loading notifications…
      </p>
      <ul v-else-if="state.items.length" class="notification-preview-list">
        <li
          v-for="item in state.items.slice(0, 5)"
          :key="item.id"
          :class="{ unread: !item.read_at }"
        >
          <NuxtLink to="/notifications" @click="markRead([item.id])"
            ><b>{{ item.title }}</b
            ><span>{{ item.body }}</span></NuxtLink
          >
        </li>
      </ul>
      <p v-else class="muted notification-empty">You're all caught up.</p>
      <NuxtLink to="/notifications" class="notification-view-all"
        >View all notifications</NuxtLink
      >
    </section>
    <ClientOnly>
      <Teleport v-if="toastTarget" :to="toastTarget">
        <div
          class="notification-toasts"
          aria-live="polite"
          aria-relevant="additions"
        >
          <PaymentStatusCard />
          <article
            v-for="item in visibleToasts"
            :key="item.id"
            class="notification-toast"
          >
            <NotificationEffect
              :kind="item.kind"
              :outcome="item.settlement?.outcome"
            />
            <NuxtLink to="/notifications" @click="markRead([item.id])"
              ><b>{{ item.title }}</b
              ><span>{{ item.body }}</span></NuxtLink
            >
            <button
              type="button"
              class="notification-text-btn"
              :aria-label="`Dismiss ${item.title}`"
              @click="dismiss(item.id)"
            >
              ×
            </button>
          </article>
        </div>
      </Teleport>
    </ClientOnly>
  </div>
</template>
