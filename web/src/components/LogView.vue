<script setup>
import { nextTick, ref, watch } from 'vue';

const props = defineProps({ logs: { type: Array, required: true } });

const box = ref(null);
const stick = ref(true);

const STREAM_CLASS = {
  cmd: 'text-primary',
  stderr: 'text-warning/80',
  warn: 'text-warning',
  error: 'text-error',
};

function onScroll() {
  const el = box.value;
  stick.value = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
}

watch(
  () => props.logs.length,
  async () => {
    if (!stick.value) return;
    await nextTick();
    box.value && (box.value.scrollTop = box.value.scrollHeight);
  },
);
</script>

<template>
  <div
    ref="box"
    class="bg-neutral text-neutral-content border-base-300 h-[28rem] overflow-auto rounded-box border p-3 font-mono text-xs leading-5"
    @scroll="onScroll"
  >
    <div v-if="!logs.length" class="opacity-50">No output yet.</div>
    <div v-for="row in logs" :key="row.id" class="break-all whitespace-pre-wrap" :class="STREAM_CLASS[row.stream]">{{ row.line }}</div>
  </div>
</template>
