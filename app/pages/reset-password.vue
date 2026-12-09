<script setup lang="ts">
import type { User } from "#shared/types/game";
import {
  PASSWORD_REQUIREMENTS,
  PASSWORD_PERSONAL_INFORMATION_ERROR,
  registrationPasswordError,
} from "#shared/utils/registration";

definePageMeta({ layout: "auth" });
useHead({ title: "Choose a new password · Kara Krus" });
const route = useRoute();
const api = useApi("player");
const { user } = useAccount("player");
const password = ref("");
const confirm = ref("");
const showPassword = ref(false);
const busy = ref(false);
const error = ref("");
const { data: recovery } = await useAsyncData("password-recovery", async () => {
  try {
    return await api("/reset-password");
  } catch {
    return null;
  }
});

async function generatePassword() {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    const result = await api<{ password: string }>("/reset-password/generate", {
      method: "POST",
    });
    password.value = confirm.value = result.password;
    showPassword.value = true;
  } catch (problem) {
    error.value = errorMessage(problem);
  } finally {
    busy.value = false;
  }
}

async function submit() {
  if (busy.value) return;
  error.value = "";
  // Personal-information checks use the stored account details on the server.
  const problem = registrationPasswordError({
    password: password.value,
    firstName: "",
    lastName: "",
    birthdate: "",
  });
  if (problem) {
    error.value = problem;
    return;
  }
  if (password.value !== confirm.value) {
    error.value = "The new passwords don’t match.";
    return;
  }
  busy.value = true;
  try {
    user.value = (
      await api<{ user: User }>("/reset-password", {
        method: "POST",
        body: { password: password.value },
      })
    ).user;
    password.value = confirm.value = "";
    await navigateTo(safeRedirect(route.query.redirect));
  } catch (problem) {
    error.value = errorMessage(problem);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <AuthShell
    eyebrow="SECURE YOUR ACCOUNT"
    title="Choose a new password."
    :subtitle="
      recovery
        ? 'Your temporary password has been accepted. Change it before continuing.'
        : 'Start password recovery again from the sign-in page.'
    "
    variant="player"
    pitch="login"
  >
    <template v-if="recovery">
      <p class="muted">
        {{ PASSWORD_REQUIREMENTS }} {{ PASSWORD_PERSONAL_INFORMATION_ERROR }}
      </p>
      <p v-if="error" class="form-error" role="alert">{{ error }}</p>
      <form class="form" novalidate @submit.prevent="submit">
        <label for="reset-new-password">
          <span class="label-row">
            New password
            <button
              type="button"
              class="text-btn"
              :disabled="busy"
              @click="generatePassword"
            >
              Generate strong password
            </button>
          </span>
          <span class="pw">
            <input
              id="reset-new-password"
              v-model="password"
              aria-label="New password"
              :type="showPassword ? 'text' : 'password'"
              autocomplete="new-password"
              minlength="10"
              maxlength="200"
              required
            />
            <button
              type="button"
              class="icon-btn"
              :aria-label="showPassword ? 'Hide password' : 'Show password'"
              @click="showPassword = !showPassword"
            >
              <svg
                viewBox="0 0 24 24"
                width="18"
                height="18"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
                <circle cx="12" cy="12" r="3" />
                <path v-if="showPassword" d="m3 3 18 18" />
              </svg>
            </button>
          </span>
        </label>
        <label>
          Confirm new password
          <input
            v-model="confirm"
            :type="showPassword ? 'text' : 'password'"
            autocomplete="new-password"
            minlength="10"
            maxlength="200"
            required
          />
        </label>
        <button type="submit" class="btn btn-gold wide" :disabled="busy">
          {{ busy ? "Please wait…" : "Save password & continue" }}
        </button>
      </form>
    </template>
    <p v-else class="form-error" role="alert">
      Password recovery expired or unavailable.
    </p>
  </AuthShell>
</template>
