<script setup lang="ts">
import type { Room, Bet } from "#shared/types/game";
definePageMeta({ layout: "admin", middleware: "admin" });
const { allowed } = usePermissions();
const route = useRoute();
const { user } = useAccount("admin");
const api = useApi("admin");
const result = useAsyncData("admin-room:" + route.params.id, () =>
  api<{ room: Room; bets: Bet[] }>(`/rooms/${route.params.id}`),
);
useLive(() => result.refresh(), "admin");
await result;
const { data, error, refresh } = result;
</script>

<template>
  <div v-if="data" class="stack">
    <AdminRoomControl :room="data.room" :reload="refresh" />
    <AdminInvitations
      v-if="data.room.visibility === 'vip' && allowed('invitations.view')"
      :key="data.room.id"
      :room-id="data.room.id"
    />
    <div v-if="allowed('chat.view')" class="rail-chat">
      <GameChat :key="data.room.id" :room-id="data.room.id" portal="admin" :user="user" />
    </div>
  </div>
  <p v-else-if="error" class="form-error" role="alert">{{ errorMessage(error) }}</p>
  <Loading v-else />
</template>
