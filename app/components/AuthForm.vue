<script setup lang="ts">
import { staffHome } from "#shared/utils/permissions";
import type {
  ActiveSession,
  ApiError,
  Config,
  LoginResult,
  User,
} from "#shared/types/game";
import {
  generateRegistrationPassword,
  latestRegistrationBirthdate,
  registrationBirthdateError,
  registrationPasswordError,
  PASSWORD_REQUIREMENTS,
  PASSWORD_PERSONAL_INFORMATION_ERROR,
} from "#shared/utils/registration";

const props = withDefaults(
  defineProps<{ admin?: boolean; register?: boolean }>(),
  { admin: false, register: false },
);
const route = useRoute();
const api = useApi(props.admin ? "admin" : "player");
const { user } = useAccount(props.admin ? "admin" : "player");
const { data: config } = await useAsyncData("auth-config", () =>
  api<Config>("/config"),
);

const state = reactive({
  firstName: "",
  lastName: "",
  birthdate: "",
  email: "",
  password: "",
  code: "",
  adult: false,
});
const showPassword = ref(false);
const signInMethod = ref<"password" | "pin">("password");
const verificationPurpose = ref<"verify" | "login">("verify");
const resendSeconds = ref(0);
let resendUntil = 0;
function startCooldown() {
  resendUntil = Date.now() + 60_000;
  resendSeconds.value = 60;
}
function changeMethod(method: "password" | "pin") {
  if (signInMethod.value === method) return;
  signInMethod.value = method;
  editEmail();
}
function editEmail() {
  verify.value = false;
  state.password = "";
  state.code = "";
  conflict.value = null;
  error.value = message.value = "";
  for (const key of Object.keys(fieldErrors)) delete fieldErrors[key];
}
const rememberMe = ref(false);
const savedLoginKey = props.admin
  ? "kk-saved-login:admin"
  : "kk-saved-login:player";
function saveLoginIdentifier(identifier: string | null) {
  try {
    if (identifier) localStorage.setItem(savedLoginKey, identifier);
    else localStorage.removeItem(savedLoginKey);
  } catch {
    // Saving an account name is optional when browser storage is unavailable.
  }
}
const verify = ref(false),
  error = ref(""),
  message = ref(""),
  busy = ref(false);
const fieldErrors = reactive<Record<string, string>>({});
const conflict = ref<ActiveSession | null>(null);
watch(
  () => [state.email, state.password, signInMethod.value],
  () => {
    conflict.value = null;
    state.code = "";
  },
);

const latestBirthdate = useState("registration-birthdate-cutoff", () =>
  latestRegistrationBirthdate(),
);
onMounted(() => {
  const cooldownTimer = setInterval(() => {
    resendSeconds.value = Math.max(
      0,
      Math.ceil((resendUntil - Date.now()) / 1000),
    );
  }, 1000);
  onBeforeUnmount(() => clearInterval(cooldownTimer));
  if (!props.register) {
    try {
      const saved = localStorage.getItem(savedLoginKey);
      if (saved) {
        if (emailPattern.test(saved)) {
          if (!state.email) state.email = saved;
          rememberMe.value = true;
        } else saveLoginIdentifier(null);
      }
    } catch {
      // Sign-in still works when browser storage is unavailable.
    }
    return;
  }
  const refreshCutoff = () => {
    latestBirthdate.value = latestRegistrationBirthdate();
  };
  refreshCutoff();
  const timer = setInterval(refreshCutoff, 60_000);
  document.addEventListener("visibilitychange", refreshCutoff);
  onBeforeUnmount(() => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", refreshCutoff);
  });
});

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
function validate() {
  for (const key of Object.keys(fieldErrors)) delete fieldErrors[key];
  const need = (name: keyof typeof state) => {
    if (!state[name]) fieldErrors[name] = "This field is required.";
  };
  if (verify.value) {
    if (!/^\d{6}$/.test(state.code))
      fieldErrors.code = "Enter the 6-digit code.";
    return !Object.keys(fieldErrors).length;
  }
  need("email");
  if (state.email && !emailPattern.test(state.email.trim()))
    fieldErrors.email = "Enter a valid email address.";
  if (props.register || props.admin || signInMethod.value === "password")
    need("password");
  if (props.register) {
    for (const field of [
      "firstName",
      "lastName",
      "birthdate",
      "email",
    ] as const)
      need(field);
    latestBirthdate.value = latestRegistrationBirthdate();
    if (state.birthdate) {
      const birthdateError = registrationBirthdateError(state.birthdate);
      if (birthdateError) fieldErrors.birthdate = birthdateError;
    }
    if (state.password) {
      const passwordError = registrationPasswordError(state);
      if (passwordError) fieldErrors.password = passwordError;
    }
    if (!state.adult) fieldErrors.adult = "Please confirm you are 18 or older.";
  }
  return !Object.keys(fieldErrors).length;
}

