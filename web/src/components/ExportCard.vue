<script setup>
import { onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { api } from '@/api.js';
import { confirmDialog, toast } from '@/dialogs.js';
import { formatDate } from '@/i18n.js';

const props = defineProps({ project: { type: Object, required: true } });
const router = useRouter();
const exports = ref([]);
const busy = ref(false);

async function load() {
  try {
    exports.value = await api.get(`/projects/${props.project.id}/exports`);
  } catch (e) {
    toast(e.message, 'error');
  }
}
onMounted(load);

async function start() {
  const ok = await confirmDialog({
    title: 'Export this project as a zip?',
    text: 'Studio builds the frontend, then packs the site with vendor/. Secrets, node_modules, developer docs and the plugin source are left out. The database is not included.',
    confirmText: 'Export',
  });
  if (!ok) return;
  busy.value = true;
  try {
    const job = await api.post(`/projects/${props.project.id}/export`);
    router.push(`/jobs/${job.id}`);
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    busy.value = false;
  }
}

async function remove(e) {
  const ok = await confirmDialog({
    title: `Delete ${e.file}?`,
    text: 'The zip file is deleted from Studio. The project itself is not touched.',
    confirmText: 'Delete',
    danger: true,
  });
  if (!ok) return;
  try {
    await api.delete(`/projects/${props.project.id}/exports/${e.id}`);
    await load();
  } catch (err) {
    toast(err.message, 'error');
  }
}

const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;
</script>

<template>
  <section class="card bg-base-100">
    <div class="card-body">
      <h2 class="panel-title">Export</h2>
      <p class="text-base-content/60 text-sm">A deployable zip with <span class="font-mono">vendor/</span> and the built frontend, without secrets.</p>
      <div><button class="btn btn-outline btn-sm font-mono" :disabled="busy" @click="start">Export zip</button></div>
      <ul v-if="exports.length" class="divide-base-300 mt-1 divide-y">
        <li v-for="e in exports.slice(0, 5)" :key="e.id" class="flex items-center justify-between gap-3 py-2">
          <div class="min-w-0">
            <div class="truncate font-mono text-xs" :title="e.file">{{ e.file }}</div>
            <div class="text-base-content/40 font-mono text-xs">{{ mb(e.size) }} · {{ e.files }} files · {{ formatDate(e.created_at) }}</div>
          </div>
          <div class="flex shrink-0 gap-1">
            <a :href="`/api/projects/${project.id}/exports/${e.id}/download`" class="btn btn-ghost btn-xs font-mono">Download</a>
            <button class="btn btn-ghost btn-xs text-error font-mono" @click="remove(e)">Delete</button>
          </div>
        </li>
      </ul>
    </div>
  </section>
</template>
