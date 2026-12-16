<script setup>
import { onMounted, onUnmounted, ref } from 'vue';
import { api } from '@/api.js';
import StatusBadge from '@/components/StatusBadge.vue';
import ProjectIcon from '@/components/ProjectIcon.vue';

const projects = ref(null);
const error = ref('');
let timer;

async function load() {
  try {
    projects.value = await api.get('/projects');
    error.value = '';
  } catch (e) {
    error.value = e.message;
  }
}

onMounted(() => {
  load();
  timer = setInterval(load, 3000);
});
onUnmounted(() => clearInterval(timer));
</script>

<template>
  <div class="mb-6 flex flex-wrap items-center justify-between gap-3">
    <h1 class="page-title">Projects</h1>
    <RouterLink to="/projects/new" class="btn btn-primary btn-sm font-mono">+ New project</RouterLink>
  </div>

  <div v-if="error" class="alert alert-error alert-soft mb-4">{{ error }}</div>
  <div v-if="!projects && !error" class="flex justify-center py-20"><span class="loading loading-spinner loading-lg text-primary"></span></div>

  <div v-else-if="projects && !projects.length" class="card bg-base-100">
    <div class="card-body items-center py-16 text-center">
      <h2 class="panel-title">No projects yet</h2>
      <p class="text-base-content/60 max-w-md text-sm">Create your first site: Studio installs the framework, plugins and database for you.</p>
      <RouterLink to="/projects/new" class="btn btn-primary btn-sm mt-2 font-mono">+ New project</RouterLink>
    </div>
  </div>

  <div v-else class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
    <RouterLink
      v-for="p in projects"
      :key="p.id"
      :to="`/projects/${p.id}`"
      class="card bg-base-100 hover:border-primary/50 transition-colors"
    >
      <div class="card-body gap-3">
        <div class="flex items-start gap-3">
          <ProjectIcon :project="p" />
          <div class="min-w-0 flex-1">
            <div class="truncate font-semibold" dir="auto">{{ p.full_name }}</div>
            <div class="text-base-content/50 truncate font-mono text-xs">{{ p.short_name }}</div>
          </div>
          <StatusBadge :status="p.status" />
        </div>
        <div class="text-base-content/60 flex items-center justify-between font-mono text-xs">
          <span class="flex items-center gap-1.5">
            <span class="size-1.5 rounded-full" :class="p.dev.running ? 'bg-success' : 'bg-base-content/30'"></span>
            {{ p.dev.running ? 'dev server running' : 'dev server stopped' }}
          </span>
          <span>:{{ p.port }}</span>
        </div>
      </div>
    </RouterLink>
  </div>
</template>
