// SPDX-License-Identifier: GPL-3.0-or-later
// V1: Explicit modifiers override the native filesystem volume decision.
export type DragMode = 'copy' | 'move';
export type VolumeRelation = 'same' | 'different' | 'unknown';

export function resolveDragMode(
  relation: VolumeRelation,
  ctrl: boolean,
  shift: boolean,
  locked?: DragMode,
): DragMode | null {
  if (locked) return locked;
  if (ctrl && shift) return null;
  if (ctrl) return 'copy';
  if (shift) return 'move';
  if (relation === 'same') return 'move';
  if (relation === 'different') return 'copy';
  return null;
}
