<script setup>
import { computed } from 'vue';
import { t } from '@/i18n.js';

const props = defineProps({ status: { type: String, required: true }, size: { type: String, default: 'sm' } });

const CLASSES = {
  queued: 'badge-ghost',
  pending: 'badge-ghost',
  running: 'badge-info badge-soft',
  succeeded: 'badge-success badge-soft',
  failed: 'badge-error badge-soft',
  cancelled: 'badge-warning badge-soft',
  skipped: 'badge-ghost',
  creating: 'badge-info badge-soft',
  ready: 'badge-success badge-soft',
};
const cls = computed(() => [CLASSES[props.status] ?? 'badge-ghost', `badge-${props.size}`]);
</script>

<template>
  <span class="badge gap-1.5 font-mono whitespace-nowrap" :class="cls">
    <span v-if="status === 'running' || status === 'creating'" class="loading loading-spinner loading-xs"></span>
    <span v-else class="size-1.5 rounded-full bg-current"></span>
    {{ t(`status.${status}`, status) }}
  </span>
</template>
