<!-- SPDX-License-Identifier: GPL-3.0-or-later
License: GNU GPLv3 or later. See the license file in the project root for more information.
Copyright © 2021 - present Aleksey Hoffman. All rights reserved.
-->

<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { Button } from '@/components/ui/button';
import { useInit } from '@/composables/use-init';
import { WindowAppLayout, WindowQuickViewLayout } from '@/layouts';

const route = useRoute();
const { init, initializationError } = useInit();
const { t } = useI18n();

function reloadAfterError() {
  window.location.reload();
}

const layoutComponent = computed(() => {
  if (route.meta.layout === 'quick-view') {
    return WindowQuickViewLayout;
  }

  return WindowAppLayout;
});

init();
</script>

<template>
  <component :is="layoutComponent" />
  <div
    v-if="initializationError"
    class="startup-error"
    role="alert"
  >
    <div>
      <strong>{{ t('error') }}</strong>
      <p>{{ initializationError }}</p>
    </div>
    <Button
      variant="secondary"
      @click="reloadAfterError"
    >
      {{ t('fileBrowser.refresh') }}
    </Button>
  </div>
</template>

<style>
#app {
  display: flex;
  height: 100vh;
  background-color: hsl(var(--background-3));
}

.startup-error {
  position: fixed;
  z-index: 9999;
  right: 1rem;
  bottom: 1rem;
  left: 1rem;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 1rem;
  border: 1px solid hsl(var(--destructive));
  border-radius: .75rem;
  background-color: hsl(var(--background-2));
  color: hsl(var(--foreground));
  gap: 1rem;
}

.startup-error p {
  margin: .3rem 0 0;
  overflow-wrap: anywhere;
}
</style>
