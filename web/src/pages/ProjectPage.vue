<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { api, followJob } from '@/api.js';
import { formatDate } from '@/i18n.js';
import StatusBadge from '@/components/StatusBadge.vue';
import StepList from '@/components/StepList.vue';
import ProjectIcon from '@/components/ProjectIcon.vue';
import ModuleSlot from '@/components/ModuleSlot.vue';
import ExportCard from '@/components/ExportCard.vue';
import { confirmDialog } from '@/dialogs.js';

const props = defineProps({ id: { type: String, required: true } });
const router = useRouter();

const project = ref(null);
const job = ref(null);
const error = ref('');
const busy = ref('');
let timer;
let stopFollow = null;

async function load() {
  try {
    project.value = await api.get(`/projects/${props.id}`);
    error.value = '';
  } catch (e) {
    error.value = e.message;
  }
}

// Follow the creation job while the project is not ready (and after a failure, to show the steps).
function followCreation() {
  stopFollow?.();
  stopFollow = null;
  if (!project.value?.create_job_id || project.value.status === 'ready') return;
  stopFollow = followJob(project.value.create_job_id, { onJob: (j) => (job.value = j) });
}
watch(
  () => [project.value?.create_job_id, project.value?.status],
  () => followCreation(),
);

onMounted(async () => {
  await load();
  timer = setInterval(load, 3000);
});
onUnmounted(() => {
  clearInterval(timer);
  stopFollow?.();
});

const doneSteps = computed(() => job.value?.steps.filter((s) => s.status === 'succeeded' || s.status === 'skipped').length ?? 0);
const progress = computed(() => (job.value ? Math.round((doneSteps.value / job.value.steps.length) * 100) : 0));
const jobActive = computed(() => job.value && (job.value.status === 'queued' || job.value.status === 'running'));

async function run(name, fn) {
  busy.value = name;
  error.value = '';
  try {
    await fn();
    await load();
  } catch (e) {
    error.value = e.message;
  } finally {
    busy.value = '';
  }
}

const startServer = () => run('start', () => api.post(`/projects/${props.id}/start`));
const stopServer = () => run('stop', () => api.post(`/projects/${props.id}/stop`));
const resume = () =>
  run('resume', async () => {
    await api.post(`/jobs/${project.value.create_job_id}/resume`);
    followCreation();
  });
async function cancel() {
  const ok = await confirmDialog({
    title: 'Cancel project creation?',
    text: 'The running step is stopped. You can resume the job later from the same step.',
    confirmText: 'Cancel creation',
    cancelText: 'Keep running',
    danger: true,
  });
  if (ok) await run('cancel', () => api.post(`/jobs/${project.value.create_job_id}/cancel`));
}

async function remove() {
  const p = project.value;
  const ok = await confirmDialog({
    title: `Remove "${p.full_name}" from Studio?`,
    text: `Only the Studio record is removed. The folder (${p.dir}) and the database "${p.db_name}" are NOT deleted.`,
    confirmText: 'Remove',
    danger: true,
  });
  if (!ok) return;
  await run('remove', async () => {
    await api.delete(`/projects/${props.id}`);
    router.push('/projects');
  });
}
</script>

