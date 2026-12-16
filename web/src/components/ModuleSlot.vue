<script setup>
import { computed } from 'vue';
import { slotItems } from '@/modules.js';

const props = defineProps({ name: { type: String, required: true }, project: { type: Object, default: null } });
const items = computed(() => slotItems(props.name, props.project));
</script>

<template>
  <component :is="item.component" v-for="(item, i) in items" :key="`${item.module}-${i}`" :project="project" />
</template>
