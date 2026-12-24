<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<script setup lang="ts">
import { ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { DirEntry } from '@/types/dir-entry';
import { useUserSettingsStore } from '@/stores/storage/user-settings';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { getFolderDisplay, updateFolderDisplay } from '@/modules/navigator/utils/display-customizations';

const props = defineProps<{ entry: DirEntry | null }>();
const open = defineModel<boolean>('open', { required: true });
const settings = useUserSettingsStore();
const { t } = useI18n();
const alias = ref('');
const color = ref('#2563eb');
const useColor = ref(false);

watch(() => [open.value, props.entry] as const, ([visible, entry]) => {
  if (visible && entry) {
    const display = getFolderDisplay(settings.userSettings.navigator.folderDisplayCustomizations, entry);
    alias.value = display.alias ?? '';
    color.value = display.color ?? '#2563eb';
    useColor.value = Boolean(display.color);
  }
}, { immediate: true });

async function save(reset = false) {
  if (!props.entry) return;
  const next = updateFolderDisplay(settings.userSettings.navigator.folderDisplayCustomizations, props.entry, reset
    ? {}
    : {
        alias: alias.value,
        color: useColor.value ? color.value : undefined,
      });
  await settings.set('navigator.folderDisplayCustomizations', next);
  open.value = false;
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent>
      <DialogHeader>
        <DialogTitle>{{ t('personalDisplay.title') }}</DialogTitle>
      </DialogHeader>
      <p class="display-dialog__hint">
        {{ t('personalDisplay.hint') }}
      </p>
      <p class="display-dialog__path">
        {{ props.entry?.path }}
      </p>
      <form @submit.prevent="save()">
        <label>
          {{ t('personalDisplay.alias') }}
          <Input
            v-model="alias"
            maxlength="120"
          />
        </label>
        <div class="display-dialog__row">
          <label>
            <input
              v-model="useColor"
              type="checkbox"
            >
            {{ t('personalDisplay.color') }}
          </label>
          <input
            v-model="color"
            type="color"
            :disabled="!useColor"
            :aria-label="t('personalDisplay.color')"
          >
        </div>
        <div class="display-dialog__row">
          <Button
            type="button"
            variant="outline"
            @click="save(true)"
          >
            {{ t('personalDisplay.reset') }}
          </Button>
          <Button type="submit">
            {{ t('save') }}
          </Button>
        </div>
      </form>
    </DialogContent>
  </Dialog>
</template>

<style scoped>
.display-dialog__hint, .display-dialog__path { overflow-wrap: anywhere; }

.display-dialog__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  margin-block: 1rem;
}
</style>
