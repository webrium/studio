<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { api, followJob } from '@/api.js';
import { confirmDialog, messageDialog, toast } from '@/dialogs.js';
import { formatDate } from '@/i18n.js';

const props = defineProps({ id: { type: String, required: true } });
const router = useRouter();

const project = ref(null);
const data = ref(null);
const error = ref('');
const loading = ref(true);
const busy = ref('');
const search = ref('');
const showClient = ref(false);
const selected = ref([]);
let stopFollow = null;

async function load() {
  try {
    [project.value, data.value] = await Promise.all([api.get(`/projects/${props.id}`), api.get(`/projects/${props.id}/plugins`)]);
    error.value = '';
  } catch (e) {
    error.value = e.message;
  } finally {
    loading.value = false;
  }
}
onMounted(load);
onUnmounted(() => stopFollow?.());

const updates = computed(() => data.value?.installed.filter((p) => p.update_available) ?? []);
const available = computed(() => {
  const q = search.value.trim().toLowerCase();
  return (data.value?.available ?? []).filter(
    (p) => (showClient.value || !p.client) && (!q || p.name.includes(q) || p.description.toLowerCase().includes(q)),
  );
});
const hiddenClient = computed(() => (data.value?.available ?? []).filter((p) => p.client).length);
const pending = computed(() => data.value?.setup.filter((n) => n.status === 'pending') ?? []);

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Plans the change, shows it, asks, and starts the job. */
async function change(body, { title, confirmText, danger = false, note = '' }) {
  busy.value = 'plan';
  try {
    const plan = await api.post(`/projects/${props.id}/plugins/plan`, body);
    if (plan.errors.length) {
      await messageDialog({ title: 'Cannot do that', text: plan.errors.join('\n'), icon: 'error' });
      return;
    }
    const rows = plan.actions
      .map((a) => `<li><b>${esc(a.op)}</b> ${esc(a.name)} <span style="opacity:.6">${esc(a.op === 'update' ? `${a.from} → ${a.version}` : (a.version ?? a.from))}${a.reason !== 'requested' ? ` · ${esc(a.reason)}` : ''}</span></li>`)
      .join('');
    const ok = await confirmDialog({
      title,
      html: `<ul style="text-align:left;list-style:none;font-family:var(--font-mono, monospace);font-size:.8rem;display:grid;gap:.25rem">${rows}</ul>${note ? `<p style="margin-top:.8rem">${esc(note)}</p>` : ''}`,
      confirmText,
      danger,
    });
    if (!ok) return;
    busy.value = 'start';
    const job = await api.post(`/projects/${props.id}/plugins`, body);
    router.push(`/jobs/${job.id}`);
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    busy.value = '';
  }
}

const install = () => change({ add: selected.value }, { title: `Install ${selected.value.length} plugin${selected.value.length === 1 ? '' : 's'}?`, confirmText: 'Install' });
const update = (names) => change({ update: names }, { title: names === 'all' ? 'Update all plugins?' : `Update ${names[0]}?`, confirmText: 'Update' });
const remove = (p) =>
  change(
    { remove: [p.name] },
    {
      title: `Remove ${p.name}?`,
      confirmText: 'Remove',
      danger: true,
      note: 'Only the plugin files are removed (a backup is kept by the plugin tool). Its database tables and Composer packages are NOT deleted.',
    },
  );

async function refresh() {
  busy.value = 'refresh';
  try {
    const job = await api.post(`/projects/${props.id}/plugins/refresh`);
    await new Promise((resolve) => {
      stopFollow = followJob(job.id, { onEnd: resolve });
    });
    await load();
    toast('Plugin sources refreshed');
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    busy.value = '';
  }
}

const prompt = (n) =>
  `Open ${project.value.dir}/${n.guide} and finish the setup steps for the "${n.plugin}" plugin. Studio already ran migrate, plugin:config:compile and the frontend build. Follow the project's CLAUDE.md rules (do not edit plugin files; site work goes into the client plugin). Report what you did.`;

async function copyPrompt(n) {
  try {
    await navigator.clipboard.writeText(prompt(n));
    toast('Prompt copied');
  } catch {
    await messageDialog({ title: 'Copy this prompt', text: prompt(n) });
  }
}

async function markDone(n) {
  try {
    await api.post(`/projects/${props.id}/plugins/setup/${encodeURIComponent(n.plugin)}/done`);
    await load();
  } catch (e) {
    toast(e.message, 'error');
  }
}
</script>

