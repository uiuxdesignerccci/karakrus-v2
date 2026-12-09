<script setup lang="ts">
defineProps<{
  credits: number;
  price: number;
  fee: number | null;
  total: number | null;
}>();
</script>

<template>
  <section
    class="credit-summary"
    aria-label="Purchase summary"
    aria-live="polite"
  >
    <dl>
      <div>
        <dt>Bundle price</dt>
        <dd>{{ peso(price) }}</dd>
      </div>
      <div>
        <dt>Processing fee</dt>
        <dd>{{ fee === null ? "Unavailable" : peso(fee) }}</dd>
      </div>
      <div class="credit-summary-total">
        <dt>Total to pay</dt>
        <dd>{{ total === null ? "—" : peso(total) }}</dd>
      </div>
    </dl>
    <p>
      You receive <strong>{{ credits.toLocaleString("en-PH") }} credits</strong>
    </p>
  </section>
</template>

<style scoped>
.credit-summary {
  overflow: hidden;
  border: 1px solid var(--line-strong);
  border-radius: 16px;
  background: var(--panel);
}
dl {
  margin: 0;
  padding: 10px 24px;
}
dl > div {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  padding: 10px 0;
}
dd {
  margin: 0;
  font-variant-numeric: tabular-nums;
  text-align: right;
}
.credit-summary-total {
  border-top: 1px solid var(--line);
  font-size: 20px;
  font-weight: 700;
}
p {
  background: var(--accent-soft);
  padding: 14px 20px;
  text-align: center;
}
@media (max-width: 400px) {
  dl {
    padding-inline: 16px;
  }
  .credit-summary-total {
    font-size: 18px;
  }
}
</style>