function generatePassword() {
  error.value = "";
  try {
    state.password = generateRegistrationPassword(state);
    showPassword.value = true;
    delete fieldErrors.password;
  } catch (problem) {
    error.value = errorMessage(problem);
  }
}

async function submit(replaceSessionId?: string) {
  if (busy.value || !validate()) return;
  busy.value = true;
  error.value = "";
  message.value = "";
  try {
    if (verify.value) {
      user.value = (
        await api<{ user: User }>(
          verificationPurpose.value === "login"
            ? "/login-otp/verify"
            : "/verify",
          {
            method: "POST",
            body: {
              email: state.email.trim(),
              code: state.code,
              ...(verificationPurpose.value === "login"
                ? { rememberMe: rememberMe.value, replaceSessionId }
                : {}),
            },
          },
        )
      ).user;
      if (verificationPurpose.value === "login")
        saveLoginIdentifier(
          rememberMe.value ? state.email.trim().toLowerCase() : null,
        );
      state.code = "";
      await navigateTo(safeRedirect(route.query.redirect));
    } else if (props.register) {
      await api("/register", {
        method: "POST",
        body: {
          firstName: state.firstName,
          lastName: state.lastName,
          birthdate: state.birthdate,
          email: state.email,
          password: state.password,
        },
      });
      verificationPurpose.value = "verify";
      verify.value = true;
      state.password = "";
      startCooldown();
    } else if (!props.admin && signInMethod.value === "pin") {
      await api("/login-otp/request", {
        method: "POST",
        body: { email: state.email.trim() },
      });
      verificationPurpose.value = "login";
      verify.value = true;
      state.code = "";
      message.value =
        "A PIN has been sent to your email. Check your inbox and spam folder.";
      startCooldown();
    } else {
      const identifier = state.email.trim().toLowerCase();
      const remember = rememberMe.value;
      const result = await api<LoginResult>("/login", {
        method: "POST",
        body: {
          email: identifier,
          password: state.password,
          replaceSessionId,
          rememberMe: remember,
        },
      });
      if ("needsPasswordChange" in result) {
        state.password = "";
        user.value = null;
        await navigateTo({ path: "/reset-password", query: route.query });
        return;
      }
      user.value = result.user;
      saveLoginIdentifier(remember ? identifier : null);
      await navigateTo(
        props.admin
          ? staffHome(user.value)
          : safeRedirect(route.query.redirect),
      );
    }
  } catch (problem) {
    error.value = errorMessage(problem);
    const details = problem as ApiError;
    conflict.value = details.sessionConflict ?? null;
    if (
      problem &&
      typeof problem === "object" &&
      "needsVerification" in problem &&
      problem.needsVerification &&
      !props.admin
    ) {
      verificationPurpose.value = "verify";
      verify.value = true;
      state.password = "";
    }
  } finally {
    busy.value = false;
  }
}

