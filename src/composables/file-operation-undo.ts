// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import { invoke } from '@tauri-apps/api/core';
import { recordMovedPaths } from '@/composables/record-moved-paths';
import { recordRenamedPath } from '@/composables/record-renamed-path';
import { i18n } from '@/localization';
import type { MovedPathPair } from '@/stores/runtime/clipboard';
import { useDirSizesStore } from '@/stores/runtime/dir-sizes';
import { useWorkspacesStore } from '@/stores/storage/workspaces';
import { getParentDirectory } from '@/utils/normalize-path';
import { showOperationToast, type UndoAction } from '@/utils/operation-toast';

async function refreshDirectories(directoryPaths: string[]) {
  const uniquePaths = [...new Set(directoryPaths)];
  await useDirSizesStore().invalidate(uniquePaths);
  useWorkspacesStore().handleDirectoryContentsChanged(uniquePaths);
}

export function createRenameUndo(oldPath: string, newPath: string, token?: string): UndoAction {
  return async () => {
    if (!token) throw new Error('Cannot safely identify the original file; undo unavailable.');
    await invoke('undo_file_token', { token });
    await recordRenamedPath(newPath, oldPath);
    await refreshDirectories([getParentDirectory(oldPath), getParentDirectory(newPath)]);
  };
}

export function showRenamedToast(oldPath: string, newPath: string, token?: string) {
  showOperationToast({
    title: i18n.global.t('notifications.renamed'),
    description: token ? '' : 'Safe undo unavailable for this object.',
    paths: {
      sources: [oldPath],
      destination: newPath,
    },
    undo: token ? createRenameUndo(oldPath, newPath, token) : null,
  });
}

export function createMoveUndo(movedPaths: MovedPathPair[]): UndoAction | null {
  const verified = movedPaths.filter(path => path.undoToken);
  if (!verified.length) return null;

  return async () => {
    const failed: string[] = [];
    const restored: MovedPathPair[] = [];

    for (const pair of verified) {
      try {
        await invoke('undo_file_token', { token: pair.undoToken });
        restored.push({
          from: pair.to,
          to: pair.from,
        });
      }
      catch (error) {
        failed.push(`${pair.to}: ${String(error)}`);
      }
    }

    if (restored.length) await recordMovedPaths(restored);
    await refreshDirectories(movedPaths.flatMap(pair => [getParentDirectory(pair.from), getParentDirectory(pair.to)]));
    if (failed.length || restored.length !== movedPaths.length) throw new Error(`Restored ${restored.length}/${movedPaths.length}. ${failed.join('; ')}`);
  };
}

// Upstream restore selects the newest trash entry by original path, not a
// stable object ID. Do not expose it as certified session undo.
export function createTrashUndo(trashedPaths: string[]): UndoAction | null {
  void trashedPaths;
  return null;
}

export function createCopyUndo(copiedPaths: MovedPathPair[]): UndoAction | null {
  // Do not remove an uncertain destination, even when another item is certified.
  const verified = copiedPaths.filter(pair => pair.undoToken);
  if (verified.length === 0) return null;

  return async () => {
    const failed: string[] = [];
    let restored = 0;

    for (const pair of verified) {
      try {
        const recoveryPath = await invoke<string | null>('undo_file_token', { token: pair.undoToken });
        if (!recoveryPath) throw new Error('Recovery location not returned.');
        restored++;
        showOperationToast({
          title: 'Copy moved to recovery',
          paths: {
            sources: [pair.to],
            destination: recoveryPath,
          },
          description: 'The original source and recovery copy are retained.',
          duration: 5000,
        });
      }
      catch (error) {
        failed.push(`${pair.to}: ${String(error)}`);
      }
    }

    await refreshDirectories(verified.map(pair => getParentDirectory(pair.to)));

    if (failed.length || restored !== copiedPaths.length) {
      throw new Error(`Recovered ${restored}/${copiedPaths.length}. ${failed.join('; ')}`);
    }
  };
}
