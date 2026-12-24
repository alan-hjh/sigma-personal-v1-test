// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See LICENSE.md.
import type { FolderDisplayCustomization } from '@/types/user-settings';
import type { DirEntry } from '@/types/dir-entry';
import { normalizePathForComparison } from '@/utils/file-operation-paths';
import { isVirtualLocationPath } from '@/utils/virtual-locations';

export type FolderDisplay = Omit<FolderDisplayCustomization, 'path'>;
export type ModificationAgeBand = '' | 'recent' | 'week' | 'older';

export function canCustomizeFolder(entry: DirEntry): boolean {
  return entry.is_dir && !entry.drive_metadata && !isVirtualLocationPath(entry.path)
    && Boolean(normalizePathForComparison(entry.path));
}

function normalizeDisplay(display: FolderDisplay): FolderDisplay {
  const alias = typeof display.alias === 'string' ? display.alias.trim().slice(0, 120) : '';
  const color = typeof display.color === 'string' && /^#[0-9a-f]{6}$/i.test(display.color) ? display.color : '';
  return {
    ...(alias ? { alias } : {}),
    ...(color ? { color } : {}),
  };
}

export function getFolderDisplay(records: FolderDisplayCustomization[] | undefined, entry: DirEntry): FolderDisplay {
  if (!canCustomizeFolder(entry) || !Array.isArray(records)) {
    return {};
  }

  const path = normalizePathForComparison(entry.path);
  const match = records.find(record => record && typeof record.path === 'string'
    && normalizePathForComparison(record.path) === path);
  return match ? normalizeDisplay(match) : {};
}

export function updateFolderDisplay(
  records: FolderDisplayCustomization[] | undefined,
  entry: DirEntry,
  display: FolderDisplay,
): FolderDisplayCustomization[] {
  const current = Array.isArray(records) ? records : [];

  if (!canCustomizeFolder(entry)) {
    return current;
  }

  const path = normalizePathForComparison(entry.path);
  const next = current.filter(record => record && typeof record.path === 'string'
    && normalizePathForComparison(record.path) !== path);
  const normalized = normalizeDisplay(display);

  if (normalized.alias || normalized.color) {
    next.push({
      path: entry.path,
      ...normalized,
    });
  }

  return next;
}

export function modificationAgeBand(timestamp: number, now: number): ModificationAgeBand {
  if (!Number.isFinite(timestamp) || !Number.isFinite(now) || timestamp <= 0 || timestamp > now) {
    return '';
  }

  const days = (now - timestamp) / 86400000;
  return days < 1 ? 'recent' : days < 7 ? 'week' : 'older';
}