<template>
  <div v-if="loading" class="flex justify-center py-20"><span class="loading loading-spinner loading-lg text-primary"></span></div>
  <div v-else-if="error" class="alert alert-error alert-soft">{{ error }}</div>

  <template v-else>
    <RouterLink :to="`/projects/${id}`" class="link link-hover text-base-content/60 font-mono text-sm">← {{ project.full_name }}</RouterLink>
    <div class="mt-1 mb-6 flex flex-wrap items-center justify-between gap-3">
      <h1 class="page-title">Plugins</h1>
      <div class="flex flex-wrap gap-2">
        <button class="btn btn-ghost btn-sm font-mono" :disabled="!!busy" @click="refresh">
          <span v-if="busy === 'refresh'" class="loading loading-spinner loading-xs"></span> Check for updates
        </button>
        <button v-if="updates.length" class="btn btn-primary btn-sm font-mono" :disabled="!!busy" @click="update('all')">Update all ({{ updates.length }})</button>
      </div>
    </div>

    <div v-if="!data.source_ready" class="alert alert-warning alert-soft mb-6 font-mono text-sm">
      The org-plugins repository is not cached yet. Press "Check for updates" to clone it.
    </div>

    <!-- Setup guides still waiting for a human or Claude Code -->
    <section v-if="pending.length" class="card bg-base-100 mb-6">
      <div class="card-body">
        <h2 class="panel-title">Setup still to do</h2>
        <p class="text-base-content/60 text-sm">Studio installed these plugins, ran migrations and built the frontend. Their guides list steps only a person (or Claude Code) can do.</p>
        <ul class="divide-base-300 divide-y">
          <li v-for="n in pending" :key="n.plugin" class="flex flex-wrap items-center justify-between gap-3 py-2.5">
            <div class="min-w-0 flex-1">
              <div class="font-mono text-sm font-semibold">{{ n.plugin }} <span class="text-base-content/40 font-normal">{{ n.version }}</span></div>
              <div class="text-base-content/50 font-mono text-xs break-all">{{ n.guide }}</div>
            </div>
            <div class="flex gap-2">
              <button class="btn btn-outline btn-sm font-mono" @click="copyPrompt(n)">Copy prompt for Claude Code</button>
              <button class="btn btn-ghost btn-sm font-mono" @click="markDone(n)">Mark done</button>
            </div>
          </li>
        </ul>
      </div>
    </section>

    <!-- Installed -->
    <section class="card bg-base-100 mb-6">
      <div class="card-body">
        <h2 class="panel-title">Installed ({{ data.installed.length }})</h2>
        <p v-if="!data.installed.length" class="text-base-content/50 font-mono text-sm">No plugins installed.</p>
        <ul v-else class="divide-base-300 divide-y">
          <li v-for="p in data.installed" :key="p.name" class="flex items-center justify-between gap-4 py-2.5">
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2 font-mono text-sm">
                <span class="font-semibold">{{ p.name }}</span>
                <span class="text-base-content/50">{{ p.version }}</span>
                <span v-if="p.update_available" class="badge badge-warning badge-soft badge-sm font-mono">→ {{ p.latest }}</span>
                <span v-if="p.protected" class="badge badge-ghost badge-sm font-mono">required</span>
                <span v-if="p.status !== 'active'" class="badge badge-error badge-soft badge-sm font-mono">{{ p.status }}</span>
              </div>
              <div class="text-base-content/50 line-clamp-1 text-xs" :title="p.description">{{ p.description }}</div>
              <div v-if="p.required_by.length" class="text-base-content/40 font-mono text-xs">required by {{ p.required_by.join(', ') }}</div>
            </div>
            <div class="flex shrink-0 gap-2">
              <button v-if="p.update_available" class="btn btn-outline btn-sm font-mono" :disabled="!!busy" @click="update([p.name])">Update</button>
              <button
                class="btn btn-ghost btn-sm font-mono"
                :class="{ 'text-error': !p.protected && !p.required_by.length }"
                :disabled="!!busy || p.protected || p.required_by.length > 0"
                :title="p.protected ? 'This project type needs it' : p.required_by.length ? `Required by ${p.required_by.join(', ')}` : ''"
                @click="remove(p)"
              >
                Remove
              </button>
            </div>
          </li>
        </ul>
      </div>
    </section>

    <!-- Available -->
    <section class="card bg-base-100">
      <div class="card-body">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <h2 class="panel-title mb-0">Available ({{ available.length }})</h2>
          <div class="flex flex-wrap items-center gap-3">
            <label v-if="hiddenClient" class="label cursor-pointer gap-2 text-xs">
              <input v-model="showClient" type="checkbox" class="checkbox checkbox-xs" /> Show other sites' client plugins ({{ hiddenClient }})
            </label>
            <input v-model="search" type="search" placeholder="Search…" class="input input-sm w-48 font-mono" />
          </div>
        </div>
        <p v-if="!available.length" class="text-base-content/50 font-mono text-sm">Nothing to show.</p>
        <ul v-else class="divide-base-300 divide-y">
          <li v-for="p in available" :key="p.name">
            <label class="flex cursor-pointer items-start gap-3 py-2.5">
              <input v-model="selected" type="checkbox" :value="p.name" class="checkbox checkbox-primary checkbox-sm mt-0.5" />
              <span class="min-w-0">
                <span class="block font-mono text-sm"><span class="font-semibold">{{ p.name }}</span> <span class="text-base-content/50">{{ p.version }}</span></span>
                <span class="text-base-content/50 line-clamp-2 block text-xs">{{ p.description }}</span>
                <span v-if="p.requires.length" class="text-base-content/40 block font-mono text-xs">also needs {{ p.requires.join(', ') }}</span>
              </span>
            </label>
          </li>
        </ul>
        <div class="mt-2 flex justify-end">
          <button class="btn btn-primary btn-sm font-mono" :disabled="!selected.length || !!busy" @click="install">
            <span v-if="busy === 'plan' || busy === 'start'" class="loading loading-spinner loading-xs"></span> Install selected ({{ selected.length }})
          </button>
        </div>
      </div>
    </section>
  </template>
</template>
