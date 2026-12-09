<script setup lang="ts">
import type { CreditPurchase } from "#shared/types/credits";

const route = useRoute();
const { user, refresh: refreshAccount } = useAccount("player");
const api = useApi("player");
const {
  data: purchase,
  error,
  refresh,
} = await useAsyncData(
  `credit-purchase:${route.params.id}`,
  () =>
    user.value
      ? api<CreditPurchase>(
          `/credits/purchases/${encodeURIComponent(String(route.params.id))}`,
        )
      : Promise.resolve(null),
  { watch: [() => user.value?.id] },
);
const messages = {
  creating: [
    "Preparing your checkout",
    "Your checkout is being prepared. Please wait before starting another purchase.",
  ],
  pending: [
    "Awaiting payment",
    "Complete your payment. Your credits will appear after payment is confirmed.",
  ],
  confirming: [
    "Confirming your payment",
    "We’re checking the payment result. You can leave this page; confirmed credits will still reach your account.",
  ],
  paid: [
    "Credits added",
    "Your purchase is confirmed and your credits have been added to your balance.",
  ],
  expired: [
    "Checkout expired",
    "This checkout has expired. If you already paid, keep this purchase reference and contact support before paying again.",
  ],
  canceled: [
    "Checkout canceled",
    "This checkout was canceled. If you already paid, keep this purchase reference and contact support before paying again.",
  ],
  failed: [
    "Checkout unavailable",
    "We couldn’t create this checkout. You can return to the bundles and try again.",
  ],
  review: [
    "Payment needs review",
    "We’re unable to confirm this purchase automatically. Keep the purchase reference below and contact support before paying again.",
  ],
};
const message = computed(() =>
  purchase.value ? messages[purchase.value.status] : null,
);
const pending = computed(
  () =>
    purchase.value &&
    ["creating", "pending", "confirming"].includes(purchase.value.status),
);
const refreshing = ref(false);
const stopping = ref(false);
const confirmStop = ref(false);
const stopError = ref("");
async function checkStatus() {
  if (refreshing.value || stopping.value) return;
  refreshing.value = true;
  try {
    await refresh();
  } finally {
    refreshing.value = false;
  }
}
async function stopPayment() {
  if (
    refreshing.value ||
    stopping.value ||
    purchase.value?.status !== "pending"
  )
    return;
  const owner = user.value?.id;
  const id = purchase.value.id;
  stopping.value = true;
  stopError.value = "";
  try {
    const result = await api<CreditPurchase>(
      `/credits/purchases/${encodeURIComponent(id)}/cancel`,
      { method: "POST" },
    );
    if (user.value?.id === owner && purchase.value?.id === id) {
      purchase.value = result;
      confirmStop.value = false;
    }
  } catch (error) {
    if (user.value?.id === owner) stopError.value = errorMessage(error);
  } finally {
    stopping.value = false;
  }
}
watch(
  () => user.value?.id,
  () => {
    confirmStop.value = false;
    stopError.value = "";
  },
);
watch(
  () => purchase.value?.status,
  (status) => {
    if (status !== "pending") {
      confirmStop.value = false;
      stopError.value = "";
    }
    if (status === "paid") refreshAccount().catch(() => {});
  },
  { immediate: true },
);
let timer: ReturnType<typeof setInterval> | undefined;
onMounted(() => {
  timer = setInterval(() => {
    if (pending.value) checkStatus().catch(() => {});
  }, 4000);
});
onBeforeUnmount(() => clearInterval(timer));
useHead({ title: "Credit purchase · Kara Krus" });
</script>