async function resend() {
  if (busy.value || resendSeconds.value) return;
  busy.value = true;
  error.value = message.value = "";
  try {
    await api(
      verificationPurpose.value === "login"
        ? "/login-otp/request"
        : "/resend-otp",
      {
        method: "POST",
        body: { email: state.email.trim() },
      },
    );
    state.code = "";
    conflict.value = null;
    startCooldown();
    message.value = "A new code has been requested. Check your inbox.";
  } catch (problem) {
    error.value = errorMessage(problem);
  } finally {
    busy.value = false;
  }
}

const eyebrow = computed(() =>
  props.admin ? "ADMIN CONSOLE" : "WELCOME TO THE CLUB",
);
const title = computed(() =>
  verify.value
    ? "Check your inbox."
    : props.register
      ? "Make your first call."
      : "Good to see you.",
);
const subtitle = computed(() =>
  verify.value
    ? `Enter the 6-digit ${verificationPurpose.value === "login" ? "PIN" : "code"} sent to ${state.email.trim()}.`
    : props.register
      ? "Create your account. Your seat is waiting."
      : props.admin
        ? "Sign in to manage your rooms and rounds."
        : "Sign in to take a seat at the table.",
);
const lastActive = (session: ActiveSession) =>
  session.last_seen
    ? new Date(session.last_seen).toLocaleString("en-PH", {
        timeZone: "Asia/Manila",
      })
    : "Unknown";
useHead({
  title: () =>
    `${props.admin ? "Admin sign in" : props.register ? "Join the club" : "Sign in"} · Kara Krus`,
});
</script>

