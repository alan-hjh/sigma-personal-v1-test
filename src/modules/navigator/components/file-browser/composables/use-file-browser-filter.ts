// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import { onMounted, onUnmounted, ref, watch } from 'vue';
import type { Ref } from 'vue';
import type { Tab } from '@/types/workspaces';
import normalizePath from '@/utils/normalize-path';
import type { DismissalLayerType } from '@/stores/runtime/dismissal-layer';

type DismissalLayerStore = {
  registerLayer: (type: DismissalLayerType, dismiss: () => void, priority?: number, customId?: string) => string;
  unregisterLayer: (id: string) => void;
  layers: Map<string, { type: DismissalLayerType }>;
  hasLayerOfType: (type: DismissalLayerType) => boolean;
};

type GlobalSearchStore = {
  isOpen: boolean;
};

const FILTER_OPENING_KEY_PATTERN = /^[\p{L}\p{N}._-]$/u;
const FILTER_TYPING_KEY_PATTERN = /^[\p{L}\p{M}\p{N}\p{P}\p{S}]$/u;
const FILTER_TYPING_PAUSE_MS = 1000;

let lastFilterTypingTime = 0;

export function isFileBrowserFilterOpeningKey(key: string): boolean {
  return FILTER_OPENING_KEY_PATTERN.test(key);
}

// Space also opens quick view for the selected item, and the filter always selects its first
// match, so a space belongs to the filter only while the user is still typing.
export function isFileBrowserFilterTypingInProgress(): boolean {
  return Date.now() - lastFilterTypingTime < FILTER_TYPING_PAUSE_MS;
}

export function isFileBrowserFilterTypingKey(key: string): boolean {
  return FILTER_TYPING_KEY_PATTERN.test(key) || (key === ' ' && isFileBrowserFilterTypingInProgress());
}

