<script setup lang="ts">
const value = defineModel<string>({ default: "" });
const visible = ref(false);
defineOptions({ inheritAttrs: false });
</script>

<template>
  <span class="pw">
    <input
      v-bind="$attrs"
      v-model="value"
      :type="visible ? 'text' : 'password'"
    />
    <button
      type="button"
      class="icon-btn"
      :aria-label="visible ? 'Hide password' : 'Show password'"
      @click="visible = !visible"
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
        <path v-if="visible" d="m3 3 18 18" />
      </svg>
    </button>
  </span>
</template>
