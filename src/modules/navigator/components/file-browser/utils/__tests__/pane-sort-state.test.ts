// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import type { Tab } from '@/types/workspaces';
import type { NavigatorFolderSettings } from '@/types/user-settings';
import { resolvePaneSortSettings, setPaneSortSettings, resetPaneSortSettings } from '../pane-sort-state';

function tab(id: string): Tab {
  return {
    id,
    name: 'work',
    path: 'C:/work',
    type: 'directory',
    paneWidth: 50,
    filterQuery: '',
    dirEntries: [],
    selectedDirEntries: [],
  };
}

const defaults: NavigatorFolderSettings = {
  layout: 'list',
  listSortColumn: 'name',
  listSortDirection: 'asc',
  gridSortColumn: 'modified',
  gridSortDirection: 'desc',
  showHiddenFiles: false,
  grouping: 'none',
};
describe('same-path pane sorting', () => {
  it('starts from folder defaults, isolates each tab, restores a hidden tab, and resets only the requested sort', () => {
    const left = tab('left');
    const right = tab('right');

    function get(pane: Tab, path = 'C:/work') {
      return resolvePaneSortSettings(pane, path, defaults);
    }

    expect(get(left).listSortColumn).toBe('name');
    expect(get(right).listSortColumn).toBe('name');
    setPaneSortSettings(right, 'C:/work', defaults, {
      listSortColumn: 'size',
      listSortDirection: 'desc',
    });
    expect(get(left).listSortColumn).toBe('name');
    expect(get(left).listSortDirection).toBe('asc');
    expect(get(right).listSortColumn).toBe('size');
    expect(get(right).listSortDirection).toBe('desc');
    expect(get(right).gridSortColumn).toBe('modified');
    expect(get(right, 'D:/archive').listSortColumn).toBe('name');
    expect(get(right).listSortColumn).toBe('size');
    setPaneSortSettings(left, 'C:/work', defaults, { listSortColumn: 'created' });
    resetPaneSortSettings(right, 'C:/work');
    expect(get(right).listSortColumn).toBe('name');
    expect(get(left).listSortColumn).toBe('created');
    expect(defaults.listSortColumn).toBe('name');
  });
});
