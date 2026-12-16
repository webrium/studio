<script setup>
import { onMounted, onUnmounted, ref } from 'vue';
import { api, followJob } from '@/api.js';
import { toast } from '@/dialogs.js';
import { formatDate } from '@/i18n.js';

const repos = ref([]);
const busy = ref(false);
const jobId = ref(null);
let stop = null;

async function load() {
  try {
    repos.value = await api.get('/repos');
  } catch (e) {
    toast(e.message, 'error');
  }
}
onMounted(load);
onUnmounted(() => stop?.());

async function update() {
  busy.value = true;
  try {
    const job = await api.post('/repos/refresh', {});
    jobId.value = job.id;
    const status = await new Promise((resolve) => {
      stop = followJob(job.id, { onEnd: resolve });
    });
    await load();
    if (status === 'succeeded') toast('Repositories are up to date');
    else toast('Some repositories could not be updated. See the job log.', 'error');
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <section class="card bg-base-100 mt-6">
    <div class="card-body">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h2 class="panel-title mb-0">Shared repositories</h2>
        <div class="flex items-center gap-3">
          <RouterLink v-if="jobId" :to="`/jobs/${jobId}`" class="link link-hover text-base-content/50 font-mono text-xs">last job #{{ jobId }}</RouterLink>
          <button type="button" class="btn btn-outline btn-sm font-mono" :disabled="busy" @click="update">
            <span v-if="busy" class="loading loading-spinner loading-xs"></span> Update repositories
          </button>
        </div>
      </div>
      <p class="text-base-content/60 text-sm">
        Studio keeps one clone of each repository. Projects install plugins from it and receive a copy of the docs; they never clone anything.
        New projects use these clones as they are, so update them here when the remotes change.
      </p>
      <ul class="divide-base-300 divide-y">
        <li v-for="r in repos" :key="r.name" class="py-2.5">
          <div class="flex flex-wrap items-center gap-2 font-mono text-sm">
            <span class="font-semibold">{{ r.name }}</span>
            <span class="badge badge-ghost badge-sm font-mono">{{ r.owner }}</span>
            <span v-if="!r.info" class="badge badge-warning badge-soft badge-sm font-mono">not cloned yet</span>
          </div>
          <div class="text-base-content/50 font-mono text-xs break-all">{{ r.url || 'no URL set' }}</div>
          <div v-if="r.info" class="text-base-content/60 font-mono text-xs">
            {{ r.info.commit.slice(0, 8) }} · {{ formatDate(r.info.date) }} · {{ r.info.subject }}
          </div>
        </li>
      </ul>
    </div>
  </section>
</template>
