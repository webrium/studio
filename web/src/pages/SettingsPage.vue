<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { api } from '@/api.js';
import { t } from '@/i18n.js';
import RepositoriesCard from '@/components/RepositoriesCard.vue';

const GROUP_ORDER = ['general', 'repos', 'plugins', 'database', 'tools'];
const modules = ref([]);

const schema = ref([]);
const form = reactive({});
const original = ref({});
const secretSet = reactive({});
const loading = ref(true);
const saving = ref(false);
const message = ref(null);

// Core groups first, then the groups modules add (in the order they appear).
const groups = computed(() => {
  const names = [...GROUP_ORDER, ...new Set(schema.value.map((s) => s.group).filter((g) => !GROUP_ORDER.includes(g)))];
  return names
    .map((name) => {
      const items = schema.value.filter((s) => s.group === name);
      return { name, items, title: items.find((i) => i.group_label)?.group_label ?? t(`group.${name}`, name) };
    })
    .filter((g) => g.items.length);
});

function fill(values) {
  for (const def of schema.value) {
    const v = values[def.key];
    if (def.type === 'secret') {
      secretSet[def.key] = v?.set;
      form[def.key] = '';
    } else {
      form[def.key] = def.type === 'list' ? v.join(', ') : v;
    }
  }
  original.value = JSON.parse(JSON.stringify(form));
}

async function load() {
  const data = await api.get('/settings');
  schema.value = data.schema;
  fill(data.values);
  modules.value = await api.get('/modules');
  loading.value = false;
}

const dirtyPatch = computed(() => {
  const patch = {};
  for (const def of schema.value) {
    if (def.type === 'secret') {
      if (form[def.key] !== '') patch[def.key] = form[def.key];
    } else if (form[def.key] !== original.value[def.key]) {
      patch[def.key] = form[def.key];
    }
  }
  return patch;
});

async function save(patch = dirtyPatch.value) {
  saving.value = true;
  message.value = null;
  try {
    const { values } = await api.put('/settings', patch);
    fill(values);
    message.value = { type: 'success', text: 'Settings saved.' };
  } catch (e) {
    message.value = { type: 'error', text: e.message };
  } finally {
    saving.value = false;
  }
}

onMounted(() => load().catch((e) => (message.value = { type: 'error', text: e.message })));
</script>

<template>
  <div class="mb-6 flex flex-wrap items-center justify-between gap-3">
    <h1 class="page-title">Settings</h1>
    <button class="btn btn-primary btn-sm font-mono" :disabled="saving || !Object.keys(dirtyPatch).length" @click="save()">
      <span v-if="saving" class="loading loading-spinner loading-xs"></span>
      Save changes
    </button>
  </div>

  <div v-if="message" class="alert alert-soft mb-4" :class="message.type === 'error' ? 'alert-error' : 'alert-success'">{{ message.text }}</div>
  <div v-if="loading" class="flex justify-center py-20"><span class="loading loading-spinner loading-lg text-primary"></span></div>

  <form v-else class="space-y-6" @submit.prevent="save()">
    <section v-for="group in groups" :key="group.name" class="card bg-base-100">
      <div class="card-body">
        <h2 class="panel-title">{{ group.title }}</h2>
        <div class="grid gap-x-6 gap-y-4 md:grid-cols-2">
          <fieldset v-for="def in group.items" :key="def.key" class="fieldset">
            <legend class="fieldset-legend">{{ def.label ?? t(`setting.${def.key}`) }}</legend>

            <div v-if="def.type === 'secret'" class="join w-full">
              <input
                v-model="form[def.key]"
                type="password"
                autocomplete="new-password"
                class="input join-item w-full font-mono text-sm"
                :placeholder="secretSet[def.key] ? '•••••••• saved, type to replace' : 'not set'"
              />
              <button v-if="secretSet[def.key]" type="button" class="btn join-item font-mono" @click="save({ [def.key]: '' })">Clear</button>
            </div>
            <input
              v-else
              v-model="form[def.key]"
              :type="def.type === 'number' ? 'number' : 'text'"
              class="input w-full font-mono text-sm"
              :placeholder="Array.isArray(def.default) ? def.default.join(', ') : String(def.default ?? '')"
            />
            <p v-if="def.help || t(`setting.${def.key}.help`, '')" class="label whitespace-normal">{{ def.help ?? t(`setting.${def.key}.help`) }}</p>
          </fieldset>
        </div>
      </div>
    </section>
  </form>

  <RepositoriesCard v-if="!loading" />

  <section v-if="!loading" class="card bg-base-100 mt-6">
    <div class="card-body">
      <h2 class="panel-title">Modules</h2>
      <p v-if="!modules.length" class="text-base-content/50 font-mono text-sm">No modules installed.</p>
      <ul v-else class="divide-base-300 divide-y">
        <li v-for="m in modules" :key="m.name" class="flex items-start gap-3 py-2.5">
          <span class="badge badge-sm mt-0.5 w-20 shrink-0 justify-start font-mono" :class="m.status === 'loaded' ? 'badge-success badge-soft' : 'badge-error badge-soft'">{{ m.status }}</span>
          <div class="min-w-0">
            <div class="text-sm font-medium">{{ m.title }} <span class="text-base-content/40 font-mono text-xs">{{ m.name }} {{ m.version }}</span></div>
            <div v-if="m.error" class="text-error mt-0.5 font-mono text-xs break-words">{{ m.error }}</div>
            <div v-else class="text-base-content/60 text-xs">{{ m.description }}</div>
          </div>
        </li>
      </ul>
    </div>
  </section>
</template>