<template>
  <AuthShell
    :eyebrow="eyebrow"
    :title="title"
    :subtitle="subtitle"
    :variant="admin ? 'admin' : 'player'"
    :pitch="register ? 'register' : 'login'"
  >
    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    <p v-if="message" class="form-ok" role="status">{{ message }}</p>

    <section
      v-if="conflict"
      class="session-conflict"
      aria-label="Existing session"
    >
      <p>
        This account has an active session on
        {{ conflict.device || "an unknown device" }}.
      </p>
      <p class="muted">
        Location: {{ conflict.location || "Unknown"
        }}<span
          v-if="conflict.location && conflict.location !== 'Local network'"
        >
          (approximate)</span
        >
      </p>
      <p class="muted">Last active: {{ lastActive(conflict) }}</p>
      <div class="profile-actions">
        <button
          type="button"
          class="btn btn-gold"
          :disabled="busy"
          @click="submit(conflict!.id)"
        >
          End previous session and sign in
        </button>
        <button
          type="button"
          class="btn btn-ghost"
          :disabled="busy"
          @click="
            conflict = null;
            error = '';
          "
        >
          Cancel
        </button>
      </div>
    </section>

    <form class="form" novalidate @submit.prevent="submit()">
      <template v-if="verify">
        <AuthPinInput
          v-model="state.code"
          :error="fieldErrors.code"
          :disabled="busy"
          @update:model-value="
            delete fieldErrors.code;
            conflict = null;
          "
        />
      </template>
      <template v-else>
        <template v-if="register">
          <div class="row">
            <label>
              First name
              <input
                v-model="state.firstName"
                autocomplete="given-name"
                maxlength="80"
                required
              />
              <small v-if="fieldErrors.firstName" class="form-error">{{
                fieldErrors.firstName
              }}</small>
            </label>
            <label>
              Last name
              <input
                v-model="state.lastName"
                autocomplete="family-name"
                maxlength="80"
                required
              />
              <small v-if="fieldErrors.lastName" class="form-error">{{
                fieldErrors.lastName
              }}</small>
            </label>
          </div>
          <label>
            Birthdate · 18 years or older
            <input
              v-model="state.birthdate"
              type="date"
              min="1900-01-01"
              :max="latestBirthdate"
              required
            />
            <small v-if="fieldErrors.birthdate" class="form-error">{{
              fieldErrors.birthdate
            }}</small>
          </label>
        </template>

        <label>
          Email address
          <input
            v-model="state.email"
            type="email"
            placeholder="you@example.com"
            :autocomplete="register ? 'email' : 'username'"
            maxlength="200"
            :disabled="busy"
            required
          />
          <small v-if="fieldErrors.email" class="form-error">{{
            fieldErrors.email
          }}</small>
        </label>

        <label v-if="register || admin || signInMethod === 'password'">
          <span class="label-row">
            Password
            <button
              v-if="register"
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
              v-model="state.password"
              aria-label="Password"
              :type="showPassword ? 'text' : 'password'"
              :placeholder="
                register ? 'At least 10 characters' : 'Your password'
              "
              :autocomplete="register ? 'new-password' : 'current-password'"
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
          <small v-if="register && !fieldErrors.password" class="fine-print">
            {{ PASSWORD_REQUIREMENTS }}
            {{ PASSWORD_PERSONAL_INFORMATION_ERROR }}
          </small>
          <small v-if="fieldErrors.password" class="form-error">{{
            fieldErrors.password
          }}</small>
        </label>

        <template v-if="!register">
          <label class="check">
            <input
              v-model="rememberMe"
              type="checkbox"
              :disabled="busy"
              aria-describedby="save-login-help"
              @change="!rememberMe && saveLoginIdentifier(null)"
            />
            <span>Save login info</span>
          </label>
          <small id="save-login-help" class="fine-print">
            Remember your account and stay signed in for 30 days.
          </small>
        </template>

        <label v-if="register" class="check">
          <input v-model="state.adult" type="checkbox" required />
          <span>I am 18 or older. <span class="req">*</span></span>
        </label>
        <small v-if="fieldErrors.adult" class="form-error">{{
          fieldErrors.adult
        }}</small>
      </template>

      <button type="submit" class="btn btn-gold wide" :disabled="busy">
        {{
          busy
            ? "Please wait…"
            : verify
              ? verificationPurpose === "login"
                ? "Sign in"
                : "Verify & enter"
              : register
                ? "Create account"
                : !admin && signInMethod === "pin"
                  ? "Send PIN"
                  : "Sign in"
        }}
      </button>
    </form>

    <template v-if="verify">
      <button
        type="button"
        class="text-btn center"
        :disabled="busy || resendSeconds > 0"
        @click="resend"
      >
        {{
          resendSeconds > 0
            ? `Resend in ${resendSeconds}s`
            : verificationPurpose === "login"
              ? "Resend PIN"
              : "Resend verification code"
        }}
      </button>
      <button
        type="button"
        class="text-btn center"
        :disabled="busy"
        @click="editEmail"
      >
        Change email or sign-in method
      </button>
      <p v-if="!config?.emailConfigured" class="fine center">
        Development email: find the verification code in the server terminal.
        SMTP is not configured.
      </p>
    </template>
    <template v-else>
      <button
        v-if="!admin && !register"
        type="button"
        class="text-btn center"
        :disabled="busy"
        @click="changeMethod(signInMethod === 'password' ? 'pin' : 'password')"
      >
        {{
          signInMethod === "password"
            ? "Sign in with a one-time PIN"
            : "Sign in with a password"
        }}
      </button>
      <p v-if="!admin && !register" class="center">
        <NuxtLink :to="{ path: '/forgot-password', query: route.query }"
          >Forgot password?</NuxtLink
        >
      </p>
      <p v-if="!admin" class="muted center auth-switch">
        {{ register ? "Already a member?" : "New around here?" }}
        <NuxtLink
          :to="{ path: register ? '/login' : '/register', query: route.query }"
          >{{ register ? "Sign in" : "Join the club" }}</NuxtLink
        >
      </p>
      <!-- <aside v-if="config?.demo && !register" class="dev-account">
        <small>DEVELOPMENT ACCOUNT</small>
        <code>{{
          admin
            ? "admin@local.invalid / MidnightAdmin123!"
            : "player@local.invalid / MidnightPlayer123!"
        }}</code>
      </aside> -->
    </template>
    <p class="fine center">Secure sign-in</p>
  </AuthShell>
</template>
