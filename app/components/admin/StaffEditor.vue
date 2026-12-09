<script setup lang="ts">
import type { Room, StaffRole, StaffUser } from "#shared/types/game";
import { can } from "#shared/utils/permissions";
import { PASSWORD_REQUIREMENTS } from "#shared/utils/registration";
import {
  generateStaffPassword,
  staffPasswordError,
} from "#shared/utils/staffPassword";
const props = defineProps<{
  mode: "create" | "profile" | "role" | "rooms" | "password" | "status";
  target?: StaffUser;
}>();
const emit = defineEmits<{ close: []; saved: [] }>();
const api = useApi("admin");
const { user, allowed } = usePermissions();
const state = reactive({
  firstName: props.target?.firstName || "",
  lastName: props.target?.lastName || "",
  email: props.target?.email || "",
  password: "",
  roleId: props.target?.staffRole?.id as number | undefined,
  roomIds:
    props.target?.roomIds.filter(
      (id) => user.value?.isSuperAdmin || user.value?.roomIds?.includes(id),
    ) || [],
});
const titles = {
  create: "Create staff account",
  profile: "Edit staff account",
  role: "Change staff role",
  rooms: "Assign rooms",
  password: "Reset staff password",
  status: props.target?.active
    ? "Deactivate staff account?"
    : "Reactivate staff account?",
};
const busy = ref(false),
  error = ref("");
