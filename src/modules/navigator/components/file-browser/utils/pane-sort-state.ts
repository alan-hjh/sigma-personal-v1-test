// SPDX-License-Identifier: GPL-3.0-or-later
import { inject, provide, shallowReactive, type InjectionKey } from 'vue';
import type { Tab } from '@/types/workspaces';
import type { NavigatorFolderSettings } from '@/types/user-settings';
import type { NavigatorSortSettingsPatch } from './file-browser-sort-columns';
import { normalizePathForComparison } from '@/utils/file-operation-paths';

type SortSnapshot = Pick<NavigatorFolderSettings, 'listSortColumn' | 'listSortDirection' | 'gridSortColumn' | 'gridSortDirection'>;

// Tab objects survive hiding a split, and are garbage-collected when closed.
// Path keys keep distinct folder preferences within the same pane.
const paneSorts = new WeakMap<Tab, Map<string, SortSnapshot>>();
const TAB_KEY: InjectionKey<() => Tab | undefined> = Symbol('FileBrowserSortTab');

export function providePaneSortTab(getTab: () => Tab | undefined): void {
  provide(TAB_KEY, getTab);
}

export function usePaneSortTab(): () => Tab | undefined {
  return inject(TAB_KEY, () => undefined);
}

function snapshot(settings: NavigatorFolderSettings): SortSnapshot {
  return {
    listSortColumn: settings.listSortColumn,
    listSortDirection: settings.listSortDirection,
    gridSortColumn: settings.gridSortColumn,
    gridSortDirection: settings.gridSortDirection,
  };
}

function getMap(tab: Tab) {
  let map = paneSorts.get(tab);

  if (!map) {
    map = shallowReactive(new Map<string, SortSnapshot>());
    paneSorts.set(tab, map);
  }

  return map;
}

export function resolvePaneSortSettings(
  tab: Tab | undefined,
  path: string,
  defaults: NavigatorFolderSettings,
): NavigatorFolderSettings {
  if (!tab || !path) return defaults;
  const key = normalizePathForComparison(path);
  const map = getMap(tab);
  const saved = map.get(key);
  return saved
    ? {
        ...defaults,
        ...saved,
      }
    : defaults;
}

export function setPaneSortSettings(
  tab: Tab,
  path: string,
  defaults: NavigatorFolderSettings,
  patch: NavigatorSortSettingsPatch,
): void {
  if (!path) return;
  const active = snapshot(resolvePaneSortSettings(tab, path, defaults));
  if (patch.listSortColumn !== undefined) active.listSortColumn = patch.listSortColumn;
  if (patch.listSortDirection !== undefined) active.listSortDirection = patch.listSortDirection;
  if (patch.gridSortColumn !== undefined) active.gridSortColumn = patch.gridSortColumn;
  if (patch.gridSortDirection !== undefined) active.gridSortDirection = patch.gridSortDirection;
  getMap(tab).set(normalizePathForComparison(path), active);
}

export function hasPaneSortSettings(tab: Tab | undefined, path: string): boolean {
  return Boolean(tab && getMap(tab).has(normalizePathForComparison(path)));
}

export function resetPaneSortSettings(tab: Tab | undefined, path: string): void {
  if (tab) getMap(tab).delete(normalizePathForComparison(path));
}
