<script setup lang="ts">
import type { Portal } from "#shared/types/game";
import type { CreditPurchaseHistory } from "#shared/types/credits";
import { CREDIT_BUNDLES, PURCHASE_STATUS_LABELS } from "#shared/utils/credits";

const props = defineProps<{ portal: Portal }>();
const admin = props.portal === "admin";
const api = useApi(props.portal);
const { user } = useAccount(props.portal);
const route = useRoute();
const fields = ["search", "status", "from", "to", "bundle_id", "mode"] as const;
const filters = reactive({
  search: "",
  status: "",
  from: "",
  to: "",
  bundle_id: "",
  mode: "",
});
watch(
  () => route.query,
  (query) => {
    for (const field of fields)
      filters[field] = typeof query[field] === "string" ? query[field] : "";
  },
  { immediate: true },
);
const endpoint = admin
  ? "/admin/credits/purchases"
  : "/credits/purchases/history";
const result = await useAsyncData(
  `payment-history:${props.portal}:${user.value?.id}`,
  () => {
    const query = new URLSearchParams();
    for (const field of [...fields, "page"]) {
      const value = route.query[field];
      if (typeof value === "string" && value) query.set(field, value);
    }
    return api<CreditPurchaseHistory>(`${endpoint}?${query}`);
  },
  { watch: [() => route.fullPath] },
);
useLive(() => {
  if (!result.pending.value) return result.refresh();
}, props.portal);

const entries = computed(() => result.data.value?.purchases || []);
const page = computed(() => result.data.value?.page || 1);
const pages = computed(() =>
  Math.max(1, Math.ceil((result.data.value?.total || 0) / 10)),
);
const filtered = computed(() =>
  fields.some((field) => Boolean(route.query[field])),
);
const selectedId = ref("");
const selected = computed(() =>
  entries.value.find((item) => item.id === selectedId.value),
);
const closeButton = ref<HTMLButtonElement>();
let detailTrigger: HTMLElement | null = null;
watch(
  () => route.fullPath,
  () => (selectedId.value = ""),
);
async function openDetails(id: string, event: MouseEvent) {
  detailTrigger = event.currentTarget as HTMLElement;
  selectedId.value = id;
  await nextTick();
  closeButton.value?.focus();
}
function closeDetails() {
  selectedId.value = "";
  detailTrigger?.focus();
}
const date = (value: number) =>
  new Date(value).toLocaleString("en-PH", {
    timeZone: "Asia/Manila",
    dateStyle: "medium",
    timeStyle: "short",
  });
async function apply(reset = false) {
  if (reset) for (const field of fields) filters[field] = "";
  const query: Record<string, string> = {};
  for (const field of fields)
    if (filters[field].trim()) query[field] = filters[field].trim();
  const before = route.fullPath;
  await navigateTo({ path: route.path, query });
  if (before === route.fullPath) await result.refresh();
}
function goPage(next: number) {
  return navigateTo({
    path: route.path,
    query: { ...route.query, page: String(next) },
  });
}
</script>

