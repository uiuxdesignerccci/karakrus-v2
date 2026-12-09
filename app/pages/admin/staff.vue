<script setup lang="ts">
import type { StaffUser } from "#shared/types/game";
import { can } from "#shared/utils/permissions";
definePageMeta({ layout: "admin", middleware: "admin" });
const api = useApi("admin");
const { user, allowed } = usePermissions();
const result = await useAsyncData("admin-staff", () =>
  api<{ staff: StaffUser[] }>("/admin/staff"),
);
useLive(() => result.refresh(), "admin");
const sessionTarget = ref<StaffUser | null>(null);
const search = ref(""),
  message = ref("");
const editor = ref<{
  mode: "create" | "profile" | "role" | "rooms" | "password" | "status";
  target?: StaffUser;
} | null>(null);
const staff = computed(() =>
  (result.data.value?.staff || []).filter((person) =>
    `${person.firstName} ${person.lastName} ${person.email}`
      .toLowerCase()
      .includes(search.value.toLowerCase()),
  ),
);
function manageable(person: StaffUser, assignments = false) {
  return (
    !person.isSuperAdmin &&
    (user.value?.isSuperAdmin ||
      (person.permissions.every((permission) => can(user.value, permission)) &&
        (assignments ||
          person.roomIds.every((id) => user.value?.roomIds?.includes(id)))))
  );
}
async function saved() {
  message.value =
    editor.value?.mode === "create"
      ? "Staff account created."
      : "Staff account updated.";
  editor.value = null;
  await result.refresh();
}
</script>

<template>
  <div>
    <header class="room-head">
      <div>
        <p class="eyebrow">YOUR TEAM</p>
        <h1 class="page-title">Staff accounts</h1>
        <p class="muted">Manage roles, room assignments, and account access.</p>
      </div>
      <button v-if="allowed('staff.create')" type="button" class="btn btn-gold" @click="editor = { mode: 'create' }">Create staff account</button>
    </header>

    <p v-if="message" class="admin-flash" role="status">{{ message }}</p>
    <p v-if="result.error.value" class="form-error" role="alert">{{ errorMessage(result.error.value) }}</p>

    <section class="card">
      <header class="card-intro">
        <div><h3>Team</h3><p class="muted">Search and manage everyone with access to the console.</p></div>
        <span class="tag tag-accent">{{ staff.length }} accounts</span>
      </header>
      <form class="admin-filters" @submit.prevent>
        <label class="grow">Search staff<input v-model="search" class="search" placeholder="Name or email" /></label>
      </form>

      <ul class="row-list staff-list">
        <li v-for="person in staff" :key="person.id">
          <span class="avatar" aria-hidden="true">{{ person.firstName.slice(0, 1) + person.lastName.slice(0, 1) }}</span>
          <div class="staff-id">
            <b>{{ `${person.firstName} ${person.lastName}` }}</b>
            <small class="muted">{{ person.email }}</small>
            <small class="muted">{{ person.isSuperAdmin ? "All rooms · Protected account" : `${person.roomIds.length} assigned rooms` }}</small>
          </div>
          <span class="tag tag-accent">{{ person.isSuperAdmin ? "Super Admin" : person.staffRole?.name || "No role" }}</span>
          <span class="tag" :class="person.active ? 'tag-ok' : ''">{{ person.active ? "Active" : "Inactive" }}</span>
          <div class="actions">
            <button v-if="user?.isSuperAdmin" type="button" class="btn btn-ghost small" @click="sessionTarget = person">Sessions</button>
            <template v-if="manageable(person, true)">
              <button v-if="allowed('staff.update') && manageable(person)" type="button" class="btn btn-ghost small" @click="editor = { mode: 'profile', target: person }">Edit</button>
              <button v-if="allowed('staff.assign_rooms')" type="button" class="btn btn-ghost small" @click="editor = { mode: 'rooms', target: person }">Assign rooms</button>
              <button v-if="person.id !== user?.id && manageable(person) && allowed('staff.assign_role')" type="button" class="btn btn-ghost small" @click="editor = { mode: 'role', target: person }">Change role</button>
              <button v-if="person.id !== user?.id && manageable(person) && allowed('staff.reset_password')" type="button" class="btn btn-ghost small" @click="editor = { mode: 'password', target: person }">Reset password</button>
              <button v-if="person.id !== user?.id && manageable(person) && allowed('staff.set_status')" type="button" class="btn btn-ghost small" :class="{ danger: person.active }" @click="editor = { mode: 'status', target: person }">{{ person.active ? "Deactivate" : "Reactivate" }}</button>
            </template>
          </div>
        </li>
      </ul>
      <p v-if="!staff.length && !result.error.value" class="muted empty">No staff accounts found.</p>
    </section>

    <AdminModal
      v-if="sessionTarget"
      :title="`Sessions: ${sessionTarget.firstName} ${sessionTarget.lastName}`"
      description="View or end this staff account's session."
      wide
      @close="sessionTarget = null"
    >
      <SessionList :key="sessionTarget.id" portal="admin" :staff-id="sessionTarget.id" />
    </AdminModal>
    <AdminStaffEditor v-if="editor" v-bind="editor" @close="editor = null" @saved="saved" />
  </div>
</template>
