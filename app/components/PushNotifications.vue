<script setup lang="ts">
import type { PushConfig } from "#shared/types/notifications";
const api = useApi("player");
const { user } = useAccount("player");
const supported = ref(false);
const configured = ref(false);
const checking = ref(true);
const subscribed = ref(false);
const busy = ref(false);
const error = ref("");
const denied = ref(false);
const needsHomeScreen = ref(false);
let config: PushConfig | undefined;
let registration: ServiceWorkerRegistration | undefined;

async function register(subscription: PushSubscription) {
  await api("/push/subscription", {
    method: "PUT",
    body: subscription.toJSON(),
  });
}
async function inspect() {
  checking.value = true;
  try {
    needsHomeScreen.value =
      /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    needsHomeScreen.value &&=
      !window.matchMedia("(display-mode: standalone)").matches &&
      !(navigator as Navigator & { standalone?: boolean }).standalone;
    supported.value =
      window.isSecureContext &&
      "serviceWorker" in navigator &&
      "PushManager" in window &&
      "Notification" in window;
    config = await api<PushConfig>("/push/config");
    configured.value = config.enabled;
    if (!supported.value || !config.enabled || needsHomeScreen.value) return;
    denied.value = Notification.permission === "denied";
    registration = await navigator.serviceWorker.register(
      "/notifications-sw.js",
      { scope: "/" },
    );
    await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    if (subscription && Notification.permission === "granted") {
      // Restore a previously opted-in browser after session replacement, without prompting.
      await register(subscription);
      subscribed.value = true;
    }
  } catch (problem) {
    error.value = errorMessage(problem);
  } finally {
    checking.value = false;
  }
}
async function toggle() {
  if (!registration || !config?.publicKey || busy.value) return;
  busy.value = true;
  error.value = "";
  const owner = user.value?.id;
  let newlyCreated: PushSubscription | null = null;
  try {
    if (subscribed.value) {
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        await api("/push/subscription", {
          method: "DELETE",
          body: { endpoint: subscription.endpoint },
        });
        await subscription.unsubscribe();
      }
      subscribed.value = false;
    } else {
      // Permission is requested directly from this button, never on page load.
      const permission = await Notification.requestPermission();
      denied.value = permission === "denied";
      if (permission !== "granted" || user.value?.id !== owner) return;
      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        const bytes = Uint8Array.from(
          atob(config.publicKey.replace(/-/g, "+").replace(/_/g, "/")),
          (character) => character.charCodeAt(0),
        );
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: bytes,
        });
        newlyCreated = subscription;
      }
      await register(subscription);
      subscribed.value = true;
    }
  } catch (problem) {
    await newlyCreated?.unsubscribe().catch(() => {});
    error.value = errorMessage(problem);
  } finally {
    busy.value = false;
  }
}
onMounted(inspect);
</script>

<template>
  <section class="push-notifications" aria-label="Browser notifications">
    <div>
      <h2>Browser notifications</h2>
      <p class="muted">
        Get an alert even after closing the app. Device alerts keep room names,
        results, and coin amounts private.
      </p>
      <p v-if="checking" class="fine muted">Checking this browser…</p>
      <p v-else-if="!configured" class="fine muted">
        Device alerts aren't available yet. Your inbox still saves every
        notification.
      </p>
      <p v-else-if="needsHomeScreen" class="fine muted">
        On iPhone or iPad, add Kara Krus to your Home Screen, open it there,
        then enable notifications.
      </p>
      <p v-else-if="!supported" class="fine muted">
        Device alerts need a supported browser and a secure connection. Your
        inbox still works here.
      </p>
      <p v-else-if="denied" class="fine muted">
        Notifications are blocked. Allow them in this site's browser settings,
        then reload.
      </p>
      <p v-else class="fine muted">
        {{
          subscribed
            ? "Enabled for this browser while you remain signed in."
            : "Optional. Your browser will ask for permission."
        }}
      </p>
      <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    </div>
    <button
      v-if="supported && configured && !needsHomeScreen && !checking"
      type="button"
      class="btn"
      :class="subscribed ? 'btn-ghost' : 'btn-gold'"
      :disabled="busy || denied"
      @click="toggle"
    >
      {{
        busy
          ? "Updating…"
          : subscribed
            ? "Disable device alerts"
            : "Enable device alerts"
      }}
    </button>
  </section>
</template>
