<script setup lang="ts">
import type { Config } from "#shared/types/game";

definePageMeta({ layout: "auth" });
useHead({ title: "Forgot password · Kara Krus" });
const route = useRoute();
const api = useApi("player");
const { data: config } = await useAsyncData("auth-config", () =>
  api<Config>("/config"),
);
const email = ref("");
const busy = ref(false);
const sent = ref(false);
const error = ref("");

async function submit() {
  if (busy.value) return;
  error.value = "";
  if (
    email.value.length > 200 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim())
  ) {
    error.value = "Enter a valid email address.";
    return;
  }
  busy.value = true;
  try {
    await api("/forgot-password", {
      method: "POST",
      body: { email: email.value.trim() },
    });
    sent.value = true;
  } catch (problem) {
    error.value = errorMessage(problem);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <AuthShell
    eyebrow="ACCOUNT RECOVERY"
    title="Forgot your password?"
    subtitle="Enter your registered email and we’ll send a temporary password."
    variant="player"
    pitch="login"
  >
    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    <template v-if="sent">
      <p class="form-ok" role="status">
        If this email belongs to an active, verified player, a temporary
        password has been requested. Check your inbox and spam folder.
      </p>
      <p class="muted">
        Sign in with your email and temporary password in the email within 30
        minutes. You’ll need to choose a new secure password before continuing.
      </p>
      <p class="fine">
        If you requested another email recently, wait one minute before trying
        again.
      </p>
      <button type="button" class="text-btn" @click="sent = false">
        Request another temporary password
      </button>
      <p v-if="!config?.emailConfigured" class="fine">
        Development email: find the temporary password in the server terminal.
      </p>
    </template>
    <form v-else class="form" novalidate @submit.prevent="submit">
      <label>
        Registered email
        <input
          v-model="email"
          type="email"
          autocomplete="email"
          placeholder="you@example.com"
          maxlength="200"
          required
        />
      </label>
      <button type="submit" class="btn btn-gold wide" :disabled="busy">
        {{ busy ? "Sending…" : "Send temporary password" }}
      </button>
    </form>
    <p class="muted center auth-switch">
      <NuxtLink :to="{ path: '/login', query: route.query }"
        >Back to sign in</NuxtLink
      >
    </p>
  </AuthShell>
</template>
