// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import { computed } from 'vue';
import {
  hasPaneSortSettings, resetPaneSortSettings, resolvePaneSortSettings, setPaneSortSettings, usePaneSortTab,
} from '@/modules/navigator/components/file-browser/utils/pane-sort-state';
import type { NavigatorSortSettingsPatch } from '@/modules/navigator/components/file-browser/utils/file-browser-sort-columns';
import { useUserSettingsStore } from '@/stores/storage/user-settings';
import { clearNavigatorFolderSettings } from '@/modules/navigator/utils/persist-navigator-folder-settings';
import {
  hasNavigatorFolderSettings,
  resolveNavigatorFolderSettings,
} from '@/modules/navigator/utils/resolve-navigator-folder-settings';

export function useNavigatorFolderSettings(getActivePath: () => string | undefined) {
  const userSettingsStore = useUserSettingsStore();
  const activePath = computed(() => getActivePath() ?? '');
  const getTab = usePaneSortTab();
  const defaults = computed(() => resolveNavigatorFolderSettings(
    userSettingsStore.userSettings.navigator,
    activePath.value,
  ));
  const applied = computed(() => resolvePaneSortSettings(getTab(), activePath.value, defaults.value));
  const hasFolderSettings = computed(() => (
    Boolean(activePath.value)
    && (hasPaneSortSettings(getTab(), activePath.value)
      || hasNavigatorFolderSettings(userSettingsStore.userSettings.navigator, activePath.value))
  ));

  async function clearFolderSettings() {
    await clearNavigatorFolderSettings(activePath.value);
    resetPaneSortSettings(getTab(), activePath.value);
  }

  function persistPaneSort(patch: NavigatorSortSettingsPatch): boolean {
    const tab = getTab();
    if (!tab || !activePath.value) return false;
    setPaneSortSettings(tab, activePath.value, defaults.value, patch);
    return true;
  }

  return {
    applied,
    clearFolderSettings,
    hasFolderSettings,
    persistPaneSort,
  };
}
