<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<script setup lang="ts">
import { computed } from 'vue';
import type { DirEntry } from '@/types/dir-entry';
import { useUserSettingsStore } from '@/stores/storage/user-settings';
import { getFolderDisplay } from '@/modules/navigator/utils/display-customizations';

const props = defineProps<{ entry: DirEntry }>();
const settings = useUserSettingsStore();
const display = computed(() => getFolderDisplay(settings.userSettings.navigator.folderDisplayCustomizations, props.entry));
</script>

<template>
  <span
    class="folder-display-name"
    :title="props.entry.path"
  >
    <span
      v-if="display.color"
      class="folder-display-name__color"
      :style="{ backgroundColor: display.color }"
      aria-hidden="true"
    />
    <span>{{ display.alias || props.entry.name }}</span>
    <small v-if="display.alias && display.alias !== props.entry.name"> ({{ props.entry.name }})</small>
  </span>
</template>

<style scoped>
.folder-display-name__color {
  display: inline-block;
  width: 0.625rem;
  height: 0.625rem;
  border: 1px solid hsl(var(--foreground) / 25%);
  border-radius: 50%;
  margin-inline-end: 0.375rem;
}
</style>
