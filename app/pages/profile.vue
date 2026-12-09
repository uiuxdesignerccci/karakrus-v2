<script setup lang="ts">
import { PASSWORD_REQUIREMENTS, PASSWORD_PERSONAL_INFORMATION_ERROR } from "#shared/utils/registration";

const { user, ready, logout } = useAccount("player");
const api = useApi("player");

const initials = computed(
  () =>
    `${user.value?.firstName?.[0] ?? ""}${user.value?.lastName?.[0] ?? ""}`.toUpperCase() ||
    "?",
);

const pw = reactive({ current: "", next: "", confirm: "" });
const pwMsg = ref<{ ok: boolean; text: string } | null>(null);
const savingPw = ref(false);

async function updatePassword() {
  pwMsg.value = null;
  if (pw.next !== pw.confirm) {
    pwMsg.value = { ok: false, text: "The new passwords don’t match." };
    return;
  }
  savingPw.value = true;
  try {
    await api("/password", {
      method: "POST",
      body: { currentPassword: pw.current, password: pw.next },
    });
    Object.assign(pw, { current: "", next: "", confirm: "" });
    pwMsg.value = {
      ok: true,
      text: "Password updated. Other devices have been signed out.",
    };
  } catch (e) {
    pwMsg.value = { ok: false, text: errorMessage(e) };
  } finally {
    savingPw.value = false;
  }
}

async function signOut() {
  try {
    await logout();
  } catch (e) {
    pwMsg.value = { ok: false, text: errorMessage(e) };
  }
}

useHead({ title: "Profile · Kara Krus" });
</script>

<template>
  <div v-if="user" class="page profile-page">
    <section class="profile-hero">
      <div class="profile-id">
        <span class="profile-avatar" aria-hidden="true">{{ initials }}</span>
        <div>
          <p class="eyebrow">YOUR PROFILE</p>
          <h1>{{ user.firstName }} {{ user.lastName }}</h1>
          <p class="profile-handle"><span class="tag">Player</span></p>
        </div>
      </div>
      <div class="profile-balance">
        <small>Balance</small>
        <b>{{ formatCredits(user.balance) }} <span>coins</span></b>
        <NuxtLink to="/buy-credits" class="btn btn-ghost">Buy credits</NuxtLink>
        <NuxtLink to="/lobby" class="btn btn-gold">Find a table</NuxtLink>
      </div>
    </section>

    <div class="profile-grid">
      <section class="card profile-card">
        <h3>Personal details</h3>
        <p class="muted">How you appear at the tables and how we reach you.</p>
        <div class="form">
          <div class="row">
            <label>First name<input :value="user.firstName" disabled /></label>
            <label>Last name<input :value="user.lastName" disabled /></label>
          </div>
          <label>Email<input :value="user.email" disabled /></label>
          <p class="fine">Account details are set at registration and can’t be changed here.</p>
        </div>
        <div class="profile-actions">
          <NuxtLink to="/buy-credits/history" class="btn btn-ghost">Payment history</NuxtLink>
          <NuxtLink to="/sessions" class="btn btn-ghost">Manage sessions</NuxtLink>
          <NuxtLink to="/invitations" class="btn btn-ghost">VIP invitations</NuxtLink>
        </div>
      </section>

      <section class="card profile-card">
        <h3>Password</h3>
        <p class="muted">{{ PASSWORD_REQUIREMENTS }} {{ PASSWORD_PERSONAL_INFORMATION_ERROR }}</p>
        <form class="form" @submit.prevent="updatePassword">
          <label>Current password<input v-model="pw.current" type="password" autocomplete="current-password" maxlength="200" required /></label>
          <label>New password<input v-model="pw.next" type="password" autocomplete="new-password" minlength="10" maxlength="200" required /></label>
          <label>Confirm new password<input v-model="pw.confirm" type="password" autocomplete="new-password" minlength="10" maxlength="200" required /></label>
          <div class="profile-actions">
            <button type="submit" class="btn btn-gold" :disabled="savingPw">{{ savingPw ? "Updating…" : "Update password" }}</button>
          </div>
          <p v-if="pwMsg" :class="pwMsg.ok ? 'form-ok' : 'form-error'" role="status">{{ pwMsg.text }}</p>
        </form>
      </section>
    </div>

    <div class="profile-foot">
      <button type="button" class="btn btn-ghost danger" @click="signOut">Sign out</button>
    </div>
  </div>
  <div v-else class="page">
    <p v-if="ready" class="muted">
      Please <NuxtLink :to="{ path: '/login', query: { redirect: '/profile' } }">sign in</NuxtLink> to view your profile.
    </p>
    <Loading v-else />
  </div>
</template>
