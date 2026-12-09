<script setup lang="ts">
import {
  contextualGuideTopics,
  operatorGuideTopics,
} from "#shared/utils/operatorGuide";
const route = useRoute();
const { user } = usePermissions();
const open = ref(false);
const items = computed(() =>
  contextualGuideTopics(operatorGuideTopics(user.value), route.path),
);
watch(
  () => route.fullPath,
  () => {
    open.value = false;
  },
);
</script>

<template>
  <button type="button" class="btn btn-ghost small" aria-label="Help for this screen" @click="open = true">
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M9.6 9.2a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.2-2.4 3.6M12 17h.01" /></svg>
    Help
  </button>
  <AdminModal v-if="open" title="Operator help" description="Guidance for this screen, based on your access." wide @close="open = false">
    <details v-for="(topic, i) in items" :key="topic.id" class="guide-item" :open="i === 0">
      <summary>{{ topic.title }}</summary>
      <AdminGuideArticle :topic="topic" :heading="false" />
      <NuxtLink :to="{ path: '/admin/guide', query: { topic: topic.id } }" class="btn btn-ghost small">Read guide: {{ topic.title }}</NuxtLink>
    </details>
    <template #actions>
      <NuxtLink to="/admin/guide" class="btn btn-gold">Search Operator Guide</NuxtLink>
    </template>
  </AdminModal>
</template>