export function useFileBrowserFilter(options: {
  dismissalLayerStore: DismissalLayerStore;
  globalSearchStore: GlobalSearchStore;
  currentPath?: Ref<string>;
  tab?: () => Tab | undefined;
  componentRef?: Ref<HTMLElement | null>;
  isDefaultPane?: boolean;
  isActivePane?: () => boolean;
}) {
  const filterQuery = ref(options.tab?.()?.filterQuery ?? '');
  const isFilterOpen = ref(Boolean(filterQuery.value));
  let restoredPath: string | null = options.tab?.()?.path ?? null;
  const shouldFocusFilterInput = ref(false);
  const filterDismissalLayerId = ref<string | null>(null);

  function closeFilter() {
    isFilterOpen.value = false;
    shouldFocusFilterInput.value = false;
    filterQuery.value = '';
    lastFilterTypingTime = 0;
  }

  function toggleFilter() {
    if (options.globalSearchStore.isOpen) {
      return;
    }

    isFilterOpen.value = !isFilterOpen.value;
  }

  function openFilter() {
    if (options.globalSearchStore.isOpen) {
      return;
    }

    shouldFocusFilterInput.value = false;
    isFilterOpen.value = true;
  }

  function focusFilter() {
    if (options.globalSearchStore.isOpen) {
      return;
    }

    shouldFocusFilterInput.value = true;
    isFilterOpen.value = true;
  }

  function clearFilterInputFocusRequest() {
    shouldFocusFilterInput.value = false;
  }

  function isCursorInsideTextField(): boolean {
    const activeElement = document.activeElement;

    if (!activeElement) {
      return false;
    }

    const tagName = activeElement.tagName.toLowerCase();
    const isTextInput = tagName === 'input' || tagName === 'textarea';
    const isContentEditable = (activeElement as HTMLElement).isContentEditable;

    return isTextInput || isContentEditable;
  }

  function isActiveInThisFileBrowserPane(): boolean {
    const rootEl = options.componentRef?.value;
    const activeElement = document.activeElement;
    const isActivePane = options.isActivePane?.() ?? (options.isDefaultPane ?? true);

    if (!rootEl) {
      return isActivePane;
    }

    if (activeElement && rootEl.contains(activeElement)) {
      return true;
    }

    const focusInAnyPane = Array.from(document.querySelectorAll('.file-browser')).some(
      paneEl => paneEl.contains(activeElement),
    );

    if (focusInAnyPane) {
      return false;
    }

    return isActivePane;
  }

  function hasBlockingRekaDismissableLayers(): boolean {
    const nodes = document.querySelectorAll('[data-dismissable-layer]');

    for (const node of nodes) {
      if (!node.closest('[data-file-browser-toolbar-filter-popover]')) {
        return true;
      }
    }

    return false;
  }

  function hasBlockingDismissalLayers(): boolean {
    for (const layer of options.dismissalLayerStore.layers.values()) {
      if (layer.type !== 'filter') {
        return true;
      }
    }

    return false;
  }

  function shouldApplyKeyToFilterQuery(event: KeyboardEvent): boolean {
    if (event.ctrlKey || event.altKey || event.metaKey || event.isComposing) {
      return false;
    }

    if (event.key === 'Backspace') {
      return isFilterOpen.value;
    }

    return isFilterOpen.value
      ? isFileBrowserFilterTypingKey(event.key)
      : isFileBrowserFilterOpeningKey(event.key);
  }

  function appendToFilterQuery(event: KeyboardEvent) {
    filterQuery.value += event.key;
    lastFilterTypingTime = Date.now();
    event.preventDefault();
  }

  function applyKeyToFilterQuery(event: KeyboardEvent) {
    if (event.key === 'Backspace') {
      filterQuery.value = filterQuery.value.slice(0, -1);
      event.preventDefault();
      return;
    }

    appendToFilterQuery(event);
  }

  function handleKeydownForFilter(event: KeyboardEvent) {
    if (isCursorInsideTextField() || options.globalSearchStore.isOpen) {
      return;
    }

    if (options.dismissalLayerStore.hasLayerOfType('drag') || event.defaultPrevented) {
      return;
    }

    // IME input needs a real input element rather than a synthetic key string.
    if ((event.key === 'Process' || event.isComposing) && isActiveInThisFileBrowserPane()
      && !hasBlockingDismissalLayers() && !hasBlockingRekaDismissableLayers()) {
      focusFilter();
      return;
    }

    const extendOpenFilter = isFilterOpen.value && shouldApplyKeyToFilterQuery(event);

    if (extendOpenFilter) {
      if (hasBlockingRekaDismissableLayers()) {
        return;
      }

      if (!isActiveInThisFileBrowserPane()) {
        return;
      }

      applyKeyToFilterQuery(event);
      return;
    }

    if (hasBlockingDismissalLayers()) {
      return;
    }

    if (hasBlockingRekaDismissableLayers()) {
      return;
    }

    if (shouldApplyKeyToFilterQuery(event)) {
      if (!isActiveInThisFileBrowserPane()) {
        return;
      }

      openFilter();
      appendToFilterQuery(event);
    }
  }

  watch(() => options.tab?.()?.id, () => {
    restoredPath = options.tab?.()?.path ?? null;
    filterQuery.value = options.tab?.()?.filterQuery ?? '';
    isFilterOpen.value = Boolean(filterQuery.value);
  }, { flush: 'sync' });

  watch(filterQuery, (query) => {
    const tab = options.tab?.();
    if (tab) tab.filterQuery = query;
  }, { flush: 'sync' });

  watch(isFilterOpen, (isOpen) => {
    if (isOpen) {
      filterDismissalLayerId.value = options.dismissalLayerStore.registerLayer(
        'filter',
        () => closeFilter(),
        100,
      );
    }
    else {
      if (filterDismissalLayerId.value) {
        options.dismissalLayerStore.unregisterLayer(filterDismissalLayerId.value);
        filterDismissalLayerId.value = null;
      }

      shouldFocusFilterInput.value = false;
      filterQuery.value = '';
    }
  }, { immediate: true });

  watch(() => options.globalSearchStore.isOpen, (isGlobalSearchOpen) => {
    if (isGlobalSearchOpen && isFilterOpen.value) {
      closeFilter();
    }
  });

  if (options.currentPath) {
    watch(options.currentPath, (newPath, oldPath) => {
      if (oldPath !== undefined && newPath !== oldPath) {
        // First directory load after switching tabs restores that tab's filter.
        if (restoredPath !== null && normalizePath(restoredPath) === normalizePath(newPath)) {
          restoredPath = null;
          return;
        }

        restoredPath = null;
        closeFilter();
      }
    });
  }

  function handleActiveFilterEscape(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented
      || !isFilterOpen.value || isCursorInsideTextField()
      || !isActiveInThisFileBrowserPane() || hasBlockingRekaDismissableLayers()
      || options.dismissalLayerStore.hasLayerOfType('drag')) {
      return;
    }

    closeFilter();
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  onMounted(() => {
    window.addEventListener('keydown', handleActiveFilterEscape, true);
    window.addEventListener('keydown', handleKeydownForFilter);
  });

  onUnmounted(() => {
    if (filterDismissalLayerId.value) {
      options.dismissalLayerStore.unregisterLayer(filterDismissalLayerId.value);
    }

    window.removeEventListener('keydown', handleActiveFilterEscape, true);
    window.removeEventListener('keydown', handleKeydownForFilter);
  });

  return {
    filterQuery,
    isFilterOpen,
    shouldFocusFilterInput,
    toggleFilter,
    openFilter,
    focusFilter,
    clearFilterInputFocusRequest,
    closeFilter,
  };
}
