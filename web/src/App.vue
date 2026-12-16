<script setup>
import { ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { t } from '@/i18n.js';
import { moduleNav } from '@/modules.js';

const route = useRoute();
const isActive = (to) => (to === '/' ? route.path === '/' : route.path === to || route.path.startsWith(`${to}/`));

// Core items first, then the ones modules add (Settings stays last).
const CORE_NAV = [
  { to: '/', label: t('nav.dashboard'), icon: 'M3 12l9-9 9 9M5 10v10h14V10' },
  { to: '/projects', label: t('nav.projects'), icon: 'M3 7h6l2 2h10v10H3z' },
  { to: '/jobs', label: t('nav.jobs'), icon: 'M4 6h16M4 12h16M4 18h10' },
];
const SETTINGS_NAV = { to: '/settings', label: t('nav.settings'), icon: 'M4 7h9m4 0h3M4 17h3m4 0h9M15 5v4M9 15v4' };
const NAV = [...CORE_NAV, ...moduleNav, SETTINGS_NAV];

// daisyUI drawer: checked = open (full width), unchecked = icon rail on desktop / hidden on mobile.
// On desktop the choice is remembered; on mobile the drawer always starts closed.
const STORAGE_KEY = 'studio.sidebarOpen';
const desktop = window.matchMedia('(min-width: 1024px)');
const open = ref(desktop.matches && localStorage.getItem(STORAGE_KEY) !== '0');
watch(open, (v) => {
  if (desktop.matches) localStorage.setItem(STORAGE_KEY, v ? '1' : '0');
});
</script>

<template>
  <div class="drawer lg:drawer-open">
    <input id="nav-drawer" v-model="open" type="checkbox" class="drawer-toggle" />
    <div class="drawer-content min-h-screen">
      <div class="navbar bg-base-100 border-base-300 border-b lg:hidden">
        <label for="nav-drawer" class="btn btn-ghost btn-square" aria-label="Open menu">
          <svg class="size-6" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
        </label>
        <span class="font-mono font-bold">webrium<span class="text-primary">/studio</span></span>
      </div>
      <main :class="$route.meta.wide ? 'p-3 lg:p-4' : 'mx-auto max-w-6xl p-4 lg:p-8'">
        <RouterView />
      </main>
    </div>
    <div class="drawer-side is-drawer-close:overflow-visible z-20">
      <label for="nav-drawer" class="drawer-overlay" aria-label="Close menu"></label>
      <aside class="bg-base-100/80 border-base-300 is-drawer-close:lg:w-16 is-drawer-open:w-60 flex min-h-full flex-col items-start border-r backdrop-blur">
        <div class="is-drawer-close:lg:hidden px-5 py-6">
          <div class="font-mono text-lg font-bold tracking-tight">webrium<span class="text-primary">/studio</span><span class="caret"></span></div>
          <div class="text-base-content/50 mt-1 font-mono text-xs">local site builder</div>
        </div>
        <div class="text-primary is-drawer-open:hidden hidden w-full justify-center py-6 font-mono text-lg font-bold lg:flex">w/</div>
        <ul class="menu w-full grow gap-1 px-3 font-mono text-sm">
          <li v-for="item in NAV" :key="item.to">
            <RouterLink
              :to="item.to"
              :class="[{ 'menu-active': isActive(item.to) }, 'is-drawer-close:lg:tooltip is-drawer-close:lg:tooltip-right']"
              :data-tip="item.label"
              :aria-label="item.label"
            >
              <svg class="size-4 shrink-0" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><path :d="item.icon" /></svg>
              <span class="is-drawer-close:lg:hidden">{{ item.label }}</span>
            </RouterLink>
          </li>
        </ul>
        <!-- Minimize / expand: pinned to the bottom of the sidebar (desktop only) -->
        <div class="menu hidden w-full px-3 pb-3 font-mono text-sm lg:block">
          <label
            for="nav-drawer"
            class="btn btn-ghost is-drawer-close:tooltip is-drawer-close:tooltip-right w-full justify-start gap-2 font-normal"
            :data-tip="t('nav.expand')"
            :aria-label="open ? t('nav.collapse') : t('nav.expand')"
          >
            <svg class="is-drawer-close:rotate-180 size-4 shrink-0 transition-transform" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6" /></svg>
            <span class="is-drawer-close:hidden">{{ t('nav.collapse') }}</span>
          </label>
        </div>
      </aside>
    </div>
  </div>
</template>
