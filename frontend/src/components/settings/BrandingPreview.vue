<script setup lang="ts">
import { computed } from 'vue'
import { brandPalette } from '@/utils/branding'
const props = defineProps<{
  name: string
  accent: string
  logo: string
  favicon: string
}>()
const palette = computed(() => brandPalette(props.accent))
</script>
<template>
  <section class="min-w-0 space-y-4" aria-labelledby="branding-preview-title">
    <div>
      <h2
        id="branding-preview-title"
        class="text-base font-semibold text-foreground"
      >
        Preview before saving
      </h2>
      <p class="mt-1 text-sm text-muted-foreground">
        Only these previews show your unsaved changes.
      </p>
    </div>
    <article
      v-for="mode in ['light', 'dark']"
      :key="mode"
      :aria-label="`${mode} branding preview`"
      class="overflow-hidden rounded-xl border"
      :style="{
        background: mode === 'light' ? '#f0f3f6' : '#101822',
        color: mode === 'light' ? '#073756' : '#fafafa',
        borderColor: mode === 'light' ? '#d5e1e8' : '#374151',
      }"
    >
      <header
        class="flex min-w-0 items-center gap-3 border-b p-4"
        :style="{ borderColor: mode === 'light' ? '#d5e1e8' : '#374151' }"
      >
        <img
          :src="logo"
          alt="Logo preview"
          class="h-9 max-w-[112px] shrink-0 rounded bg-white p-1 object-contain"
        /><span
          class="min-w-0 break-words text-sm font-semibold [overflow-wrap:anywhere]"
          >{{ name || 'Your workspace' }}</span
        ><img
          :src="favicon"
          alt="Browser icon preview"
          class="ml-auto h-6 w-6 shrink-0 rounded bg-white p-0.5 object-contain"
        />
      </header>
      <div class="space-y-4 p-5">
        <p
          class="text-sm font-medium"
          :style="{
            color: mode === 'light' ? palette.lightText : palette.darkText,
          }"
        >
          {{ mode === 'light' ? 'Light preview' : 'Dark preview' }}
        </p>
        <h3 class="break-words text-lg font-semibold [overflow-wrap:anywhere]">
          Welcome to {{ name || 'your workspace' }}
        </h3>
        <p
          class="text-sm"
          :style="{ color: mode === 'light' ? '#476277' : '#b5c3d0' }"
        >
          Connect with customers and manage your team.
        </p>
        <div class="flex flex-wrap items-center gap-4">
          <span
            class="inline-flex min-h-10 items-center rounded-lg px-4 py-2 text-sm font-medium"
            :style="{ background: palette.accent, color: palette.foreground }"
            >Continue</span
          ><span
            class="text-sm underline underline-offset-2"
            :style="{
              color: mode === 'light' ? palette.lightText : palette.darkText,
            }"
            >View conversations</span
          >
        </div>
      </div>
    </article>
    <p class="text-sm leading-relaxed text-muted-foreground">
      Images are previewed locally until saved. Light/dark preferences and
      layout stay the same. Preview controls are examples.
    </p>
  </section>
</template>
