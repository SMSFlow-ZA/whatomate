<script setup lang="ts">
withDefaults(
  defineProps<{ tone?: "neutral" | "success" | "warning" | "danger" }>(),
  {
    tone: "neutral",
  },
);
</script>

<template>
  <span class="inbox-badge inbox-status-badge" :data-tone="tone"><slot /></span>
</template>
