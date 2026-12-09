<script setup lang="ts">
import type { GuideTopic } from "#shared/utils/operatorGuide";
withDefaults(defineProps<{ topic: GuideTopic; heading?: boolean }>(), {
  heading: true,
});
</script>

<template>
  <article class="guide-article">
    <header v-if="heading">
      <h2>{{ topic.title }}</h2>
      <p class="muted">{{ topic.description }}</p>
    </header>
    <section v-for="section in topic.sections" :key="section.title">
      <h3>{{ section.title }}</h3>
      <ol>
        <li v-for="step in section.steps" :key="step">{{ step }}</li>
      </ol>
      <p v-if="section.note" class="fine guide-note">{{ section.note }}</p>
      <NuxtLink v-if="section.link" :to="section.link.to" class="text-btn">{{ section.link.label }} →</NuxtLink>
    </section>
  </article>
</template>
