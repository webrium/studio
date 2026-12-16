<script setup>
import { onUnmounted, ref, watch } from 'vue';
import { api, followJob } from '@/api.js';
import { jobTitle, formatDate } from '@/i18n.js';
import StatusBadge from '@/components/StatusBadge.vue';
import StepList from '@/components/StepList.vue';
import LogView from '@/components/LogView.vue';
import { confirmDialog } from '@/dialogs.js';

const props = defineProps({ id: { type: String, required: true } });

const job = ref(null);
const logs = ref([]);
const error = ref('');
const busy = ref(false);
let stop = null;

function connect() {
  stop?.();
  const after = logs.value.at(-1)?.id ?? 0;
  stop = followJob(props.id, {
    after,
    onJob: (j) => (job.value = j),
    onLog: (rows) => logs.value.push(...rows),
  });
}

async function action(name) {
  if (name === 'cancel') {
    const ok = await confirmDialog({
      title: 'Cancel this job?',
      text: 'The running step is stopped. You can resume the job later from the same step.',
      confirmText: 'Cancel job',
      cancelText: 'Keep running',
      danger: true,
    });
    if (!ok) return;
  }
  busy.value = true;
  error.value = '';
  try {
    await api.post(`/jobs/${props.id}/${name}`);
    connect();
  } catch (e) {
    error.value = e.message;
  } finally {
    busy.value = false;
  }
}

watch(
  () => props.id,
  () => {
    job.value = null;
    logs.value = [];
    connect();
  },
  { immediate: true },
);
onUnmounted(() => stop?.());
</script>

<template>
  <div v-if="!job" class="flex justify-center py-20"><span class="loading loading-spinner loading-lg text-primary"></span></div>

  <template v-else>
    <div class="mb-6 flex flex-wrap items-center justify-between gap-3">
      <div>
        <RouterLink to="/jobs" class="link link-hover text-base-content/60 font-mono text-sm">← Jobs</RouterLink>
        <RouterLink v-if="job.project_id" :to="`/projects/${job.project_id}`" class="link link-hover text-base-content/60 ms-4 font-mono text-sm">Project #{{ job.project_id }}</RouterLink>
        <h1 class="page-title flex flex-wrap items-center gap-3">
          {{ jobTitle(job) }} <span class="text-base-content/40 text-lg">#{{ job.id }}</span>
          <StatusBadge :status="job.status" size="md" />
        </h1>
      </div>
      <div class="flex gap-2">
        <button v-if="job.status === 'running' || job.status === 'queued'" class="btn btn-outline btn-error btn-sm font-mono" :disabled="busy || job.cancel_requested" @click="action('cancel')">
          {{ job.cancel_requested ? 'Cancelling…' : 'Cancel' }}
        </button>
        <button v-if="job.status === 'failed' || job.status === 'cancelled'" class="btn btn-primary btn-sm font-mono" :disabled="busy" @click="action('resume')">
          Resume from failed step
        </button>
      </div>
    </div>

    <div v-if="error" class="alert alert-error alert-soft mb-4">{{ error }}</div>
    <div v-if="job.error" class="alert alert-error alert-soft mb-4 font-mono text-sm">{{ job.error }}</div>

    <div class="grid gap-6 lg:grid-cols-5">
      <section class="card bg-base-100 lg:col-span-2">
        <div class="card-body">
          <h2 class="panel-title">Steps</h2>
          <StepList :job="job" />
          <div class="text-base-content/50 mt-2 space-y-1 font-mono text-xs">
            <div>started&nbsp;&nbsp;: {{ formatDate(job.started_at) }}</div>
            <div>finished : {{ formatDate(job.finished_at) }}</div>
            <div>attempts : {{ job.attempts }}</div>
          </div>
        </div>
      </section>
      <section class="card bg-base-100 lg:col-span-3">
        <div class="card-body">
          <h2 class="panel-title">Log</h2>
          <LogView :logs="logs" />
        </div>
      </section>
    </div>
  </template>
</template>
