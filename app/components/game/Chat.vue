<script setup lang="ts">
import { can } from "#shared/utils/permissions";
import {
  CHAT_REACTIONS,
  type ChatMessage,
  type ReactionEmoji,
  type ChatState,
  type Portal,
  type User,
} from "#shared/types/game";
const props = defineProps<{
  roomId: number;
  portal?: Portal;
  user: User | null;
}>();
const open = defineModel<boolean>("open", { default: true });
const portal = props.portal || "player",
  api = useApi(portal);
const may = (permission: "chat.send" | "chat.delete" | "chat.mute") =>
  portal === "player" || can(props.user, permission);
const draft = ref(""),
  error = ref(""),
  busy = ref(false),
  moderating = ref(false),
  list = ref<HTMLElement | null>(null);
const result = useAsyncData(`chat:${portal}:${props.roomId}`, () =>
  props.user
    ? api<ChatState>(`/rooms/${props.roomId}/messages`)
    : Promise.resolve(null),
);
watch(
  () => props.user?.id,
  () => {
    result.clear();
    void result.refresh();
  },
);
useLive(() => result.refresh(), portal, props.roomId);
const deleting = ref<number | null>(null);
const picker = ref<number | null>(null),
  reacting = ref(false);
const initials = (name: string) =>
  Array.from(name).slice(0, 2).join("").toUpperCase();