<template>
  <section class="card payment-history" aria-label="Payment history">
    <form class="history-filters" @submit.prevent="apply()">
      <label class="history-search"
        >Search transactions
        <input
          v-model="filters.search"
          class="search"
          :placeholder="
            admin ? 'Reference, player name or email' : 'Transaction reference'
          "
          maxlength="100"
        />
      </label>
      <label
        >Status<select v-model="filters.status">
          <option value="">All statuses</option>
          <option
            v-for="(label, status) in PURCHASE_STATUS_LABELS"
            :key="status"
            :value="status"
          >
            {{ label }}
          </option>
        </select></label
      >
      <label
        >Credit bundle<select v-model="filters.bundle_id">
          <option value="">All bundles</option>
          <option
            v-for="bundle in CREDIT_BUNDLES"
            :key="bundle"
            :value="String(bundle)"
          >
            {{ bundle.toLocaleString("en-PH") }} credits
          </option>
        </select></label
      >
      <label
        >Payment mode<select v-model="filters.mode">
          <option value="">All modes</option>
          <option value="test">Test</option>
          <option value="live">Live</option>
        </select></label
      >
      <label
        >From date · Asia/Manila<input
          v-model="filters.from"
          type="date"
          class="search"
      /></label>
      <label
        >To date · Asia/Manila<input
          v-model="filters.to"
          type="date"
          class="search"
      /></label>
      <div class="history-filter-actions">
        <button
          type="submit"
          class="btn btn-gold small"
          :disabled="result.pending.value"
        >
          Apply filters
        </button>
        <button
          type="button"
          class="btn btn-ghost small"
          :disabled="result.pending.value"
          @click="apply(true)"
        >
          Reset filters
        </button>
      </div>
    </form>
    <p v-if="result.error.value" class="form-error" role="alert">
      {{ errorMessage(result.error.value) }}
      <button
        type="button"
        class="btn btn-ghost small"
        @click="result.refresh()"
      >
        Retry
      </button>
    </p>
    <Loading v-if="result.pending.value && !result.data.value" />
    <div v-if="entries.length" class="table-wrap">
      <p class="fine history-caption">
        Credit purchases · Dates shown in Asia/Manila
      </p>
      <table class="bets history-table" aria-label="Credit purchases">
        <thead>
          <tr>
            <th>Created</th>
            <th v-if="admin">Player</th>
            <th>Reference</th>
            <th>Credits</th>
            <th>Total</th>
            <th>Status</th>
            <th>Mode</th>
            <th>Details</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="purchase in entries" :key="purchase.id">
            <td data-label="Created">
              <time :datetime="new Date(purchase.created).toISOString()">{{
                date(purchase.created)
              }}</time>
            </td>
            <td v-if="admin" data-label="Player">
              <span
                ><b>{{ purchase.player?.name }}</b
                ><br /><small class="muted">{{
                  purchase.player?.email
                }}</small></span
              >
            </td>
            <td data-label="Reference">
              <span class="history-reference">{{ purchase.id }}</span>
            </td>
            <td data-label="Credits">
              {{ purchase.credits.toLocaleString("en-PH") }}
            </td>
            <td data-label="Total">{{ peso(purchase.total) }}</td>
            <td data-label="Status">
              <span
                class="tag"
                :class="
                  purchase.status === 'paid'
                    ? 'tag-ok'
                    : ['failed', 'review'].includes(purchase.status)
                      ? 'tag-bad'
                      : ''
                "
                >{{ PURCHASE_STATUS_LABELS[purchase.status] }}</span
              >
            </td>
            <td data-label="Mode">
              {{ purchase.mode === "test" ? "Test" : "Live" }}
            </td>
            <td data-label="Details">
              <button
                v-if="admin"
                type="button"
                class="btn btn-ghost small"
                :aria-label="`View transaction ${purchase.id}`"
                @click="openDetails(purchase.id, $event)"
              >
                View details
              </button>
              <NuxtLink
                v-else
                :to="`/buy-credits/${purchase.id}`"
                class="btn btn-ghost small"
                :aria-label="`View transaction ${purchase.id}`"
                >View details</NuxtLink
              >
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <div v-else-if="!result.pending.value && !result.error.value" class="empty">
      <h2>{{ filtered ? "No matching transactions" : "No purchases yet" }}</h2>
      <p class="muted">
        {{
          filtered
            ? "Try another search or reset your filters."
            : admin
              ? "Player credit purchases will appear here."
              : "Your previous and ongoing credit purchases will appear here."
        }}
      </p>
      <NuxtLink
        v-if="!admin && !filtered"
        to="/buy-credits"
        class="btn btn-gold small"
        >Buy credits</NuxtLink
      >
    </div>
    <nav
      v-if="result.data.value"
      class="pager"
      aria-label="Payment history pages"
    >
      <button
        type="button"
        class="btn btn-ghost small"
        :disabled="page <= 1 || result.pending.value"
        @click="goPage(page - 1)"
      >
        Previous
      </button>
      <span class="muted"
        >{{ result.data.value.total }}
        {{ result.data.value.total === 1 ? "transaction" : "transactions" }} ·
        Page {{ page }} of {{ pages }} · 10 per page</span
      >
      <button
        type="button"
        class="btn btn-ghost small"
        :disabled="page >= pages || result.pending.value"
        @click="goPage(page + 1)"
      >
        Next
      </button>
    </nav>
    <AdminModal
      v-if="admin && selected"
      title="Payment details"
      wide
      @close="closeDetails"
    >
      <p>
        <b>{{ selected.player?.name }}</b> · {{ selected.player?.email }}
      </p>
      <p class="history-reference">{{ selected.id }}</p>
      <p>
        <span class="tag">{{ PURCHASE_STATUS_LABELS[selected.status] }}</span> ·
        {{
          selected.mode === "test"
            ? "Test payment · demo coins only"
            : "Live payment"
        }}
      </p>
      <CreditSummary
        :credits="selected.credits"
        :price="selected.price"
        :fee="selected.fee"
        :total="selected.total"
      />
      <dl class="history-dates">
        <div>
          <dt>Created</dt>
          <dd>{{ date(selected.created) }}</dd>
        </div>
        <div>
          <dt>Expires</dt>
          <dd>{{ selected.expires ? date(selected.expires) : "—" }}</dd>
        </div>
        <div>
          <dt>Credits added</dt>
          <dd>{{ selected.creditedAt ? date(selected.creditedAt) : "—" }}</dd>
        </div>
      </dl>
      <p class="fine">Dates shown in Asia/Manila.</p>
      <template #actions
        ><button
          ref="closeButton"
          type="button"
          class="btn btn-ghost"
          @click="closeDetails"
          @keydown.tab.prevent
        >
          Close
        </button></template
      >
    </AdminModal>
  </section>
