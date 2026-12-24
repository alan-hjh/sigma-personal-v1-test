<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<script setup lang="ts">
import {
  computed, nextTick, onBeforeUnmount, ref, shallowRef, watch,
} from 'vue';
import { useI18n } from 'vue-i18n';
import type { DirEntry, DirContents } from '@/types/dir-entry';
import { getPathDisplayName } from '@/utils/normalize-path';
import { arePathsEquivalent } from '@/utils/file-operation-paths';
import { resolveDirectoryContents } from '@/utils/virtual-locations';
import { isAlwaysHiddenWindowsSystemEntry } from '@/utils/is-always-hidden-windows-system-entry';
import { buildDirectoryColumnPaths, createDirectoryColumnLoader } from './utils/directory-columns';

const props = defineProps<{
  currentPath: string;
  contents: DirContents | null;
  enabled: boolean;
  showHidden?: boolean;
}>();
const emit = defineEmits<{
  'update:enabled': [value: boolean];
  'navigate': [path: string];
  'reveal': [directory: string, path: string];
}>();
const { locale } = useI18n();
const zh = computed(() => locale.value.startsWith('zh') || locale.value === 'ch');
const labels = computed(() => zh.value
  ? {
      columns: '多级目录',
      error: '读取失败',
      retry: '重试',
      loading: '正在读取…',
      more: '显示更多',
    }
  : {
      columns: 'Directory columns',
      error: 'Read failed',
      retry: 'Retry',
      loading: 'Loading…',
      more: 'Show more',
    });
const icon = {
  expanded: '▾',
  collapsed: '▸',
  file: '·',
};
const viewport = ref<HTMLElement | null>(null);
const paths = computed(() => buildDirectoryColumnPaths(props.currentPath));
const ancestorEntries = shallowRef<Record<string, DirEntry[]>>({});
const errors = shallowRef<Record<string, string>>({});
const limits = ref<Record<string, number>>({});
const loader = createDirectoryColumnLoader(async (path) => {
  const result = await resolveDirectoryContents(path, {
    includeShortcutTargets: false,
    includeHardLinkCounts: false,
    includeItemCounts: false,
  }, 15000);
  return result.entries;
});

let loadGeneration = 0;

async function loadColumns() {
  const request = ++loadGeneration;
  loader.cancel();
  if (!props.enabled) return;
  // Keep shared ancestor results visible while refreshing all current ancestor columns.
  const ancestors = paths.value.slice(0, -1);
  ancestorEntries.value = Object.fromEntries(ancestors.filter(path => ancestorEntries.value[path]).map(path => [path, ancestorEntries.value[path]!]));
  errors.value = {};
  await nextTick();
  if (request !== loadGeneration) return;
  if (viewport.value) viewport.value.scrollLeft = viewport.value.scrollWidth;
  await loader.load(ancestors, (path, entries) => {
    ancestorEntries.value = {
      ...ancestorEntries.value,
      [path]: entries,
    };
  }, (path, error) => {
    errors.value = {
      ...errors.value,
      [path]: error instanceof Error ? error.message : String(error),
    };
  });
}

watch(() => [props.currentPath, props.enabled] as const, () => {
  void loadColumns();
}, { immediate: true });
onBeforeUnmount(() => {
  loadGeneration++;
  loader.cancel();
});

function sortedEntriesAt(path: string): DirEntry[] {
  const entries = arePathsEquivalent(path, props.currentPath) && props.contents && arePathsEquivalent(path, props.contents.path)
    ? props.contents.entries
    : ancestorEntries.value[path] ?? [];
  const sorted = entries.filter(entry => !isAlwaysHiddenWindowsSystemEntry(entry.path, entry.name)
    && (props.showHidden || (!entry.is_hidden && !entry.name.startsWith('.'))))
    .sort((a, b) => Number(b.is_dir) - Number(a.is_dir) || a.name.localeCompare(b.name, undefined, {
      numeric: true,
      sensitivity: 'base',
    }));
  return sorted;
}

const entriesByPath = computed(() => Object.fromEntries(paths.value.map(path => [path, sortedEntriesAt(path)])));

