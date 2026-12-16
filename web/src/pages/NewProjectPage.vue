<script setup>
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { api } from '@/api.js';

const router = useRouter();

const shortName = ref('');
const fullName = ref('');
const icon = ref(null); // { dataUrl, name }
const iconError = ref('');
const projectsDir = ref('');
const types = ref([]);
const typeId = ref('');
const error = ref('');
const submitting = ref(false);

const SHORT_NAME = /^[A-Za-z][A-Za-z0-9]{1,31}$/;
const shortOk = computed(() => SHORT_NAME.test(shortName.value.trim()));
const shortHint = computed(() => shortName.value && !shortOk.value);
const canSubmit = computed(() => shortOk.value && fullName.value.trim().length > 0 && !submitting.value);

// Names derived by the server from the short name (see server/projects/names.js).
const derived = computed(() => {
  const short = shortName.value.trim();
  if (!shortOk.value) return null;
  const slug = short.toLowerCase();
  return {
    folder: `${projectsDir.value.replace(/\/$/, '')}/${slug}`,
    database: slug,
  };
});

const selectedType = computed(() => types.value.find((t) => t.id === typeId.value));

onMounted(async () => {
  try {
    projectsDir.value = (await api.get('/settings')).values.projects_dir;
    const pt = await api.get('/project-types');
    types.value = pt.types;
    typeId.value = pt.default;
  } catch (e) {
    error.value = e.message;
  }
});

function pickIcon(event) {
  iconError.value = '';
  icon.value = null;
  const file = event.target.files?.[0];
  if (!file) return;
  if (file.type !== 'image/png') {
    iconError.value = 'The icon must be a PNG file.';
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      if (img.naturalWidth !== 512 || img.naturalHeight !== 512) {
        iconError.value = `The icon must be exactly 512x512 pixels (this one is ${img.naturalWidth}x${img.naturalHeight}).`;
        return;
      }
      icon.value = { dataUrl: reader.result, name: file.name };
    };
    img.onerror = () => (iconError.value = 'This file could not be read as an image.');
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
}

function clearIcon() {
  icon.value = null;
  iconError.value = '';
  const input = document.getElementById('icon-input');
  if (input) input.value = '';
}

async function submit() {
  submitting.value = true;
  error.value = '';
  try {
    const { project } = await api.post('/projects', {
      short_name: shortName.value.trim(),
      full_name: fullName.value.trim(),
      icon: icon.value?.dataUrl,
      type: typeId.value || undefined,
    });
    router.push(`/projects/${project.id}`);
  } catch (e) {
    error.value = e.message;
    submitting.value = false;
  }
}
</script>

<template>
  <RouterLink to="/projects" class="link link-hover text-base-content/60 font-mono text-sm">← Projects</RouterLink>
  <h1 class="page-title mb-6">New project</h1>

  <div v-if="error" class="alert alert-error alert-soft mb-4">{{ error }}</div>

  <form class="grid gap-6 lg:grid-cols-5" @submit.prevent="submit">
    <section class="card bg-base-100 lg:col-span-3">
      <div class="card-body gap-4">
        <fieldset v-if="types.length > 1" class="fieldset">
          <legend class="fieldset-legend">Project type</legend>
          <div class="grid gap-2 sm:grid-cols-2">
            <label
              v-for="t in types"
              :key="t.id"
              class="rounded-box border-base-300 hover:border-primary/50 flex cursor-pointer items-start gap-3 border p-3"
              :class="{ 'border-primary bg-primary/5': typeId === t.id }"
            >
              <input v-model="typeId" type="radio" name="type" :value="t.id" class="radio radio-primary radio-sm mt-0.5" />
              <span class="min-w-0">
                <span class="block text-sm font-semibold">{{ t.title }}</span>
                <span class="text-base-content/60 block text-xs">{{ t.description }}</span>
              </span>
            </label>
          </div>
        </fieldset>

        <h2 class="panel-title">Brand</h2>

        <fieldset class="fieldset">
          <legend class="fieldset-legend">Short name</legend>
          <input v-model="shortName" type="text" class="input w-full font-mono" :class="{ 'input-error': shortHint }" placeholder="ShahAsal" autocomplete="off" spellcheck="false" maxlength="32" autofocus />
          <p class="label whitespace-normal" :class="{ 'text-error': shortHint }">
            Short English name: letters and digits only, starting with a letter (2-32). It names the folder, database and plugin.
          </p>
        </fieldset>

        <fieldset class="fieldset">
          <legend class="fieldset-legend">Full name</legend>
          <input v-model="fullName" type="text" dir="auto" class="input w-full" placeholder="Shah Asal Honey Shop" autocomplete="off" maxlength="80" />
          <p class="label whitespace-normal">The brand's display name, in any language. Used for the site title and email sender.</p>
        </fieldset>

        <fieldset class="fieldset">
          <legend class="fieldset-legend">Icon <span class="text-base-content/40">(optional)</span></legend>
          <div class="flex items-center gap-4">
            <div class="rounded-box border-base-300 bg-base-200 flex size-20 shrink-0 items-center justify-center overflow-hidden border border-dashed">
              <img v-if="icon" :src="icon.dataUrl" alt="Icon preview" class="size-full object-cover" />
              <span v-else class="text-base-content/30 font-mono text-xs">512px</span>
            </div>
            <div class="min-w-0 flex-1">
              <input id="icon-input" type="file" accept="image/png" class="file-input file-input-sm w-full font-mono" @change="pickIcon" />
              <p class="label mt-1 whitespace-normal" :class="{ 'text-error': iconError }">
                {{ iconError || 'PNG, exactly 512x512 pixels.' }}
              </p>
              <button v-if="icon" type="button" class="btn btn-ghost btn-xs mt-1 font-mono" @click="clearIcon">Remove icon</button>
            </div>
          </div>
        </fieldset>

        <div class="card-actions mt-2 justify-end">
          <RouterLink to="/projects" class="btn btn-ghost btn-sm font-mono">Cancel</RouterLink>
          <button type="submit" class="btn btn-primary btn-sm font-mono" :disabled="!canSubmit">
            <span v-if="submitting" class="loading loading-spinner loading-xs"></span>
            Create project
          </button>
        </div>
      </div>
    </section>

    <section class="card bg-base-100 h-fit lg:col-span-2">
      <div class="card-body gap-3">
        <h2 class="panel-title">What will be created</h2>
        <dl v-if="derived" class="space-y-2 font-mono text-xs">
          <div><dt class="text-base-content/50">folder</dt><dd class="break-all">{{ derived.folder }}</dd></div>
          <div><dt class="text-base-content/50">database</dt><dd>{{ derived.database }}</dd></div>
          <div v-if="selectedType"><dt class="text-base-content/50">type</dt><dd>{{ selectedType.title }}</dd></div>
        </dl>
        <p v-else class="text-base-content/50 font-mono text-xs">Enter a short name to preview.</p>
        <p class="text-base-content/60 text-sm">
          {{ selectedType?.description }} Studio installs the framework and plugins, creates and migrates the database, builds the frontend and starts a dev server. It stops with a clear error if the folder or database already exists.
        </p>
      </div>
    </section>
  </form>
</template>
