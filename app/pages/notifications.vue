<script setup lang="ts">
const { user, ready } = useAccount("player");
const { state, load, markRead } = useNotifications();
const owned = computed(() => state.value.owner === user.value?.id);
const items = computed(() => (owned.value ? state.value.items : []));
const date = (value: number) =>
  new Date(value).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
useHead({ title: "Notifications · Kara Krus" });
</script>

<template>
  <div class="page notifications-page">
    <header class="notifications-heading">
      <div>
        <p class="eyebrow">YOUR UPDATES</p>
        <h1 class="page-title">Notifications</h1>
        <p class="muted">
          Invitations, room updates, and every bet you left behind.
        </p>
      </div>
      <button
        v-if="owned && state.unreadCount"
        type="button"
        class="btn btn-ghost"
        @click="markRead()"
      >
        Mark all read
      </button>
    </header>
    <template v-if="user?.role === 'player'">
      <PushNotifications :key="user.id" />
      <p v-if="owned && state.error" class="form-error" role="alert">
        {{ state.error }}
        <button type="button" class="notification-text-btn" @click="load()">
          Retry
        </button>
      </p>
      <Loading v-if="!owned || (!state.initialized && state.loading)" />
      <ol v-else-if="items.length" class="notification-history">
        <li
          v-for="item in items"
          :key="item.id"
          class="notification-card"
          :class="{ unread: !item.read_at }"
        >
          <span
            class="notification-dot"
            :title="item.read_at ? 'Read' : 'Unread'"
            aria-hidden="true"
          />
          <div class="notification-content">
            <div class="notification-title">
              <h2>{{ item.title }}</h2>
              <span v-if="!item.read_at" class="notification-unread-label"
                >Unread</span
              >
            </div>
            <p>{{ item.body }}</p>
            <dl v-if="item.settlement" class="notification-settlement">
              <div>
                <dt>Staked</dt>
                <dd>{{ formatCredits(item.settlement.amount) }} coins</dd>
              </div>
              <div>
                <dt>Payout</dt>
                <dd>{{ formatCredits(item.settlement.payout) }} coins</dd>
              </div>
              <div>
                <dt>Net change</dt>
                <dd>
                  {{ item.settlement.payout > item.settlement.amount ? "+" : ""
                  }}{{
                    formatCredits(
                      item.settlement.payout - item.settlement.amount,
                    )
                  }}
                  coins
                </dd>
              </div>
            </dl>
            <div class="notification-card-foot">
              <time :datetime="new Date(item.created).toISOString()">{{
                date(item.created)
              }}</time>
              <div>
                <button
                  v-if="!item.read_at"
                  type="button"
                  class="notification-text-btn"
                  :aria-label="`Mark ${item.title} as read`"
                  @click="markRead([item.id])"
                >
                  Mark read</button
                ><NuxtLink
                  v-if="item.destination !== '/notifications'"
                  :to="item.destination"
                  class="notification-text-btn"
                  @click="markRead([item.id])"
                  >{{
                    item.destination === "/invitations"
                      ? "View invitations"
                      : item.destination === "/profile"
                        ? "View profile"
                        : "Open room"
                  }}</NuxtLink
                >
              </div>
            </div>
          </div>
        </li>
      </ol>
      <section v-else class="notification-empty">
        <h2>No notifications yet</h2>
        <p class="muted">
          Your invitations, results, and room updates will appear here.
        </p>
        <NuxtLink to="/lobby" class="btn btn-gold">Browse rooms</NuxtLink>
      </section>
      <button
        v-if="owned && state.nextCursor"
        type="button"
        class="btn btn-ghost notification-load-more"
        :disabled="state.loadingMore"
        @click="load(true)"
      >
        {{ state.loadingMore ? "Loading…" : "Load older notifications" }}
      </button>
    </template>
    <section v-else-if="ready" class="notification-empty">
      <h2>Sign in to view your notifications</h2>
      <NuxtLink
        :to="{ path: '/login', query: { redirect: '/notifications' } }"
        class="btn btn-gold"
        >Sign in</NuxtLink
      >
    </section>
    <Loading v-else />
  </div>
</template>