function submitOnEnter(event: KeyboardEvent) {
  if (event.shiftKey || event.isComposing) return;
  event.preventDefault();
  void send();
}
async function react(message: ChatMessage, emoji: ReactionEmoji) {
  if (reacting.value || result.data.value?.muted) return;
  reacting.value = true;
  error.value = "";
  picker.value = null;
  try {
    const selected = message.reactions.some(
      (reaction) => reaction.emoji === emoji && reaction.reacted,
    );
    await api(`/rooms/${props.roomId}/reactions`, {
      method: "POST",
      body: { message_id: message.id, emoji: selected ? null : emoji },
    });
    await result.refresh();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    reacting.value = false;
  }
}
const nearBottom = ref(true);
function rememberScroll() {
  const el = list.value;
  if (el)
    nearBottom.value = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
}
watch(
  [() => result.data.value?.messages, open],
  async () => {
    if (!open.value || !nearBottom.value) return;
    await nextTick();
    if (list.value) list.value.scrollTop = list.value.scrollHeight;
  },
);
async function send() {
  if (busy.value || !draft.value.trim() || result.data.value?.muted) return;
  busy.value = true;
  error.value = "";
  try {
    await api(`/rooms/${props.roomId}/messages`, {
      method: "POST",
      body: { text: draft.value },
    });
    draft.value = "";
    nearBottom.value = true;
    await result.refresh();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
async function moderate(action: "delete" | "mute" | "unmute", id: number) {
  if (moderating.value) return;
  moderating.value = true;
  error.value = "";
  try {
    await api(`/admin/rooms/${props.roomId}/moderation`, {
      method: "POST",
      body: {
        action,
        ...(action === "delete" ? { message_id: id } : { user_id: id }),
      },
    });
    await result.refresh();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    moderating.value = false;
  }
}
</script>
<template>
  <RoomPanel v-model:open="open" class="room-chat chat" title="Room chat" tone="purple" aria-label="Room chat">
    <template #icon>
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 9a2 2 0 0 1-2 2H6l-4 4V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2z" /><path d="M18 9h2a2 2 0 0 1 2 2v11l-4-4h-6a2 2 0 0 1-2-2v-1" /></svg>
    </template>
    <template #sub><span class="rpanel-sub">A conversation at your table</span></template>
    <template #aside><small class="rpanel-meta">Room #{{ roomId }}</small></template>

    <div v-if="!user" class="rpanel-empty chat-placeholder">
      <span class="rpanel-empty-ico tone-purple" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 9a2 2 0 0 1-2 2H6l-4 4V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2z" /><path d="M18 9h2a2 2 0 0 1 2 2v11l-4-4h-6a2 2 0 0 1-2-2v-1" /></svg>
      </span>
      <p class="muted">
        <NuxtLink to="/login">Sign in</NuxtLink> to read and send room messages.
      </p>
    </div>
    <template v-else>
      <p v-if="error || result.error.value" class="form-error chat-error" role="alert">
        {{ error || errorMessage(result.error.value) }}
      </p>
      <template v-if="result.data.value && !result.error.value">
        <div
          ref="list"
          class="chat-messages"
          role="log"
          aria-label="Messages"
          aria-live="polite"
          tabindex="0"
          @scroll="rememberScroll"
        >
          <div v-if="!result.data.value.messages.length" class="rpanel-empty chat-placeholder">
            <span class="rpanel-empty-ico tone-purple" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 9a2 2 0 0 1-2 2H6l-4 4V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2z" /><path d="M18 9h2a2 2 0 0 1 2 2v11l-4-4h-6a2 2 0 0 1-2-2v-1" /></svg>
            </span>
            <p class="muted">No messages yet. Start the conversation.</p>
          </div>
          <article
            v-for="message in result.data.value.messages"
            :key="message.id"
            class="chat-message"
            :class="{ 'chat-message-own': message.user_id === user.id }"
          >
            <span
              class="chat-av"
              :class="`av-${message.user_id % 3}`"
              role="img"
              :aria-label="`${message.name}'s avatar`"
            >{{ initials(message.name) }}</span>
            <div class="chat-message-content">
              <div class="chat-meta">
                <strong>{{ message.user_id === user.id ? "You" : message.name }}</strong>
                <span v-if="message.role === 'admin'" class="chat-staff">Staff</span>
                <ClientOnly
                  ><small
                    ><time :datetime="new Date(message.created).toISOString()">{{
                      new Date(message.created).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })
                    }}</time></small
                  ></ClientOnly
                >
              </div>
              <div class="chat-bubble">
                <p class="chat-text">{{ message.text }}</p>
              </div>
              <div class="chat-actions">
                <button
                  v-for="reaction in message.reactions"
                  :key="reaction.emoji"
                  type="button"
                  class="chat-reaction"
                  :class="{ active: reaction.reacted }"
                  :aria-label="`React with ${reaction.emoji} to message from ${message.name}`"
                  :aria-pressed="reaction.reacted"
                  :disabled="!may('chat.send') || reacting || result.data.value.muted"
                  @click="react(message, reaction.emoji)"
                >
                  <span>{{ reaction.emoji }}</span><span>{{ reaction.count }}</span>
                </button>
                <span class="reaction-wrap">
                  <button
                    type="button"
                    class="chat-icon-btn"
                    @click="picker = picker === message.id ? null : message.id"
                    :aria-expanded="picker === message.id"
                    :aria-label="`Add reaction to message from ${message.name}`"
                    :disabled="!may('chat.send') || reacting || result.data.value.muted"
                  >
                    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 11v1a10 10 0 1 1-9-10" /><path d="M8 14s1.5 2 4 2 4-2 4-2" /><path d="M9 9h.01M15 9h.01M16 5h6M19 2v6" /></svg>
                  </button>
                  <div v-if="picker === message.id" class="reaction-picker" role="group" aria-label="Choose a reaction">
                      <button
                        v-for="emoji in CHAT_REACTIONS"
                        :key="emoji"
                        type="button"
                        class="reaction-choice"
                        :aria-label="`Choose ${emoji} reaction`"
                        :disabled="!may('chat.send') || reacting || result.data.value.muted"
                        @click="react(message, emoji)"
                      >{{ emoji }}</button>
                    </div>
                </span>
                <template v-if="portal === 'admin'">
                  <button
                    v-if="may('chat.delete')"
                    type="button"
                    class="chat-text-btn"
                    :disabled="moderating"
                    :aria-label="`Delete message from ${message.name}`"
                    @click="deleting = message.id"
                  >Delete</button>
                  <button
                    v-if="may('chat.mute') && message.role === 'player'"
                    type="button"
                    class="chat-text-btn"
                    :disabled="moderating || result.data.value.mutes.some((m) => m.user_id === message.user_id)"
                    @click="moderate('mute', message.user_id)"
                  >Mute {{ message.name }}</button>
                </template>
              </div>
            </div>
          </article>
        </div>
        <form v-if="may('chat.send')" class="chat-composer" @submit.prevent="send">
          <p v-if="result.data.value.muted" role="status" class="muted chat-muted">
            You are muted in this room. You can still read messages and bet.
          </p>
          <div class="chat-form">
            <textarea
              v-model="draft"
              aria-label="Message"
              :maxlength="500"
              :disabled="busy || result.data.value.muted"
              rows="1"
              placeholder="Message the room…"
              @keydown.enter="submitOnEnter"
            />
            <button
              type="submit"
              class="chat-send"
              :aria-label="busy ? 'Sending message' : 'Send message'"
              :disabled="busy || result.data.value.muted || !draft.trim()"
            >
              <span v-if="busy" class="chat-spinner" aria-hidden="true" />
              <svg v-else viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 21.7a.5.5 0 0 0 .9 0L22 2.5a.5.5 0 0 0-.6-.6L2.3 8.6a.5.5 0 0 0 0 .9l8 3.2a2 2 0 0 1 1.1 1.1z" /><path d="m21.9 2.1-10.9 10.9" /></svg>
            </button>
          </div>
          <div class="chat-count" :class="{ near: draft.length >= 450 }">
            <span>Enter to send · Shift + Enter for a new line</span><span>{{ draft.length }}/500</span>
          </div>
        </form>
        <details v-if="portal === 'admin' && may('chat.mute')" open class="chat-moderation">
          <summary>
            Muted players <span class="muted">({{ result.data.value.mutes.length }})</span>
          </summary>
          <p v-if="!result.data.value.mutes.length" class="muted chat-muted">No muted players.</p>
          <div v-for="mute in result.data.value.mutes" :key="mute.user_id" class="chat-mute-row">
            <span class="chat-av chat-av-sm" :class="`av-${mute.user_id % 3}`" aria-hidden="true">{{ initials(mute.name) }}</span>
            <span>{{ mute.name }}</span>
            <button type="button" class="chat-text-btn" :disabled="moderating" @click="moderate('unmute', mute.user_id)">
              Unmute {{ mute.name }}
            </button>
          </div>
        </details>
      </template>
      <div v-else-if="result.pending.value" class="rpanel-empty chat-placeholder" role="status">
        <p class="muted">Loading conversation…</p>
      </div>
    </template>
    <AdminModal v-if="deleting !== null" title="Delete this message?" @close="!moderating && (deleting = null)">
      <p>This removes the message for everyone in this room.</p>
      <template #actions>
        <button type="button" class="btn btn-ghost" :disabled="moderating" @click="deleting = null">Cancel</button>
        <button
          type="button"
          class="btn btn-danger"
          :disabled="moderating"
          @click="
            async () => {
              if (deleting !== null) {
                await moderate('delete', deleting);
                deleting = null;
              }
            }
          "
        >Confirm deletion</button>
      </template>
    </AdminModal>
  </RoomPanel>