<template>
  <div v-if="!project && !error" class="flex justify-center py-20"><span class="loading loading-spinner loading-lg text-primary"></span></div>
  <div v-else-if="!project" class="alert alert-error alert-soft">{{ error }}</div>

  <template v-else>
    <RouterLink to="/projects" class="link link-hover text-base-content/60 font-mono text-sm">← Projects</RouterLink>
    <div class="mt-1 mb-6 flex flex-wrap items-center gap-4">
      <ProjectIcon :project="project" size="size-14" />
      <div class="min-w-0 flex-1">
        <h1 class="flex flex-wrap items-center gap-3 text-2xl font-bold">
          <span dir="auto">{{ project.full_name }}</span>
          <StatusBadge :status="project.status" size="md" />
        </h1>
        <div class="text-base-content/50 font-mono text-sm">{{ project.short_name }}</div>
      </div>
    </div>

    <div v-if="error" class="alert alert-error alert-soft mb-4">{{ error }}</div>

    <!-- Creation progress (while creating or after a failure) -->
    <section v-if="project.status !== 'ready'" class="card bg-base-100 mb-6">
      <div class="card-body">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 class="panel-title">{{ project.status === 'creating' ? 'Creating the site' : 'Creation did not finish' }}</h2>
            <p v-if="job" class="text-base-content/60 mt-1 font-mono text-xs">{{ doneSteps }} of {{ job.steps.length }} steps done</p>
          </div>
          <div class="flex flex-wrap gap-2">
            <RouterLink v-if="project.create_job_id" :to="`/jobs/${project.create_job_id}`" class="btn btn-ghost btn-sm font-mono">Log →</RouterLink>
            <button v-if="jobActive" class="btn btn-outline btn-error btn-sm font-mono" :disabled="busy === 'cancel' || job.cancel_requested" @click="cancel">
              {{ job.cancel_requested ? 'Cancelling…' : 'Cancel' }}
            </button>
            <button v-if="job && (job.status === 'failed' || job.status === 'cancelled')" class="btn btn-primary btn-sm font-mono" :disabled="busy === 'resume'" @click="resume">
              Resume from failed step
            </button>
          </div>
        </div>
        <progress class="progress progress-primary w-full" :value="progress" max="100"></progress>
        <div v-if="job?.error" class="alert alert-error alert-soft font-mono text-sm">{{ job.error }}</div>
        <StepList v-if="job" :job="job" />
      </div>
    </section>

    <div class="grid gap-6 lg:grid-cols-2">
      <!-- Dev server -->
      <section v-if="project.status === 'ready'" class="card bg-base-100">
        <div class="card-body">
          <h2 class="panel-title">Development server</h2>
          <div class="flex items-center gap-2 font-mono text-sm">
            <span class="size-2 rounded-full" :class="project.dev.running ? 'bg-success' : 'bg-base-content/30'"></span>
            {{ project.dev.running ? `running on port ${project.port}` : 'stopped' }}
          </div>
          <div class="flex flex-wrap gap-2">
            <button v-if="!project.dev.running" class="btn btn-primary btn-sm font-mono" :disabled="busy === 'start'" @click="startServer">
              <span v-if="busy === 'start'" class="loading loading-spinner loading-xs"></span> Start
            </button>
            <button v-else class="btn btn-outline btn-sm font-mono" :disabled="busy === 'stop'" @click="stopServer">Stop</button>
            <a :href="project.urls.site" target="_blank" rel="noopener" class="btn btn-ghost btn-sm font-mono" :class="{ 'btn-disabled': !project.dev.running }">Open site ↗</a>
          </div>
        </div>
      </section>

      <!-- Plugins -->
      <section v-if="project.status === 'ready'" class="card bg-base-100">
        <div class="card-body">
          <h2 class="panel-title">Plugins</h2>
          <p class="text-base-content/60 text-sm">Install, update or remove plugins from org-plugins. Dependencies are handled for you.</p>
          <div><RouterLink :to="`/projects/${project.id}/plugins`" class="btn btn-outline btn-sm font-mono">Manage plugins</RouterLink></div>
        </div>
      </section>

      <!-- Export -->
      <ExportCard v-if="project.status === 'ready'" :project="project" />

      <!-- Panels added by modules for this project type -->
      <ModuleSlot name="project.panels" :project="project" />

      <!-- Details -->
      <section class="card bg-base-100 lg:col-span-2">
        <div class="card-body">
          <h2 class="panel-title">Details</h2>
          <dl class="grid gap-x-8 gap-y-3 font-mono text-xs sm:grid-cols-2">
            <div class="sm:col-span-2"><dt class="text-base-content/50">folder</dt><dd class="break-all">{{ project.dir }}</dd></div>
            <div><dt class="text-base-content/50">database</dt><dd>{{ project.db_name }}</dd></div>
            <div><dt class="text-base-content/50">dev port</dt><dd>{{ project.port }}</dd></div>
            <div><dt class="text-base-content/50">type</dt><dd>{{ project.kind }}</dd></div>
            <div><dt class="text-base-content/50">created</dt><dd>{{ formatDate(project.created_at) }}</dd></div>
            <div><dt class="text-base-content/50">ready</dt><dd>{{ formatDate(project.ready_at) }}</dd></div>
          </dl>
        </div>
      </section>
    </div>

    <div class="mt-8 flex justify-end">
      <button class="btn btn-ghost btn-xs text-error font-mono" :disabled="project.status === 'creating' || busy === 'remove'" @click="remove">
        Remove from Studio…
      </button>
    </div>
  </template>
</template>
