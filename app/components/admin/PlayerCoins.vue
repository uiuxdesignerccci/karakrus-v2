<script setup lang="ts">
import type { ManagedPlayer } from "#shared/types/game";
import { coinUnits } from "#shared/utils/coins";

const props = defineProps<{ player: ManagedPlayer }>();
const emit = defineEmits<{ changed: [message: string] }>();
const api = useApi("admin");
const formId = useId();
const open = ref(false),
  busy = ref(false),
  failure = ref(""),
  amount = ref("");
function show() {
  amount.value = "";
  failure.value = "";
  open.value = true;
}
async function save() {
  if (busy.value) return;
  const units = coinUnits(amount.value);
  if (units === null || units <= 0) {
    failure.value =
      "Enter a positive coin amount with at most two decimal places.";
    return;
  }
  busy.value = true;
  failure.value = "";
  try {
    await api(`/admin/players/${props.player.id}/coins`, {
      method: "POST",
      body: { amount: units },
    });
    open.value = false;
    emit(
      "changed",
      `${credits(units)} coins given to ${props.player.name}.`,
    );
  } catch (problem) {
    failure.value = errorMessage(problem);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <button
    type="button"
    class="btn btn-ghost small"
    :aria-label="`Give coins to ${player.name}`"
    @click="show"
  >
    Give coins
  </button>
  <AdminModal
    v-if="open"
    title="Give coins"
    :description="player.name"
    @close="!busy && (open = false)"
  >
    <p>
      Current balance: <b>{{ credits(player.balance) }} coins</b>
    </p>
    <form :id="formId" class="form" novalidate @submit.prevent="save">
      <label
        >Coins to give
        <input
          v-model="amount"
          class="search"
          type="text"
          inputmode="decimal"
          :disabled="busy"
          :aria-invalid="!!failure"
          autofocus
        />
      </label>
      <p v-if="failure" class="form-error" role="alert">{{ failure }}</p>
    </form>
    <template #actions>
      <button
        type="button"
        class="btn btn-ghost"
        :disabled="busy"
        @click="open = false"
      >
        Cancel
      </button>
      <button
        type="submit"
        :form="formId"
        class="btn btn-gold"
        :disabled="busy"
      >
        {{ busy ? "Giving coins…" : "Confirm give coins" }}
      </button>
    </template>
  </AdminModal>
</template>
