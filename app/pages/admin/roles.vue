<script setup lang="ts">
import type { StaffRole } from "#shared/types/game";
import {
  ALL_PERMISSIONS,
  PERMISSIONS,
  type Permission,
} from "#shared/utils/permissions";
definePageMeta({ layout: "admin", middleware: "admin" });
const api = useApi("admin");
const { user, allowed } = usePermissions();
const result = await useAsyncData("admin-roles", () =>
  api<{ roles: StaffRole[] }>("/admin/roles"),
);
useLive(() => result.refresh(), "admin");
const editing = ref(false),
  deleting = ref<StaffRole | null>(null),
  busy = ref(false),
  error = ref(""),
  message = ref("");
const state = reactive({ id: 0, name: "", permissions: [] as Permission[] });
const groups = [
  ...new Set(ALL_PERMISSIONS.map((permission) => permission.split(".")[0]!)),
];
const groupLabels: Record<string, string> = {
  dashboard: "Dashboard",
  audit: "Audit trail",
  rooms: "Rooms",
  rounds: "Game controls",
  streams: "Player stream",
  staff_streams: "Staff stream",
  players: "Players",
  payments: "Payments",
  invitations: "VIP invitations",
  chat: "Chat",
  settings: "Settings",
  staff: "Staff accounts",
  roles: "Roles",
};
function editable(role: StaffRole) {
  return (
    role.id !== user.value?.staffRole?.id &&
    role.permissions.every((permission) => allowed(permission))
  );
}
function edit(role?: StaffRole) {
  Object.assign(state, {
    id: role?.id || 0,
    name: role?.name || "",
    permissions: [...(role?.permissions || [])],
  });
  error.value = "";
  editing.value = true;
}
const nameError = ref("");
function validate() {
  nameError.value = state.name.trim() && state.name.trim().length <= 60 ? "" : "Enter a role name up to 60 characters.";
  return !nameError.value;
}
async function save() {
  if (!validate()) return;
  busy.value = true;
  error.value = "";
  try {
    await api(state.id ? `/admin/roles/${state.id}` : "/admin/roles", {
      method: state.id ? "PUT" : "POST",
      body: { name: state.name, permissions: state.permissions },
    });
    editing.value = false;
    message.value = "Role saved.";
    await result.refresh();
  } catch (problem) {
    error.value = errorMessage(problem);
  } finally {
    busy.value = false;
  }
}
async function remove() {
  busy.value = true;
  error.value = "";
  try {
    await api(`/admin/roles/${deleting.value!.id}`, { method: "DELETE" });
    deleting.value = null;
    message.value = "Role deleted.";
    await result.refresh();
  } catch (problem) {
    error.value = errorMessage(problem);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div>
    <header class="room-head">
      <div>
        <p class="eyebrow">ACCESS CONTROL</p>
        <h1 class="page-title">Roles and permissions</h1>
        <p class="muted">Choose room access and platform management permissions for each role.</p>
      </div>
      <button v-if="allowed('roles.create')" type="button" class="btn btn-gold" @click="edit()">Create role</button>
    </header>

    <p v-if="result.error.value" class="form-error" role="alert">{{ errorMessage(result.error.value) }}</p>
    <p v-if="message" class="admin-flash" role="status">{{ message }}</p>

    <section class="card role-card">
      <header class="card-intro">
        <div><h3>Super Admin</h3><p class="muted">All permissions and all rooms. This role is protected.</p></div>
        <span class="tag tag-accent">Protected</span>
      </header>
    </section>

    <section v-for="role in result.data.value?.roles" :key="role.id" class="card role-card">
      <header class="card-intro">
        <div><h3>{{ role.name }}</h3></div>
        <div class="actions">
          <span class="tag">{{ role.permissions.length }} permissions</span>
          <button v-if="allowed('roles.update') && editable(role)" type="button" class="btn btn-ghost small" @click="edit(role)">Edit role</button>
          <button v-if="allowed('roles.delete') && editable(role)" type="button" class="btn btn-ghost small danger" @click="deleting = role; error = ''">Delete role</button>
        </div>
      </header>
      <div class="perm-tags">
        <span v-for="permission in role.permissions" :key="permission" class="tag">{{ PERMISSIONS[permission] }}</span>
        <p v-if="!role.permissions.length" class="muted">No permissions assigned.</p>
      </div>
    </section>

    <AdminModal
      v-if="editing"
      :title="state.id ? 'Edit role' : 'Create role'"
      description="Staff need room viewing and the relevant action permissions. Choose list permissions to make management screens available."
      wide
      @close="!busy && (editing = false)"
    >
      <p v-if="error" class="form-error" role="alert">{{ error }}</p>
      <form class="form" novalidate @submit.prevent="save">
        <label>Role name<input v-model="state.name" maxlength="60" required /><small v-if="nameError" class="form-error">{{ nameError }}</small></label>
        <fieldset v-for="group in groups" :key="group" class="bare stack perm-group">
          <legend><b>{{ groupLabels[group] }}</b></legend>
          <p v-if="group === 'players'" class="fine">Player management applies to all players. Blocking and ending sessions also require the player viewing permission.</p>
          <label v-for="permission in ALL_PERMISSIONS.filter((value) => value.startsWith(group + '.'))" :key="permission" class="check">
            <input type="checkbox" :disabled="!allowed(permission)" :checked="state.permissions.includes(permission)" @change="(e) => (state.permissions = (e.target as HTMLInputElement).checked ? [...state.permissions, permission] : state.permissions.filter((value) => value !== permission))" />
            <span>{{ PERMISSIONS[permission] }} <small class="muted">{{ permission }}</small></span>
          </label>
        </fieldset>
        <div class="admin-modal-actions">
          <button type="button" class="btn btn-ghost" :disabled="busy" @click="editing = false">Cancel</button>
          <button type="submit" class="btn btn-gold" :disabled="busy">Save role</button>
        </div>
      </form>
    </AdminModal>

    <AdminModal v-if="deleting" title="Delete role?" :description="deleting.name" @close="!busy && (deleting = null)">
      <p class="muted">Only roles without assigned staff can be deleted.</p>
      <p v-if="error" class="form-error" role="alert">{{ error }}</p>
      <template #actions>
        <button type="button" class="btn btn-ghost" :disabled="busy" @click="deleting = null">Cancel</button>
        <button type="button" class="btn btn-danger" :disabled="busy" @click="remove">Confirm deletion</button>
      </template>
    </AdminModal>
  </div>
</template>
