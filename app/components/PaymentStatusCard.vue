<script setup lang="ts">
import type { CreditPurchase } from "#shared/types/credits";
import { PURCHASE_STATUS_LABELS as labels } from "#shared/utils/credits";

const { user } = useAccount("player");
const api = useApi("player");
const purchases = ref<CreditPurchase[]>([]);
const dismissed = ref<Record<string, string>>({});
const visiblePurchases = computed(() =>
  purchases.value.filter(
    (purchase) => dismissed.value[purchase.id] !== purchase.status,
  ),
);
const delayed = ref(false);
let revision = 0;

const dismissalKey = (id: number) => `kk-payment-dismissed:${id}`;
function dismiss() {
  if (!user.value) return;
  for (const purchase of visiblePurchases.value)
    dismissed.value[purchase.id] = purchase.status;
  try {
    sessionStorage.setItem(
      dismissalKey(user.value.id),
      JSON.stringify(dismissed.value),
    );
  } catch {
    /* Keep dismissal in memory when storage is unavailable. */
  }
}

async function load() {
  const owner = user.value?.role === "player" ? user.value.id : null;
  if (!owner) return;
  const request = ++revision;
  try {
    const result = await api<{ purchases: CreditPurchase[] }>(
      "/credits/purchases",
    );
    if (request !== revision || user.value?.id !== owner) return;
    purchases.value = result.purchases;
    delayed.value = false;
  } catch {
    if (request === revision && user.value?.id === owner) delayed.value = true;
  }
}

onMounted(() => {
  watch(
    () => user.value?.id,
    () => {
      revision++;
      purchases.value = [];
      delayed.value = false;
      dismissed.value = {};
      if (user.value) {
        try {
          const stored = JSON.parse(
            sessionStorage.getItem(dismissalKey(user.value.id)) || "{}",
          );
          if (stored && typeof stored === "object" && !Array.isArray(stored))
            dismissed.value = stored;
        } catch {
          /* Ignore unavailable or invalid tab storage. */
        }
      }
      void load();
    },
    { immediate: true },
  );
});
useLive(load);
onBeforeUnmount(() => revision++);
</script>

<template>
  <section
    v-if="visiblePurchases.length && user?.role === 'player'"
    class="payment-status-card"
    aria-label="Payment status"
  >
    <div class="payment-status-heading">
      <span>Your payment</span>
      <button
        type="button"
        aria-label="Close payment notification"
        @click="dismiss"
      >
        ×
      </button>
    </div>
    <ul>
      <li v-for="purchase in visiblePurchases" :key="purchase.id">
        <NuxtLink :to="`/buy-credits/${purchase.id}`">
          <span class="payment-status-icon" aria-hidden="true">◷</span>
          <span class="payment-status-copy">
            <strong>{{ labels[purchase.status] }}</strong>
            <span>
              {{ purchase.credits.toLocaleString("en-PH") }} credits ·
              {{ peso(purchase.total) }}
              <small v-if="purchase.mode === 'test'"> · Test</small>
            </span>
          </span>
          <span class="payment-status-details">View details →</span>
        </NuxtLink>
      </li>
    </ul>
    <p v-if="delayed" class="payment-status-delayed">
      Status update delayed. Open details to check again.
    </p>
  </section>
</template>

<style scoped>
.payment-status-card {
  width: min(340px, 100%);
  justify-self: end;
  border: 1px solid var(--line-strong);
  border-radius: 16px;
  background: var(--panel);
  box-shadow: var(--shadow);
  pointer-events: auto;
}
.payment-status-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 4px 6px 0 14px;
  color: var(--muted);
  font-size: 12px;
}
.payment-status-heading button {
  width: 36px;
  height: 36px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--muted);
  font-size: 24px;
  cursor: pointer;
}
.payment-status-heading button:hover {
  background: var(--panel-2);
}
.payment-status-heading button:focus-visible {
  outline: 2px solid var(--accent);
}
ul {
  max-height: 40vh;
  margin: 0;
  padding: 0;
  list-style: none;
  overflow-y: auto;
}
li + li {
  border-top: 1px solid var(--line);
}
a {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 14px;
  border-radius: 14px;
  color: var(--text);
  text-decoration: none;
}
a:hover {
  background: var(--panel-2);
}
a:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -3px;
}
.payment-status-icon {
  color: var(--accent);
  font-size: 24px;
}
.payment-status-copy {
  display: grid;
  gap: 3px;
  min-width: 0;
  font-size: 12px;
}
.payment-status-copy strong {
  font-size: 13px;
}
.payment-status-copy span {
  color: var(--muted);
}
small {
  font-size: inherit;
}
.payment-status-details {
  margin-left: auto;
  flex-shrink: 0;
  color: var(--accent);
  font-size: 11px;
}
.payment-status-delayed {
  padding: 0 14px 12px;
  color: var(--muted);
  font-size: 12px;
}
</style>
