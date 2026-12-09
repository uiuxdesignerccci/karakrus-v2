<script setup lang="ts">
import {
  staffPasswordError,
  generateStaffPassword,
} from "#shared/utils/staffPassword";
import { PASSWORD_REQUIREMENTS } from "#shared/utils/registration";
import type { Settings } from "#shared/types/game";
import { coinUnits } from "#shared/utils/coins";
definePageMeta({ layout: "admin", middleware: "admin" });
const api = useApi("admin");
const { user, allowed } = usePermissions();
const { data: settings } = await useAsyncData("admin-settings", () =>
  allowed("settings.view")
    ? api<Settings>("/admin/settings")
    : Promise.resolve(null),
);
const announcement = reactive({
  announcement: settings.value?.announcement || "",
});
const sessionVersion = ref(0);
const startingCoins = ref(
  String((settings.value?.startingBalance ?? 100000) / 100),
);
const startingError = ref("");
const password = reactive({ currentPassword: "", password: "" });
const error = ref(""),
  message = ref(""),
  busy = ref(false);
const fieldErrors = reactive({ announcement: "", currentPassword: "", password: "" });

function validateAnnouncement() {
  fieldErrors.announcement =
    announcement.announcement.length > 240 ? "Use at most 240 characters." : "";
  return !fieldErrors.announcement;
}
function validatePassword() {
  fieldErrors.currentPassword = password.currentPassword
    ? ""
    : "Enter your current password.";
  fieldErrors.password =
    staffPasswordError({
      firstName: user.value!.firstName,
      lastName: user.value!.lastName,
      password: password.password,
    }) || "";
  return !fieldErrors.currentPassword && !fieldErrors.password;
}
async function save(changePassword = false) {
  if (changePassword ? !validatePassword() : !validateAnnouncement()) return;
  busy.value = true;
  error.value = "";
  message.value = "";
  try {
    await api(changePassword ? "/password" : "/admin/settings", {
      method: changePassword ? "POST" : "PUT",
      body: changePassword ? password : announcement,
    });
    message.value = changePassword
      ? "Password updated. Other sessions have been signed out."
      : "Announcement updated across the player portal.";
    if (changePassword) {
      sessionVersion.value++;
      password.currentPassword = "";
      password.password = "";
    }
  } catch (problem) {
    error.value = errorMessage(problem);
  } finally {
    busy.value = false;
  }
}
function generate() {
  try {
    password.password = generateStaffPassword(user.value!);
  } catch (problem) {
    error.value = errorMessage(problem);
  }
}
async function saveStartingCoins() {
  const startingBalance = coinUnits(startingCoins.value);
  startingError.value =
    startingBalance === null
      ? "Enter zero or more coins with at most two decimal places."
      : "";
  if (startingBalance === null || busy.value) return;
  busy.value = true;
  error.value = "";
  message.value = "";
  try {
    await api("/admin/settings", { method: "PUT", body: { startingBalance } });
    message.value = "Starting coins updated for future registrations.";
  } catch (problem) {
    error.value = errorMessage(problem);
  } finally {
    busy.value = false;
  }
}
useHead({ title: "Settings · Kara Krus Admin" });
</script>

<template>
  <div>
    <header class="room-head">
      <div>
        <p class="eyebrow">THE DETAILS THAT MATTER</p>
        <h1 class="page-title">Keep things running smoothly.</h1>
        <p class="muted">Manage your club announcement and account security.</p>
      </div>
    </header>

    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    <p v-if="message" class="admin-flash" role="status">{{ message }}</p>

    <SessionList :key="sessionVersion" portal="admin" />

    <div class="settings-grid">
      <section v-if="allowed('settings.view')" class="card settings-card">
        <h3>New player starting coins</h3>
        <p class="muted">
          Applied to future registrations. Existing player balances stay the
          same.
        </p>
        <form class="form" novalidate @submit.prevent="saveStartingCoins">
          <label>
            Starting coins
            <input
              v-model="startingCoins"
              aria-label="Starting coins"
              class="search"
              type="text"
              inputmode="decimal"
              :disabled="!allowed('settings.update') || busy"
              :aria-invalid="!!startingError"
            />
            <small v-if="startingError" class="form-error">{{
              startingError
            }}</small>
          </label>
          <button
            v-if="allowed('settings.update')"
            type="submit"
            class="btn btn-gold"
            :disabled="busy"
          >
            Save starting coins
          </button>
        </form>
      </section>
      <section v-if="allowed('settings.view')" class="card settings-card">
        <h3>Club announcement</h3>
        <p class="muted">A short message displayed at the top of the player portal.</p>
        <form class="form" novalidate @submit.prevent="save(false)">
          <label>
            Announcement
            <textarea
              v-model="announcement.announcement"
              class="search"
              name="announcement"
              maxlength="240"
              rows="4"
              :disabled="!allowed('settings.update')"
              placeholder="Tonight’s tables are ready. Take a seat."
            />
            <small v-if="fieldErrors.announcement" class="form-error">{{ fieldErrors.announcement }}</small>
          </label>
          <button v-if="allowed('settings.update')" type="submit" class="btn btn-gold" :disabled="busy">Save announcement</button>
        </form>
      </section>

      <section class="card settings-card">
        <h3>Account security</h3>
        <p class="muted">Choose a strong password unique to this account.</p>
        <form class="form" novalidate @submit.prevent="save(true)">
          <label>
            Current password
            <AuthPasswordInput v-model="password.currentPassword" name="currentPassword" autocomplete="current-password" required />
            <small v-if="fieldErrors.currentPassword" class="form-error">{{ fieldErrors.currentPassword }}</small>
          </label>
          <label>
            <span class="label-row">New password <button type="button" class="text-btn" @click="generate">Generate strong password</button></span>
            <AuthPasswordInput v-model="password.password" name="password" autocomplete="new-password" minlength="10" maxlength="200" required />
            <small class="fine-print">{{ PASSWORD_REQUIREMENTS }}</small>
            <small v-if="fieldErrors.password" class="form-error">{{ fieldErrors.password }}</small>
          </label>
          <button type="submit" class="btn btn-ghost" :disabled="busy">Update password</button>
        </form>
      </section>

      <section v-if="allowed('settings.view')" class="card settings-card">
        <h3>Game configuration</h3>
        <dl class="config">
          <dt class="muted">Coins per round</dt><dd>3 coins · majority face wins</dd>
          <dt class="muted">Winning pool return</dt><dd>95% · 5% platform fee</dd>
          <dt class="muted">Currency</dt><dd>Coins</dd>
          <dt class="muted">Email delivery</dt><dd>{{ settings?.emailConfigured ? "SMTP configured" : "Development terminal only" }}</dd>
        </dl>
        <p class="fine">Countdown, coin limits, and host video are configured in each room. SMTP credentials belong in server environment variables.</p>
      </section>
    </div>
  </div>
</template>
