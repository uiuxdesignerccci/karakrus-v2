<script setup lang="ts">
import type { Room, StreamProvider } from "#shared/types/game";
const props = defineProps<{ room: Room; reload: () => void }>();
const api = useApi("admin");
const formState = ref({
  stream_provider: "off" as StreamProvider,
  srs_whep_url: "",
});
const busy = ref(false),
  error = ref(""),
  saved = ref(false);
watch(
  [
    () => props.room.id,
    () => props.room.stream_provider,
    () => props.room.srs_whep_url,
  ],
  () => {
    Object.assign(formState.value, {
      stream_provider: props.room.stream_provider,
      srs_whep_url: props.room.srs_whep_url,
    });
  },
  { immediate: true },
);
async function save() {
  busy.value = true;
  error.value = "";
  saved.value = false;
  try {
    await api(`/admin/rooms/${props.room.id}/stream`, {
      method: "PUT",
      body: formState.value,
    });
    saved.value = true;
    props.reload();
  } catch (problem) {
    error.value = errorMessage(problem);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <section class="card">
    <header class="card-head"><h3>Coin-toss streaming</h3><small class="muted">CHANGE ANYTIME</small></header>
    <form class="form" @submit.prevent="save">
      <p v-if="error" class="form-error" role="alert">{{ error }}</p>
      <p v-if="saved" role="status" class="form-ok">Streaming settings saved. Viewers will switch to the selected source.</p>
      <label>
        Active source
        <select v-model="formState.stream_provider" :disabled="busy">
          <option value="off">Off · Standby</option>
          <option value="srs">SRS · Live only</option>
        </select>
      </label>
      <label>
        SRS WebRTC playback URL
        <input v-model="formState.srs_whep_url" :disabled="busy" placeholder="https://stream.example.com/rtc/v1/whep/?app=live&stream=room1" />
      </label>
      <p class="fine">Live video uses the WHEP playback URL. Choosing Off retains the URL. Never enter a publishing key here. Saving restarts playback when the source changes.</p>
      <button type="submit" class="btn btn-ghost" :disabled="busy">Save streaming settings</button>
    </form>
  </section>
</template>
