// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import { markRaw } from 'vue';
import { toast, ToastStatic } from '@/components/ui/toaster';
import { i18n } from '@/localization';
import { recordOperation, undoRecordedOperation } from '@/utils/operation-journal';
import { isEditableElement, isInputFieldActive, isDialogOpened } from '@/utils/dom-interaction-state';

export type UndoAction = () => Promise<void>;

export type OperationToastPaths = {
  sources: string[];
  destination?: string;
};

const UNDO_TOAST_DURATION_MS = 8000;

async function runUndo(undo: UndoAction) {
  try {
    await undo();
  }
  catch (error) {
    toast.custom(markRaw(ToastStatic), {
      componentProps: {
        data: {
          title: i18n.global.t('notifications.undoFailed'),
          description: error instanceof Error ? error.message : String(error),
        },
      },
      duration: 5000,
    });
  }
}

export function showOperationToast(options: {
  title: string;
  description?: string;
  paths?: OperationToastPaths;
  duration?: number;
  undo?: UndoAction | null;
  operationId?: string;
}) {
  const { title, description = '', paths, undo } = options;

  const operationId = options.operationId ?? (paths
    ? recordOperation({
        title,
        detail: description,
        sources: paths.sources,
        destination: paths.destination,
        outcome: 'success',
      }, undo)
    : undefined);

  const toastId = toast.custom(markRaw(ToastStatic), {
    componentProps: {
      data: {
        title,
        description,
        paths,
        ...(undo && {
          actionText: i18n.global.t('notifications.undo'),
          onAction: () => {
            toast.dismiss(toastId);
            void runUndo(async () => {
              if (operationId) await undoRecordedOperation(operationId);
              else await undo();
            });
          },
        }),
      },
    },
    duration: undo ? UNDO_TOAST_DURATION_MS : options.duration,
  });
}

// Existing file rows expose data-entry-path. Keep native text Ctrl+Z intact.
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', (event) => {
    if (!event.ctrlKey || event.shiftKey || event.altKey || event.key.toLowerCase() !== 'z') return;
    if (isEditableElement(event.target) || isInputFieldActive() || isDialogOpened()) return;
    if (!(event.target instanceof Element) || !event.target.closest('[data-entry-path], [data-e2e-root="file-browser-entries"], [data-e2e-root="file-browser-empty-directory"]')) return;
    event.preventDefault();
    void runUndo(async () => {
      await undoRecordedOperation();
    });
  });
}
