import { createRouter, createWebHistory } from 'vue-router';
import { webModules } from './modules.js';

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'dashboard', component: () => import('./pages/DashboardPage.vue') },
    { path: '/projects', name: 'projects', component: () => import('./pages/ProjectsPage.vue') },
    { path: '/projects/new', name: 'project-new', component: () => import('./pages/NewProjectPage.vue') },
    { path: '/projects/:id', name: 'project', component: () => import('./pages/ProjectPage.vue'), props: true },
    { path: '/projects/:id/plugins', name: 'project-plugins', component: () => import('./pages/ProjectPluginsPage.vue'), props: true },
    { path: '/jobs', name: 'jobs', component: () => import('./pages/JobsPage.vue') },
    { path: '/jobs/:id', name: 'job', component: () => import('./pages/JobPage.vue'), props: true },
    { path: '/settings', name: 'settings', component: () => import('./pages/SettingsPage.vue') },
    { path: '/:rest(.*)*', redirect: '/' },
  ],
});

// Routes added by modules are mounted at /m/<module>/<path>.
for (const mod of webModules) {
  for (const route of mod.routes ?? []) router.addRoute({ ...route, path: `/m/${mod.name}/${route.path}` });
}