const roleResult = await useAsyncData(`staff-editor-roles:${props.mode}`, () =>
  props.mode === "create" || props.mode === "role"
    ? api<{ roles: StaffRole[] }>("/admin/staff/options")
    : Promise.resolve(null),
);
const roomResult = await useAsyncData(`staff-editor-rooms:${props.mode}`, () =>
  (props.mode === "rooms" || props.mode === "create") &&
  allowed("staff.assign_rooms") &&
  allowed("rooms.view")
    ? api<{ rooms: Room[] }>("/rooms")
    : Promise.resolve(null),
);
const roleOptions = computed(() =>
  (roleResult.data.value?.roles || [])
    .filter((role) =>
      role.permissions.every((permission) => can(user.value, permission)),
    )
    .map((role) => ({ label: role.name, value: role.id })),
);
const fieldErrors = reactive<Record<string, string>>({});
function validate() {
  for (const key of Object.keys(fieldErrors)) delete fieldErrors[key];
  if (props.mode === 'create' || props.mode === 'profile') {
    for (const name of ['firstName', 'lastName', 'email'] as const)
      if (!state[name].trim()) fieldErrors[name] = 'This field is required.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(state.email.trim()))
      fieldErrors.email = 'Enter a valid email address.';
  }
  if ((props.mode === 'create' || props.mode === 'role') && !state.roleId)
    fieldErrors.roleId = 'Choose a role.';
  if (props.mode === 'create' || props.mode === 'password') {
    const problem = staffPasswordError(state);
    if (problem) fieldErrors.password = problem;
  }
  return !Object.keys(fieldErrors).length;
}
function generate() {
  try {
    state.password = generateStaffPassword(state);
    error.value = "";
  } catch (problem) {
    error.value = errorMessage(problem);
  }
}
async function save() {
  if (!validate()) return;
  busy.value = true;
  error.value = "";
  try {
    const body =
      props.mode === "create"
        ? {
            ...state,
            roomIds: allowed("staff.assign_rooms") ? state.roomIds : [],
          }
        : props.mode === "profile"
          ? {
              firstName: state.firstName,
              lastName: state.lastName,
              email: state.email,
            }
          : props.mode === "role"
            ? { roleId: state.roleId }
            : props.mode === "rooms"
              ? { roomIds: state.roomIds }
              : props.mode === "password"
                ? { password: state.password }
                : { active: !props.target!.active };
    await api(
      props.mode === "create"
        ? "/admin/staff"
        : `/admin/staff/${props.target!.id}/${props.mode}`,
      { method: props.mode === "create" ? "POST" : "PUT", body },
    );
    state.password = "";
    emit("saved");
  } catch (problem) {
    error.value = errorMessage(problem);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <AdminModal
    :title="titles[mode]"
    :description="target ? `${target.firstName} ${target.lastName} · ${target.email}` : 'Use email and password to sign in to the staff portal.'"
    @close="!busy && emit('close')"
  >
    <p v-if="error || roleResult.error.value || roomResult.error.value" class="form-error" role="alert">
      {{ error || errorMessage(roleResult.error.value || roomResult.error.value) }}
    </p>
    <form class="form" novalidate @submit.prevent="save">
      <template v-if="mode === 'create' || mode === 'profile'">
        <div class="row">
          <label>First name<input v-model="state.firstName" autocomplete="given-name" maxlength="200" required /><small v-if="fieldErrors.firstName" class="form-error">{{ fieldErrors.firstName }}</small></label>
          <label>Last name<input v-model="state.lastName" autocomplete="family-name" maxlength="200" required /><small v-if="fieldErrors.lastName" class="form-error">{{ fieldErrors.lastName }}</small></label>
        </div>
        <label>Email address<input v-model="state.email" type="email" autocomplete="off" maxlength="200" required /><small v-if="fieldErrors.email" class="form-error">{{ fieldErrors.email }}</small></label>
      </template>

      <label v-if="mode === 'create' || mode === 'role'">
        Role
        <select v-model="state.roleId" aria-label="Role">
          <option :value="undefined" disabled>Choose a role</option>
          <option v-for="o in roleOptions" :key="o.value" :value="o.value">{{ o.label }}</option>
        </select>
        <small v-if="fieldErrors.roleId" class="form-error">{{ fieldErrors.roleId }}</small>
      </label>

      <label v-if="mode === 'create' || mode === 'password'">
        <span class="label-row">Password <button type="button" class="text-btn" @click="generate">Generate strong password</button></span>
        <AuthPasswordInput v-model="state.password" autocomplete="new-password" minlength="10" maxlength="200" required />
        <small class="fine-print">{{ PASSWORD_REQUIREMENTS }} Do not include the first or last name.</small>
        <small v-if="fieldErrors.password" class="form-error">{{ fieldErrors.password }}</small>
      </label>

      <fieldset v-if="mode === 'rooms' || (mode === 'create' && allowed('staff.assign_rooms'))" class="bare stack">
        <legend><b>Assigned rooms</b></legend>
        <p class="fine">Only selected rooms are accessible. Assignments outside your access remain unchanged.</p>
        <label v-for="room in roomResult.data.value?.rooms" :key="room.id" class="check">
          <input type="checkbox" :checked="state.roomIds.includes(room.id)" @change="(e) => (state.roomIds = (e.target as HTMLInputElement).checked ? [...state.roomIds, room.id] : state.roomIds.filter((id) => id !== room.id))" />
          <span>{{ room.name }}</span>
        </label>
        <p v-if="!roomResult.data.value?.rooms.length" class="muted">No rooms available to assign.</p>
      </fieldset>

      <p v-if="mode === 'status'" class="muted">
        {{ target?.active ? "This account will be signed out and unable to sign in until reactivated." : "This account can sign in again with its existing role and room assignments." }}
      </p>
      <p v-if="mode === 'password'" class="fine">Existing sessions will be signed out. Share the new password securely.</p>

      <div class="admin-modal-actions">
        <button type="button" class="btn btn-ghost" :disabled="busy" @click="emit('close')">Cancel</button>
        <button type="submit" class="btn" :class="mode === 'status' && target?.active ? 'btn-danger' : 'btn-gold'" :disabled="busy || !!roleResult.error.value || !!roomResult.error.value">
          {{ mode === "create" ? "Create account" : mode === "status" ? "Confirm" : "Save changes" }}
        </button>
      </div>
    </form>
  </AdminModal>
</template>
