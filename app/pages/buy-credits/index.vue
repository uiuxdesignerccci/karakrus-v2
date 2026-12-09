<script setup lang="ts">
import type { CreditCatalogue, CreditPurchase } from "#shared/types/credits";

const { user } = useAccount("player");
const api = useApi("player");
const {
  data: catalogue,
  error: loadError,
  refresh,
} = await useAsyncData("credit-bundles", () =>
  api<CreditCatalogue>("/credits/bundles"),
);
const selectedId = ref("");
const selected = computed(() =>
  catalogue.value?.bundles.find((bundle) => bundle.id === selectedId.value),
);
const busy = ref(false);
const error = ref("");

async function checkout() {
  const bundle = selected.value;
  if (!bundle?.available || !user.value || busy.value) return;
  busy.value = true;
  error.value = "";
  const key = `kk-credit-checkout:${user.value.id}:${bundle.id}:${bundle.quote}`;
  try {
    // Keep the same request after a lost response; a retry must not create another charge.
    let requestId = sessionStorage.getItem(key);
    if (!requestId) {
      requestId = crypto.randomUUID();
      sessionStorage.setItem(key, requestId);
    }
    const purchase = await api<CreditPurchase>("/credits/purchases", {
      method: "POST",
      body: { bundleId: bundle.id, requestId, quote: bundle.quote },
    });
    sessionStorage.removeItem(key);
    if (purchase.checkoutUrl)
      await navigateTo(purchase.checkoutUrl, { external: true });
    else await navigateTo(`/buy-credits/${purchase.id}`);
  } catch (problem) {
    error.value = errorMessage(problem);
    await refresh();
  } finally {
    busy.value = false;
  }
}

useHead({ title: "Buy credits · Kara Krus" });
</script>

<template>
  <div class="page credits-page">
    <header class="credits-heading">
      <p class="eyebrow">YOUR NEXT BUNDLE</p>
      <h1>Buy credits</h1>
      <p>Choose a bundle. Pay securely.</p>
      <small>1 credit = 1 coin</small>
      <NuxtLink v-if="user" to="/buy-credits/history" class="btn btn-ghost small">Payment history</NuxtLink>
    </header>
    <template v-if="catalogue">
      <!-- <p v-if="catalogue.mode === 'test'" class="credits-test" role="note">
        Test checkout · payments add demo coins only.
      </p> -->
      <p v-if="!catalogue.enabled" class="credits-notice" role="status">
        {{ catalogue.message }}
      </p>
      <form @submit.prevent="checkout">
        <fieldset class="credit-bundles" :disabled="busy">
          <legend>Choose your credit bundle</legend>
          <label
            v-for="bundle in catalogue.bundles"
            :key="bundle.id"
            class="credit-bundle"
            :class="{ selected: selectedId === bundle.id }"
          >
            <input
              v-model="selectedId"
              type="radio"
              name="bundle"
              :value="bundle.id"
              :aria-label="`${bundle.credits.toLocaleString('en-PH')} credits for ${peso(bundle.price)}`"
            />
            <span class="bundle-check" aria-hidden="true">{{
              selectedId === bundle.id ? "✓" : ""
            }}</span>
            <span class="bundle-name"
              ><span class="bundle-coin" aria-hidden="true">●</span
              ><strong
                >{{ bundle.credits.toLocaleString("en-PH") }} credits</strong
              ></span
            >
            <span class="bundle-price">{{
              peso(bundle.price).replace(/\.00$/, "")
            }}</span>
            <small v-if="catalogue.enabled && !bundle.available" class="muted"
              >Currently unavailable</small
            >
          </label>
        </fieldset>
        <div v-if="selected" class="credits-order">
          <CreditSummary
            :credits="selected.credits"
            :price="selected.price"
            :fee="selected.fee"
            :total="selected.total"
          />
          <p
            v-if="catalogue.enabled && !selected.available"
            class="credits-notice"
            role="status"
          >
            This bundle is unavailable for the current payment options. Please
            choose another bundle.
          </p>
        </div>
        <p v-else class="credits-selection-hint">
          Select a bundle to see your purchase total.
        </p>
        <button
          v-if="user"
          type="submit"
          class="btn credits-checkout"
          :disabled="busy || !selected?.available"
        >
          {{ busy ? "Preparing checkout…" : "Continue to checkout" }}
          <span v-if="!busy" aria-hidden="true">↗</span>
        </button>
        <NuxtLink
          v-else
          :to="{ path: '/login', query: { redirect: '/buy-credits' } }"
          class="btn credits-checkout"
          >Sign in to buy credits</NuxtLink
        >
        <p class="credits-checkout-note">
          Choose your payment method at checkout.
        </p>
        <p v-if="error" class="form-error" role="alert">{{ error }}</p>
      </form>
    </template>
    <div v-else-if="loadError" class="credits-notice" role="alert">
      <p>We couldn’t load the bundles. Please try again.</p>
      <button type="button" class="btn btn-ghost" @click="refresh()">
        Try again
      </button>
    </div>
    <Loading v-else />
  </div>
