<script setup>
import { onMounted, onUnmounted, ref, watch } from 'vue';
import { api } from '@/api.js';
import { jobTitle, formatDate, t } from '@/i18n.js';
import StatusBadge from '@/components/StatusBadge.vue';

const jobs = ref([]);
const status = ref('');
const error = ref('');
let timer;

async function load() {
  try {
    jobs.value = await api.get(`/jobs?limit=100${status.value ? `&status=${status.value}` : ''}`);
    error.value = '';
  } catch (e) {
    error.value = e.message;
  }
}

watch(status, load);
onMounted(() => {
  load();
  timer = setInterval(load, 3000);
});
onUnmounted(() => clearInterval(timer));
</script>

<template>
  <div class="mb-6 flex flex-wrap items-center justify-between gap-3">
    <h1 class="page-title">Jobs</h1>
    <select v-model="status" class="select select-sm w-44 font-mono">
      <option value="">all</option>
      <option v-for="s in ['running', 'queued', 'succeeded', 'failed', 'cancelled']" :key="s" :value="s">{{ t(`status.${s}`) }}</option>
    </select>
  </div>

  <div v-if="error" class="alert alert-error alert-soft mb-4">{{ error }}</div>

  <div class="card bg-base-100 overflow-x-auto">
    <table class="table">
      <thead>
        <tr class="font-mono text-xs uppercase">
          <th>#</th>
          <th>Job</th>
          <th>Status</th>
          <th>Created</th>
          <th>Finished</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="job in jobs" :key="job.id" class="hover:bg-base-200 cursor-pointer" @click="$router.push(`/jobs/${job.id}`)">
          <td class="font-mono">{{ job.id }}</td>
          <td>
            <div class="font-medium">{{ jobTitle(job) }}</div>
            <div class="text-base-content/50 font-mono text-xs">{{ job.type }}</div>
          </td>
          <td><StatusBadge :status="job.status" /></td>
          <td class="font-mono text-xs">{{ formatDate(job.created_at) }}</td>
          <td class="font-mono text-xs">{{ formatDate(job.finished_at) }}</td>
        </tr>
        <tr v-if="!jobs.length">
          <td colspan="5" class="text-base-content/50 py-10 text-center font-mono text-sm">No jobs.</td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
