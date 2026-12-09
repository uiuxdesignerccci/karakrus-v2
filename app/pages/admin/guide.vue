<script setup lang="ts">
import {
  operatorGuideTopics,
  searchGuideTopics,
} from "#shared/utils/operatorGuide";
definePageMeta({ layout: "admin", middleware: "admin" });
const route = useRoute();
const { user } = usePermissions();
const query = ref("");
const topics = computed(() => operatorGuideTopics(user.value));
const results = computed(() => searchGuideTopics(topics.value, query.value));
const requestedTopic = computed(() =>
  typeof route.query.topic === "string" ? route.query.topic : "",
);
const unavailable = computed(
  () =>
    !!requestedTopic.value &&
    !topics.value.some((topic) => topic.id === requestedTopic.value),
);
const selected = computed(() => {
  const id = unavailable.value ? "getting-started" : requestedTopic.value;
  return results.value.find((topic) => topic.id === id) || results.value[0];
});
useHead({ title: "Operator Guide · Kara Krus Admin" });
</script>

<template>
  <div>
    <header class="room-head">
      <div>
        <p class="eyebrow">HELP AT HAND</p>
        <h1 class="page-title">Operator Guide</h1>
        <p class="muted">Instructions for your workspace, from first sign-in to the final round.</p>
      </div>
    </header>

    <p v-if="unavailable" class="admin-flash" role="status">
      Topic unavailable. This topic does not exist or is outside your current access. Showing available guidance.
    </p>

    <form class="admin-filters" @submit.prevent>
      <label class="grow">
        Search Operator Guide
        <input v-model="query" type="search" class="search" placeholder="Search tasks, controls, or error messages" />
      </label>
      <div v-if="query" class="filter-actions"><button type="button" class="btn btn-ghost small" @click="query = ''">Clear search</button></div>
    </form>
    <p class="fine" role="status">{{ results.length }} topics available for your access.</p>

    <div v-if="selected" class="guide-layout">
      <label class="guide-select">
        Guide topic
        <select :value="selected.id" @change="(e) => navigateTo({ path: '/admin/guide', query: { topic: (e.target as HTMLSelectElement).value } })">
          <option v-for="topic in results" :key="topic.id" :value="topic.id">{{ topic.title }}</option>
        </select>
      </label>
      <nav aria-label="Guide topics" class="guide-nav">
        <NuxtLink
          v-for="topic in results"
          :key="topic.id"
          :to="{ path: '/admin/guide', query: { topic: topic.id } }"
          :aria-current="selected.id === topic.id ? 'page' : undefined"
          :class="{ active: selected.id === topic.id }"
        >{{ topic.title }}</NuxtLink>
      </nav>
      <AdminGuideArticle :topic="selected" class="card" />
    </div>
    <div v-else class="card empty">
      <h3>No matching topics</h3>
      <p class="muted">Try another task or error message, or clear your search to browse all available topics.</p>
    </div>
  </div>
</template>
