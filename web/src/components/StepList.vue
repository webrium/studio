<script setup>
import StatusBadge from './StatusBadge.vue';
import { stepTitle } from '@/i18n.js';

defineProps({ job: { type: Object, required: true } });
</script>

<template>
  <ul class="divide-base-300 divide-y">
    <li v-for="step in job.steps" :key="step.key" class="flex items-start gap-3 py-2.5">
      <StatusBadge :status="step.status" class="mt-0.5 w-28 shrink-0 justify-start" />
      <div class="min-w-0">
        <div class="text-sm font-medium">{{ stepTitle(job, step) }}</div>
        <div v-if="step.error" class="text-error mt-0.5 font-mono text-xs break-words">{{ step.error }}</div>
      </div>
    </li>
  </ul>
</template>
