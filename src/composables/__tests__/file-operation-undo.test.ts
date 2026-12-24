// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import {
  beforeEach, describe, expect, it, vi,
} from 'vitest';
import {
  createCopyUndo,
  createMoveUndo,
  createRenameUndo,
  createTrashUndo,
} from '@/composables/file-operation-undo';

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  startJob: vi.fn(),
  recordMovedPaths: vi.fn(),
  recordRenamedPath: vi.fn(),
  recordStrandedRename: vi.fn(),
  handleDirectoryContentsChanged: vi.fn(),
  restoreItems: vi.fn(),
  restoreFolderSettings: vi.fn(),
  platform: { isMacOS: false },
}));

vi.mock('@tauri-apps/api/core', () => ({ invoke: mocks.invoke }));
vi.mock('@/localization', () => ({ i18n: { global: { t: (key: string) => key } } }));
vi.mock('@/utils/operation-toast', () => ({ showOperationToast: vi.fn() }));
vi.mock('@/composables/record-moved-paths', () => ({ recordMovedPaths: mocks.recordMovedPaths }));
vi.mock('@/composables/record-renamed-path', () => ({
  recordRenamedPath: mocks.recordRenamedPath,
  recordStrandedRename: mocks.recordStrandedRename,
}));
vi.mock('@/stores/runtime/copy-move-jobs', () => ({
  useCopyMoveJobsStore: () => ({ startJob: mocks.startJob }),
}));
vi.mock('@/stores/runtime/dir-sizes', () => ({
  useDirSizesStore: () => ({ invalidate: vi.fn() }),
}));
vi.mock('@/stores/runtime/platform', () => ({ usePlatformStore: () => mocks.platform }));
vi.mock('@/stores/storage/workspaces', () => ({
  useWorkspacesStore: () => ({
    handleDirectoryContentsChanged: mocks.handleDirectoryContentsChanged,
  }),
}));
vi.mock('@/stores/storage/user-stats', () => ({
  useUserStatsStore: () => ({
    getItemsUnderPaths: () => 'stored items',
    restoreItems: mocks.restoreItems,
  }),
}));
vi.mock('@/stores/storage/user-settings', () => ({
  useUserSettingsStore: () => ({
    getFolderSettingsUnderPaths: () => 'folder settings',
    restoreFolderSettings: mocks.restoreFolderSettings,
  }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.platform.isMacOS = false;
});

describe('verified file undo', () => {
  it('uses backend identity token rather than renaming by a path alone', async () => {
    mocks.invoke.mockResolvedValue(undefined);
    await createRenameUndo('/docs/old.txt', '/docs/new.txt', 'token')();
    expect(mocks.invoke).toHaveBeenCalledWith('undo_file_token', { token: 'token' });
    expect(mocks.recordRenamedPath).toHaveBeenCalledWith('/docs/new.txt', '/docs/old.txt');
  });

  it('refuses a missing token and does not modify a changed file', async () => {
    await expect(createRenameUndo('/docs/old.txt', '/docs/new.txt')()).rejects.toThrow('safely identify');
    expect(mocks.invoke).not.toHaveBeenCalled();
    mocks.invoke.mockRejectedValue(new Error('file changed'));
    await expect(createRenameUndo('/docs/old.txt', '/docs/new.txt', 'token')()).rejects.toThrow('file changed');
    expect(mocks.recordRenamedPath).not.toHaveBeenCalled();
  });

  it('records only the items restored in a partial move undo', async () => {
    mocks.invoke.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('occupied'));
    const undo = createMoveUndo([
      {
        from: '/one/a.txt',
        to: '/target/a.txt',
        undoToken: 'a',
      },
      {
        from: '/two/b.txt',
        to: '/target/b.txt',
        undoToken: 'b',
      },
    ]);
    expect(undo).not.toBeNull();
    await expect(undo?.()).rejects.toThrow('Restored 1/2');
    expect(mocks.recordMovedPaths).toHaveBeenCalledWith([{
      from: '/target/a.txt',
      to: '/one/a.txt',
    }]);
  });

  it('does not offer unsafe path-only move or trash restore', () => {
    expect(createMoveUndo([{
      from: '/a',
      to: '/b',
    }])).toBeNull();
    expect(createTrashUndo(['/docs/a.txt'])).toBeNull();
    expect(createMoveUndo([])).toBeNull();
  });
});

describe('copy undo preserves a recovery copy', () => {
  it('requires a verified copy token and records the returned recovery folder', async () => {
    expect(createCopyUndo([{
      from: '/old',
      to: '/new',
    }])).toBeNull();
    mocks.invoke.mockResolvedValue('/app/undo-copies/copy-1/new');
    const action = createCopyUndo([{
      from: '/old',
      to: '/new',
      undoToken: 'copy-token',
    }]);
    await action?.();
    expect(mocks.invoke).toHaveBeenCalledWith('undo_file_token', { token: 'copy-token' });
    expect(mocks.recordMovedPaths).not.toHaveBeenCalled();
  });
});
