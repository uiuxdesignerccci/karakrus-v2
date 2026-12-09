<script setup lang="ts">
import type { Portal, SessionAccountOption } from "#shared/types/game";
const props = defineProps<{ role: Portal; disabled?: boolean }>();
const model = defineModel<SessionAccountOption>();
const search = ref(""),
  term = ref("");
watch(search, (value, _, cleanup) => {
  const timer = setTimeout(() => {
    term.value = value;
  }, 250);
  cleanup(() => clearTimeout(timer));
});
const api = useApi("admin");
const { data, pending, error } = await useAsyncData(
  `session-account-options:${props.role}`,
  () =>
    api<{ accounts: SessionAccountOption[] }>(
      `/admin/sessions/accounts?role=${props.role}&search=${encodeURIComponent(term.value)}`,
    ),
  { watch: [term] },
);
const options = computed(() => {
  const list = data.value?.accounts || [];
  return model.value && !list.some((a) => a.id === model.value!.id) ? [model.value, ...list] : list;
});
</script>

<template>
  <div class="acct-select">
    <input v-model="search" class="search" :disabled="disabled" :placeholder="role === 'player' ? 'Find a player…' : 'Find staff or admin…'" maxlength="100" :aria-label="`Search ${role === 'player' ? 'players' : 'staff or admins'}`" />
    <select :disabled="disabled || pending" :value="model?.id ?? ''" :aria-label="role === 'player' ? 'By Player' : 'By Staff or Admin'" @change="(e) => (model = options.find((a) => String(a.id) === (e.target as HTMLSelectElement).value))">
      <option value="">{{ role === "player" ? "All players" : "All staff / admins" }}</option>
      <option v-for="a in options" :key="a.id" :value="a.id">{{ a.label }}</option>
    </select>
    <p v-if="error" class="form-error" role="alert">{{ errorMessage(error) }}</p>
  </div>
</template>
