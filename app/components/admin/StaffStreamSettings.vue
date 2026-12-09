<script setup lang="ts">
import type { Room, StaffStreamSettings } from "#shared/types/game";
const props = defineProps<{ room: Room; reload: () => void }>();
const api = useApi("admin");
const formState = ref<StaffStreamSettings>({
  staff_stream_provider: "off",
  staff_srs_whep_url: "",
});
const busy = ref(false),
  error = ref(""),
  saved = ref(false);
watch(
  [
    () => props.room.id,
    () => props.room.staff_stream_provider,
    () => props.room.staff_srs_whep_url,
  ],
  () => {
    Object.assign(formState.value, {
      staff_stream_provider: props.room.staff_stream_provider,
      staff_srs_whep_url: props.room.staff_srs_whep_url,
    });
  },
  { immediate: true },
);
watch(
  () => props.room.id,
  () => {
    saved.value = false;
    error.value = "";
  },
);
async function save() {
  busy.value = true;
  error.value = "";
  saved.value = false;
  try {
    await api(`/admin/rooms/${props.room.id}/staff-stream`, {
      method: "PUT",
      body: formState.value,
    });
    props.reload();
    saved.value = true;
  } catch (problem) {
    error.value = errorMessage(problem);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <section class="card">
    <header class="card-head"><h3>Staff streaming</h3><small class="muted">LIVE ONLY</small></header>
    <form class="form" @submit.prevent="save">
      <p v-if="error" class="form-error" role="alert">{{ error }}</p>
      <p v-if="saved" role="status" class="form-ok">Staff streaming settings saved.</p>
      <label>
        Staff source
        <select v-model="formState.staff_stream_provider" :disabled="busy">
          <option value="off">Off · Hidden</option>
          <option value="srs">SRS · Live only</option>
        </select>
      </label>
      <label>
        Staff SRS WebRTC playback URL
        <input v-model="formState.staff_srs_whep_url" :disabled="busy" placeholder="https://stream.example.com/rtc/v1/whep/?app=live&stream=room1_staff" />
      </label>
      <p class="fine">Staff video plays live beside the coin toss, without pause or rewind. Off hides the panel and keeps this URL configured. Enter a playback URL, never a publishing key.</p>
      <button type="submit" class="btn btn-ghost" :disabled="busy">Save staff streaming settings</button>
    </form>
  </section>
</template>
