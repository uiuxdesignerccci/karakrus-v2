<script setup lang="ts">
import type { ManagedPlayer } from "#shared/types/game";
const props = defineProps<{ player: ManagedPlayer }>();
const emit = defineEmits<{ changed: [message: string] }>();
const api = useApi("admin");
const open = ref(false),
  busy = ref(false),
  failure = ref("");
const nextActive = ref(false);
function confirm() {
  nextActive.value = !props.player.active;
  failure.value = "";
  open.value = true;
}
async function save() {
  if (busy.value) return;
  busy.value = true;
  failure.value = "";
  try {
    await api(`/admin/players/${props.player.id}/status`, {
      method: "PUT",
      body: { active: nextActive.value },
    });
    open.value = false;
    emit(
      "changed",
      nextActive.value
        ? "Player unblocked. They can sign in again."
        : "Player blocked and signed out.",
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
    :class="{ danger: player.active }"
    :aria-label="`${player.active ? 'Block' : 'Unblock'} ${player.name}`"
    @click="confirm"
  >
    {{ player.active ? "Block" : "Unblock" }}
  </button>
  <AdminModal
    v-if="open"
    :title="nextActive ? 'Unblock player?' : 'Block player?'"
    :description="player.name"
    @close="!busy && (open = false)"
  >
    <p>
      {{
        nextActive
          ? "This player will be able to sign in again. Previous sessions stay ended."
          : "This signs the player out immediately and prevents sign-in. Their balance is preserved and existing bets settle normally."
      }}
    </p>
    <p v-if="failure" class="form-error" role="alert">{{ failure }}</p>
    <template #actions>
      <button type="button" class="btn btn-ghost" :disabled="busy" @click="open = false">Cancel</button>
      <button type="button" class="btn" :class="nextActive ? 'btn-gold' : 'btn-danger'" :disabled="busy" @click="save">
        {{ nextActive ? "Confirm unblock" : "Confirm block" }}
      </button>
    </template>
  </AdminModal>
</template>
