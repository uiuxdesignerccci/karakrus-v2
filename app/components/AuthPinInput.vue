<script setup lang="ts">
const props = defineProps<{ error?: string; disabled?: boolean }>();
const model = defineModel<string>({ required: true });
const digits = ref(
  Array.from({ length: 6 }, (_, index) => model.value[index] || ""),
);
const inputs = ref<HTMLInputElement[]>([]);
const errorId = useId();

watch(model, (value) => {
  if (value !== digits.value.join(""))
    digits.value = Array.from({ length: 6 }, (_, index) => value[index] || "");
});
function focus(index: number) {
  inputs.value[index]?.focus();
  inputs.value[index]?.select();
}
function emitCode() {
  // Keep empty positions locally, so deleting a middle digit does not shift the rest.
  model.value = digits.value.join("");
}
function enter(value: string, index: number) {
  const numbers = value.replace(/\D/g, "").slice(0, 6);
  if (!numbers) {
    inputs.value[index]!.value = digits.value[index]!;
    return;
  }
  const start = numbers.length === 6 ? 0 : index;
  for (let offset = 0; offset < numbers.length && start + offset < 6; offset++)
    digits.value[start + offset] = numbers[offset]!;
  emitCode();
  // Restore the one-character DOM value after a multi-character paste/autofill.
  inputs.value[index]!.value = digits.value[index]!;
  focus(Math.min(start + numbers.length, 5));
}
function input(event: Event, index: number) {
  const value = (event.target as HTMLInputElement).value;
  if (!value) {
    digits.value[index] = "";
    emitCode();
  } else enter(value, index);
}
function keydown(event: KeyboardEvent, index: number) {
  if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
    event.preventDefault();
    focus(
      Math.max(0, Math.min(5, index + (event.key === "ArrowLeft" ? -1 : 1))),
    );
  } else if (event.key === "Backspace" || event.key === "Delete") {
    event.preventDefault();
    const target =
      event.key === "Backspace" && !digits.value[index]
        ? Math.max(0, index - 1)
        : index;
    digits.value[target] = "";
    emitCode();
    focus(target);
  }
}
function paste(event: ClipboardEvent, index: number) {
  event.preventDefault();
  enter(event.clipboardData?.getData("text") || "", index);
}
function focusNext() {
  const empty = digits.value.findIndex((value) => !value);
  focus(empty === -1 ? 5 : empty);
}
onMounted(() => {
  if (!props.disabled) focusNext();
});
watch(
  () => props.disabled,
  (disabled) => {
    if (!disabled) nextTick(focusNext);
  },
);
watch(
  () => props.error,
  (error) => {
    if (error) nextTick(focusNext);
  },
);
</script>

<template>
  <fieldset
    class="pin-input"
    :disabled="disabled"
    :aria-describedby="error ? errorId : undefined"
  >
    <legend>One-time PIN</legend>
    <div class="pin-boxes">
      <input
        v-for="(_, index) in digits"
        :key="index"
        :ref="
          (element) => {
            if (element) inputs[index] = element as HTMLInputElement;
          }
        "
        :value="digits[index]"
        type="text"
        inputmode="numeric"
        pattern="[0-9]*"
        maxlength="6"
        :autocomplete="index === 0 ? 'one-time-code' : 'off'"
        :aria-label="`Digit ${index + 1} of 6`"
        :aria-invalid="!!error"
        :aria-describedby="error ? errorId : undefined"
        @input="input($event, index)"
        @keydown="keydown($event, index)"
        @paste="paste($event, index)"
        @focus="($event.target as HTMLInputElement).select()"
      />
    </div>
    <small v-if="error" :id="errorId" class="form-error" role="alert">{{
      error
    }}</small>
  </fieldset>
</template>

<style scoped>
.pin-input {
  border: 0;
  padding: 0;
  margin: 0;
  min-width: 0;
}
.pin-input legend {
  margin-bottom: 10px;
  font-weight: 600;
}
.pin-boxes {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: clamp(6px, 2vw, 12px);
}
.pin-boxes input {
  min-width: 0;
  width: 100%;
  aspect-ratio: 1;
  padding: 0;
  text-align: center;
  font-size: clamp(20px, 5vw, 28px);
  font-weight: 700;
  border-radius: 12px;
}
.pin-boxes input:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.pin-boxes input[aria-invalid="true"] {
  border-color: var(--danger, #c33);
}
</style>