</template>

<style scoped>
.credits-page {
  max-width: 1000px;
  padding-block: 48px 64px;
}
.credits-heading {
  text-align: center;
  margin-bottom: 28px;
}
.credits-heading .eyebrow {
  justify-content: center;
  margin-bottom: 12px;
}
.credits-heading h1 {
  font-size: clamp(32px, 5vw, 48px);
  margin-bottom: 16px;
}
.credits-heading > p:not(.eyebrow) {
  font-size: 18px;
}
.credits-heading small {
  display: block;
  color: var(--muted);
  margin-top: 10px;
  font-size: 14px;
}
.credits-test {
  color: var(--accent-deep);
  background: var(--accent-soft);
  text-align: center;
  padding: 10px 16px;
  border-radius: 10px;
  margin-bottom: 20px;
  font-size: 13px;
}
.credits-notice {
  padding: 16px;
  background: var(--panel-2);
  border: 1px solid var(--line-strong);
  border-radius: 12px;
  margin-bottom: 20px;
}
.credit-bundles {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 20px;
  padding: 0;
  margin: 0;
  border: 0;
}
.credit-bundles legend {
  font-size: 14px;
  color: var(--muted);
  margin-bottom: 12px;
}
.credit-bundle {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 8px;
  justify-content: center;
  min-height: 140px;
  padding: 24px;
  border: 2px solid var(--line-strong);
  border-radius: 18px;
  background: var(--panel);
  cursor: pointer;
  transition: border-color 0.15s;
}
.credit-bundle:hover {
  border-color: var(--accent);
}
.credit-bundle.selected {
  border-color: var(--accent);
  background: var(--panel-2);
}
.credit-bundle:focus-within {
  outline: 3px solid var(--accent);
  outline-offset: 4px;
}
.credit-bundle input {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  opacity: 0;
}
.bundle-check {
  position: absolute;
  right: 12px;
  top: 10px;
  color: var(--accent);
  font-weight: 700;
}
.bundle-name {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 19px;
}
.bundle-coin {
  display: inline-flex;
  width: 26px;
  height: 26px;
  flex-shrink: 0;
  border-radius: 50%;
  align-items: center;
  justify-content: center;
  background: var(--orange-grad);
  color: var(--orange-ink);
  box-shadow: inset 0 0 0 3px #ffc24a;
  font-size: 18px;
}
.bundle-price {
  padding-left: 36px;
  font-size: 18px;
  font-variant-numeric: tabular-nums;
}
.credits-order {
  margin-top: 28px;
}
.credits-order .credits-notice {
  margin-top: 16px;
}
.credits-selection-hint {
  padding: 28px 0 8px;
  text-align: center;
  color: var(--muted);
}
.credits-checkout {
  width: 100%;
  margin-top: 22px;
  padding: 16px 24px;
  background: var(--orange-grad);
  color: #2b1900;
  font-size: 18px;
  font-weight: 700;
}
.credits-checkout-note {
  text-align: center;
  margin-top: 12px;
  font-size: 14px;
  color: var(--muted);
}
.form-error {
  margin-top: 16px;
}
@media (max-width: 700px) {
  .credit-bundles {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }
  .credit-bundle {
    padding: 22px 14px;
    min-height: 116px;
  }
  .bundle-name {
    font-size: 16px;
    gap: 8px;
  }
  .bundle-price {
    padding-left: 30px;
    font-size: 16px;
  }
  .bundle-coin {
    width: 22px;
    height: 22px;
  }
  .credits-heading > p:not(.eyebrow) {
    font-size: 16px;
  }
  .credits-page {
    padding-top: 28px;
  }
}
@media (max-width: 360px) {
  .credit-bundles {
    grid-template-columns: 1fr;
  }
}
</style>
