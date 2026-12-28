<script setup lang="ts">
defineProps<{
  label: string;
  items: { key: string; label: string; count: number; tone?: string }[];
}>();
</script>
<template>
  <dl class="inbox-summary" :data-count="items.length" :aria-label="label">
    <div
      v-for="item in items"
      :key="item.key"
      :data-tone="item.count > 0 ? item.tone : undefined"
    >
      <dt>{{ item.label }}</dt>
      <dd>{{ item.count }}</dd>
    </div>
  </dl>
</template>
