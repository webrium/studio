<script setup>
import { onMounted, onUnmounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { api, followJob } from '@/api.js';
import StepList from '@/components/StepList.vue';
import StatusBadge from '@/components/StatusBadge.vue';

const router = useRouter();
const lastCheck = ref(null);
const error = ref('');
const starting = ref(false);
const projects = ref([]);
let stopFollow = null;

async function loadLastCheck() {
  const [job] = await api.get('/jobs?type=system-check&limit=1');
  if (!job) return;
  stopFollow?.();
  stopFollow = followJob(job.id, { onJob: (j) => (lastCheck.value = j) });
}

async function runCheck() {
  starting.value = true;
  error.value = '';
  try {
    await api.post('/jobs', { type: 'system-check' });
    await loadLastCheck();
  } catch (e) {
    error.value = e.message;
  } finally {
    starting.value = false;
  }
}

onMounted(() => {
  loadLastCheck().catch((e) => (error.value = e.message));
  api.get('/projects').then((list) => (projects.value = list)).catch(() => {});
});
onUnmounted(() => stopFollow?.());
</script>

<template>
  <h1 class="page-title mb-6">Dashboard</h1>

  <div v-if="error" class="alert alert-error alert-soft mb-4">{{ error }}</div>

  <div class="grid gap-6 lg:grid-cols-3">
    <section class="card bg-base-100 lg:col-span-2">
      <div class="card-body">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 class="panel-title">System check</h2>
            <p class="text-base-content/60 mt-1 text-sm">Verifies the tools and access needed to build sites on this machine.</p>
          </div>
          <div class="flex items-center gap-2">
            <StatusBadge v-if="lastCheck" :status="lastCheck.status" />
            <button class="btn btn-primary btn-sm font-mono" :disabled="starting || lastCheck?.status === 'running' || lastCheck?.status === 'queued'" @click="runCheck">
              <span v-if="starting" class="loading loading-spinner loading-xs"></span>
              Run check
            </button>
          </div>
        </div>
        <template v-if="lastCheck">
          <StepList :job="lastCheck" class="mt-2" />
          <div class="card-actions justify-end">
            <button class="btn btn-ghost btn-sm font-mono" @click="router.push(`/jobs/${lastCheck.id}`)">Details &amp; log →</button>
          </div>
        </template>
        <p v-else class="text-base-content/50 py-6 text-center font-mono text-sm">No check has run yet.</p>
      </div>
    </section>

    <section class="card bg-base-100">
      <div class="card-body">
        <h2 class="panel-title">Projects</h2>
        <div class="font-mono text-3xl font-bold">{{ projects.length }}</div>
        <p class="text-base-content/60 text-sm">
          {{ projects.filter((p) => p.dev.running).length }} dev server(s) running,
          {{ projects.filter((p) => p.status === 'ready').length }} ready.
        </p>
        <div class="card-actions mt-auto justify-end">
          <RouterLink to="/projects" class="btn btn-ghost btn-sm font-mono">All projects</RouterLink>
          <RouterLink to="/projects/new" class="btn btn-primary btn-sm font-mono">+ New project</RouterLink>
        </div>
      </div>
    </section>
  </div>
</template>
