<script setup>
import { computed } from 'vue';

const props = defineProps({
  project: { type: Object, required: true },
  size: { type: String, default: 'size-12' },
});
const initial = computed(() => (props.project.short_name?.[0] ?? '?').toUpperCase());
</script>

<template>
  <img
    v-if="project.has_icon"
    :src="`/api/projects/${project.id}/icon`"
    :alt="project.full_name"
    class="rounded-box border-base-300 shrink-0 border object-cover"
    :class="size"
  />
  <div
    v-else
    class="rounded-box border-base-300 bg-base-200 text-primary flex shrink-0 items-center justify-center border font-mono text-lg font-bold"
    :class="size"
    aria-hidden="true"
  >
    {{ initial }}
  </div>
</template>