<template>
  <div class="page purchase-page">
    <template v-if="!user">
      <h1>Your credit purchase</h1>
      <p>
        Please
        <NuxtLink :to="{ path: '/login', query: { redirect: route.path } }"
          >sign in</NuxtLink
        >
        to view this purchase.
      </p>
    </template>
    <template v-else-if="purchase && message">
      <p v-if="purchase.mode === 'test'" class="purchase-test">
        Test purchase · demo coins only
      </p>
      <header class="purchase-heading" role="status" aria-live="polite">
        <span
          class="purchase-symbol"
          :class="{ paid: purchase.status === 'paid' }"
          aria-hidden="true"
          >{{ purchase.status === "paid" ? "✓" : "◷" }}</span
        >
        <h1>{{ message[0] }}</h1>
        <p class="muted">{{ message[1] }}</p>
      </header>
      <CreditSummary
        :credits="purchase.credits"
        :price="purchase.price"
        :fee="purchase.fee"
        :total="purchase.total"
      />
      <p class="purchase-reference">
        Purchase reference <strong>{{ purchase.id }}</strong>
      </p>
      <div class="purchase-actions">
        <NuxtLink to="/buy-credits/history" class="btn btn-ghost"
          >Payment history</NuxtLink
        >
        <a
          v-if="purchase.checkoutUrl && !stopping"
          :href="purchase.checkoutUrl"
          class="btn purchase-continue"
          rel="noreferrer"
          >Continue payment ↗</a
        >
        <button
          v-if="pending"
          type="button"
          class="btn btn-ghost"
          :disabled="refreshing || stopping"
          @click="checkStatus"
        >
          {{ refreshing ? "Checking…" : "Check payment status" }}
        </button>
        <button
          v-if="purchase.status === 'pending' && !confirmStop"
          type="button"
          class="btn btn-ghost"
          :disabled="refreshing"
          @click="
            confirmStop = true;
            stopError = '';
          "
        >
          Stop payment
        </button>
        <div
          v-if="purchase.status === 'pending' && confirmStop"
          class="purchase-stop"
          role="group"
          aria-label="Stop this payment"
        >
          <p>
            Stop this checkout? The payment link will close. A payment already
            processing may still complete and add credits.
          </p>
          <div class="purchase-stop-actions">
            <button
              type="button"
              class="btn btn-ghost"
              :disabled="stopping"
              @click="confirmStop = false"
            >
              Keep payment
            </button>
            <button
              type="button"
              class="btn btn-ghost"
              :disabled="stopping || refreshing"
              @click="stopPayment"
            >
              {{ stopping ? "Stopping…" : "Stop payment" }}
            </button>
          </div>
        </div>
        <NuxtLink
          v-if="purchase.status === 'paid'"
          to="/lobby"
          class="btn purchase-continue"
          >Back to lobby</NuxtLink
        >
        <NuxtLink v-else to="/buy-credits" class="btn btn-ghost"
          >Back to bundles</NuxtLink
        >
      </div>
      <p v-if="stopError" class="form-error" role="alert">{{ stopError }}</p>
      <p v-if="error" class="form-error" role="alert">
        We couldn’t refresh this purchase. Please try checking again.
      </p>
    </template>
    <div v-else-if="error" role="alert">
      <h1>Purchase unavailable</h1>
      <p>{{ errorMessage(error) }}</p>
      <NuxtLink to="/buy-credits" class="btn btn-ghost"
        >Back to bundles</NuxtLink
      >
    </div>
    <Loading v-else />
  </div>
</template>

<style scoped>
.purchase-page {
  max-width: 680px;
  padding-block: 48px 64px;
}
.purchase-heading {
  text-align: center;
  margin-bottom: 28px;
}
h1 {
  font-size: clamp(28px, 5vw, 38px);
  margin-block: 16px;
}
.purchase-symbol {
  display: inline-flex;
  width: 64px;
  height: 64px;
  border-radius: 50%;
  background: var(--accent-soft);
  color: var(--accent);
  align-items: center;
  justify-content: center;
  font-size: 32px;
}
.purchase-symbol.paid {
  color: var(--green);
}
.purchase-reference {
  text-align: center;
  color: var(--muted);
  margin-block: 20px;
  font-size: 13px;
  overflow-wrap: anywhere;
}
.purchase-reference strong {
  display: block;
  color: var(--text);
  font-weight: 500;
}
.purchase-actions {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.purchase-continue {
  background: var(--orange-grad);
  color: #2b1900;
}
.purchase-stop {
  padding: 16px;
  border: 1px solid var(--line-strong);
  border-radius: 12px;
  font-size: 14px;
}
.purchase-stop-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 12px;
}
.purchase-test {
  text-align: center;
  color: var(--accent-deep);
  background: var(--accent-soft);
  border-radius: 10px;
  padding: 10px;
  margin-bottom: 24px;
  font-size: 13px;
}
.form-error {
  margin-top: 16px;
}
</style>
