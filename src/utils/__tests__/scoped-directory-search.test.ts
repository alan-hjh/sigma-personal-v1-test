// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
import { describe, expect, it, vi } from 'vitest';
import type { DirEntry } from '@/types/dir-entry';
import { searchDirectoryScope } from '../scoped-directory-search';

function entry(path: string, isDir = false, linkType?: DirEntry['link_type']): DirEntry {
  return {
    name: path.split('/').pop() ?? path,
    path,
    is_dir: isDir,
    is_file: !isDir,
    is_symlink: linkType === 'symlink',
    link_type: linkType,
    ext: null,
    size: 0,
    item_count: null,
    modified_time: 0,
    accessed_time: 0,
    created_time: 0,
    mime: null,
    is_hidden: false,
  };
}

describe('explicit recursive directory search', () => {
  it('finds nested name substrings, reports unreadable directories and never follows links', async () => {
    const read = vi.fn(async (path: string) => {
      if (path === 'Z:/scope') return [
        entry('Z:/scope/docs', true), entry('Z:/scope/denied', true),
        entry('Z:/scope/alias', true, 'junction'), entry('Z:/scope/linked', true, 'symlink'),
        entry('Z:/outside', true),
      ];
      if (path === 'Z:/scope/docs') return [entry('Z:/scope/docs/测试-Report.PDF')];
      throw new Error('denied');
    });
    const result = await searchDirectoryScope({
      root: 'Z:/scope',
      query: '试-report.pdf',
      limit: 20,
      signal: new AbortController().signal,
      read,
    });
    expect(result.entries.map(item => item.path)).toEqual(['Z:/scope/docs/测试-Report.PDF']);
    expect(result.status).toBe('partial');
    expect(result.errors).toHaveLength(1);
    expect(read.mock.calls.map(call => call[0])).toEqual(['Z:/scope', 'Z:/scope/docs', 'Z:/scope/denied']);
  });

  it('stops at the result limit and marks results as incomplete', async () => {
    const read = vi.fn(async () => [entry('C:/scope/a.txt'), entry('C:/scope/b.txt')]);
    const result = await searchDirectoryScope({
      root: 'C:/scope',
      query: '.txt',
      limit: 1,
      signal: new AbortController().signal,
      read,
    });
    expect(result.entries).toHaveLength(1);
    expect(result.status).toBe('partial');
    expect(result.limitReached).toBe(true);
  });

  it('discards responses after cancellation and stops enumerating more folders', async () => {
    const controller = new AbortController();
    let deliver: ((entries: DirEntry[]) => void) | undefined;
    const read = vi.fn(() => new Promise<DirEntry[]>((resolve) => {
      deliver = resolve;
    }));
    const search = searchDirectoryScope({
      root: 'C:/scope',
      query: 'a',
      limit: 20,
      signal: controller.signal,
      read,
    });
    controller.abort();
    deliver?.([entry('C:/scope/a.txt'), entry('C:/scope/folder', true)]);
    const result = await search;
    expect(result.status).toBe('canceled');
    expect(result.entries).toEqual([]);
    expect(read).toHaveBeenCalledTimes(1);
  });
});