</template>
<style scoped>
/* Card, header, icon tile, meta tag and empty state come from the shared
   .rpanel styles in main.css, so the chat matches "Your bets". */
.room-chat {
  min-width: 0;
  margin-top: 1.5rem; /* spacing on the admin page; the room rail resets it */
}
.room-chat :deep(.rpanel-body) {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
}
.chat-error {
  margin: 0 0 10px;
}
.chat-messages {
  height: 26rem;
  overflow-y: auto;
  overflow-x: hidden;
  overflow-anchor: none;
  overscroll-behavior: contain;
  display: flex;
  flex-direction: column;
  gap: 14px;
  margin: 0 -6px;
  padding: 2px 6px;
}
.chat-placeholder {
  flex: 1;
  align-content: center;
  min-height: 160px;
}
.chat-placeholder a {
  color: var(--accent);
  font-weight: 600;
}
.chat-message {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}
.chat-av {
  flex: none;
  margin-top: 20px;
}
.chat-message-content {
  min-width: 0;
  max-width: 80%;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
}
.chat-meta {
  align-items: center;
  flex-wrap: wrap;
  min-width: 0;
}
.chat-meta strong {
  font-family: var(--heading);
  font-size: 13px;
  color: var(--text);
  overflow-wrap: anywhere;
}
.chat-staff {
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent);
  font-family: var(--heading);
  font-weight: 700;
  font-size: 10px;
  letter-spacing: 0.04em;
}
.chat-bubble {
  max-width: 100%;
  padding: 9px 13px;
  border: 1px solid var(--line);
  background: var(--panel-2);
  border-radius: 4px 14px 14px 14px;
}
.chat-text {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font-size: 14px;
  line-height: 1.45;
  color: var(--text);
}
.chat-message-own {
  flex-direction: row-reverse;
}
.chat-message-own .chat-message-content {
  align-items: flex-end;
}
.chat-message-own .chat-meta strong {
  color: var(--accent);
}
.chat-message-own .chat-bubble {
  border-radius: 14px 4px 14px 14px;
  background: var(--accent-soft);
  border-color: var(--line-strong);
}
.chat-message-own .chat-meta,
.chat-message-own .chat-actions {
  justify-content: flex-end;
}
.chat-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
  max-width: 100%;
}
.chat-reaction {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  padding: 0 8px;
  border: 1px solid var(--line-strong);
  border-radius: 999px;
  background: var(--panel);
  color: var(--text);
  font-size: 12px;
  font-weight: 600;
  transition: background 0.15s, border-color 0.15s;
}
.chat-reaction.active {
  background: var(--accent-soft);
  border-color: var(--accent);
  color: var(--accent);
}
.chat-icon-btn,
.chat-text-btn {
  display: inline-grid;
  place-items: center;
  height: 24px;
  min-width: 24px;
  padding: 0 4px;
  border: 0;
  border-radius: 8px;
  background: none;
  color: var(--muted);
  font-size: 12px;
  font-weight: 600;
  transition: background 0.15s, color 0.15s;
}
.chat-reaction:hover:not(:disabled),
.chat-icon-btn:hover:not(:disabled),
.chat-text-btn:hover:not(:disabled) {
  background: var(--accent-soft);
  color: var(--accent);
}
.chat-reaction:disabled,
.chat-icon-btn:disabled,
.chat-text-btn:disabled {
  opacity: 0.5;
}
.chat-reaction:focus-visible,
.chat-icon-btn:focus-visible,
.chat-text-btn:focus-visible,
.reaction-choice:focus-visible {
  outline: 3px solid #6d3df255;
  outline-offset: 2px;
}
.reaction-picker {
  display: flex;
  gap: 2px;
  padding: 6px;
}
.reaction-choice {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border: 0;
  border-radius: 9px;
  background: none;
  font-size: 17px;
  transition: background 0.15s;
}
.reaction-choice:hover:not(:disabled) {
  background: var(--accent-soft);
}
.chat-composer {
  margin-top: 12px;
}
.chat-muted {
  margin: 0 0 8px;
  font-size: 13px;
}
.chat-form {
  margin: 0;
}
.chat-form textarea {
  field-sizing: content;
  min-height: 38px;
}
.chat-send {
  color: #fff;
}
.chat-spinner {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  border: 2px solid #ffffff66;
  border-top-color: #fff;
  animation: chat-spin 0.8s linear infinite;
}
@keyframes chat-spin {
  to {
    transform: rotate(360deg);
  }
}
.chat-moderation {
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid var(--line);
}
.chat-moderation summary {
  cursor: pointer;
  font-family: var(--heading);
  font-weight: 700;
  font-size: 13px;
}
.chat-mute-row {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 10px;
  font-size: 13px;
}
.chat-mute-row .chat-text-btn {
  margin-left: auto;
}
.chat-av-sm {
  width: 26px;
  height: 26px;
  margin-top: 0;
  font-size: 10px;
}
@media (max-width: 480px) {
  .chat-messages {
    height: 23rem;
  }
  .chat-message-content {
    max-width: 82%;
  }
}
@media (prefers-reduced-motion: reduce) {
  .chat-spinner {
    animation: none;
  }
}
.reaction-wrap { position: relative; display: inline-flex; }
.reaction-wrap .reaction-picker { position: absolute; bottom: 100%; left: 0; z-index: 5; background: var(--panel); border: 1px solid var(--line-strong); border-radius: 12px; padding: 4px; box-shadow: var(--shadow); display: flex; gap: 2px; }
</style>
