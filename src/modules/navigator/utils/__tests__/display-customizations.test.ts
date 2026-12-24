// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { getFolderDisplay, updateFolderDisplay, modificationAgeBand } from '../display-customizations';
import type { DirEntry } from '@/types/dir-entry';

const folder = {
  path: 'C:/work/Project',
  name: 'Project',
  is_dir: true,
} as DirEntry;

describe('folder display customization', () => {
  it('displays an alias and color without changing the original entry or path; reset removes metadata', () => {
    const record = updateFolderDisplay([], folder, {
      alias: '研发',
      color: '#2563eb',
    });
    expect(getFolderDisplay(record, folder)).toEqual({
      alias: '研发',
      color: '#2563eb',
    });
    expect(folder.name).toBe('Project');
    expect(folder.path).toBe('C:/work/Project');
    expect(getFolderDisplay(updateFolderDisplay(record, folder, {}), folder)).toEqual({});
  });
  it('rejects files and invalid stored color values', () => {
    const file = {
      ...folder,
      is_dir: false,
    };
    expect(updateFolderDisplay([], file, { alias: 'wrong' })).toEqual([]);
    expect(getFolderDisplay([{
      path: folder.path,
      color: 'url(unsafe)',
    }], folder)).toEqual({});
  });
  it('never shows zero, invalid, or future values as recently modified', () => {
    const now = 1_700_000_000_000;
    expect(modificationAgeBand(0, now)).toBe('');
    expect(modificationAgeBand(Number.NaN, now)).toBe('');
    expect(modificationAgeBand(now + 10, now)).toBe('');
    expect(modificationAgeBand(now - 60_000, now)).toBe('recent');
    expect(modificationAgeBand(now - 2 * 86400_000, now)).toBe('week');
    expect(modificationAgeBand(now - 40 * 86400_000, now)).toBe('older');
  });
});