function entriesAt(path: string): DirEntry[] {
  return entriesByPath.value[path] ?? [];
}

function visibleEntries(path: string, nextPath: string | undefined): DirEntry[] {
  const entries = entriesAt(path);
  const visible = entries.slice(0, limits.value[path] ?? 200);
  const selected = nextPath && entries.find(entry => arePathsEquivalent(entry.path, nextPath));
  if (selected && !visible.includes(selected)) visible.unshift(selected);
  return visible;
}

function clickEntry(directory: string, entry: DirEntry) {
  if (entry.is_dir) emit('navigate', entry.path);
  else emit('reveal', directory, entry.path);
}
</script>

<template>
  <section class="directory-columns">
    <button
      type="button"
      class="directory-columns__toggle"
      :aria-expanded="enabled"
      @click="emit('update:enabled', !enabled)"
    >
      {{ enabled ? icon.expanded : icon.collapsed }} {{ labels.columns }}
    </button>
    <div
      v-if="enabled && paths.length"
      ref="viewport"
      class="directory-columns__viewport"
    >
      <section
        v-for="(path, index) in paths"
        :key="path"
        class="directory-columns__column"
      >
        <button
          type="button"
          class="directory-columns__heading"
          :title="path"
          @click="emit('navigate', path)"
        >
          {{ getPathDisplayName(path) || path }}
        </button>
        <div class="directory-columns__entries">
          <div
            v-if="errors[path]"
            class="directory-columns__message"
            :title="errors[path]"
          >
            {{ labels.error }}
            <button
              type="button"
              @click="loadColumns"
            >
              {{ labels.retry }}
            </button>
          </div>
          <div
            v-else-if="index < paths.length - 1 && !ancestorEntries[path]"
            class="directory-columns__message"
          >
            {{ labels.loading }}
          </div>
          <button
            v-for="entry in visibleEntries(path, paths[index + 1])"
            :key="entry.path"
            type="button"
            class="directory-columns__entry"
            :class="{ 'directory-columns__entry--ancestor': paths[index + 1] && arePathsEquivalent(entry.path, paths[index + 1]!) }"
            :title="entry.path"
            @click="clickEntry(path, entry)"
          >
            <span aria-hidden="true">{{ entry.is_dir ? icon.collapsed : icon.file }}</span>
            <span>{{ entry.name }}</span>
          </button>
          <button
            v-if="entriesAt(path).length > (limits[path] ?? 200)"
            type="button"
            @click="limits[path] = (limits[path] ?? 200) + 200"
          >
            {{ labels.more }}
          </button>
        </div>
      </section>
    </div>
  </section>
</template>

<style scoped>
.directory-columns {
  min-height: 0;
  flex-shrink: 0;
  border-bottom: 1px solid hsl(var(--border));
}

.directory-columns__toggle {
  padding: 3px 8px;
  font-size: 12px;
}

.directory-columns__viewport {
  display: flex;
  overflow: auto hidden;
  max-height: min(22vh, 190px);
}

.directory-columns__column {
  display: flex;
  width: 164px;
  min-height: 90px;
  flex: 0 0 164px;
  flex-direction: column;
  border-right: 1px solid hsl(var(--border));
}

.directory-columns__heading {
  overflow: hidden;
  flex-shrink: 0;
  padding: 4px 8px;
  border-bottom: 1px solid hsl(var(--border));
  font-weight: 600;
  text-align: left;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.directory-columns__entries {
  overflow: hidden auto;
  min-height: 0;
}

.directory-columns__entry {
  display: flex;
  width: 100%;
  align-items: center;
  padding: 3px 8px;
  gap: 4px;
  text-align: left;
  white-space: nowrap;
}

.directory-columns__entry span:last-child {
  overflow: hidden;
  text-overflow: ellipsis;
}

.directory-columns__entry:hover,
.directory-columns__entry:focus-visible,
.directory-columns__entry--ancestor {
  background: hsl(var(--primary) / 18%);
}

.directory-columns__message {
  padding: 6px 8px;
  font-size: 12px;
}
</style>