</template>

<style scoped>
.payment-history {
  min-width: 0;
}
.history-filters {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
  gap: 16px;
  margin-bottom: 24px;
}
.history-filters label {
  display: grid;
  align-content: start;
  gap: 6px;
  font-size: 13px;
  min-width: 0;
}
.history-filters input,
.history-filters select {
  width: 100%;
  min-width: 0;
}
.history-search {
  grid-column: span 2;
}
.history-filter-actions {
  display: flex;
  align-items: end;
  flex-wrap: wrap;
  gap: 8px;
  grid-column: 1 / -1;
}
.table-wrap {
  max-width: 100%;
}
.history-table {
  width: 100%;
}
.history-caption {
  text-align: left;
  padding-bottom: 12px;
}
.history-reference {
  display: inline-block;
  max-width: 240px;
  overflow-wrap: anywhere;
  font-size: 12px;
}
.history-dates {
  display: grid;
  gap: 10px;
}
.history-dates div {
  display: flex;
  justify-content: space-between;
  gap: 12px;
}
.history-dates dd {
  margin: 0;
  text-align: right;
}
.empty {
  display: grid;
  justify-items: start;
  gap: 14px;
  padding: 24px 0;
}
@media (min-width: 900px) {
  .history-filters {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}
@media (max-width: 680px) {
  .history-search {
    grid-column: 1 / -1;
  }
  .history-table thead {
    display: none;
  }
  .history-table tbody,
  .history-table tr {
    display: block;
  }
  .history-table tr {
    padding: 14px 0;
    border-bottom: 1px solid var(--line);
  }
  .history-table td {
    display: flex;
    justify-content: space-between;
    align-items: start;
    gap: 12px;
    padding: 7px 0;
    border: 0;
    text-align: right;
    white-space: normal;
    overflow-wrap: anywhere;
  }
  .history-table td::before {
    content: attr(data-label);
    color: var(--muted);
    font-size: 12px;
    flex-shrink: 0;
  }
  .history-reference {
    min-width: 0;
  }
  .history-table td > span {
    min-width: 0;
  }
  .pager {
    flex-wrap: wrap;
    gap: 12px;
  }
}
</style>
