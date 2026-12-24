// SPDX-License-Identifier: GPL-3.0-or-later
import type { Tab } from '@/types/workspaces';

const state = new WeakMap<Tab, boolean>();

export function getDirectoryColumnsEnabled(tab?: Tab): boolean {
  return tab ? state.get(tab) ?? true : false;
}

export function setDirectoryColumnsEnabled(tab: Tab | undefined, enabled: boolean): void {
  if (tab) state.set(tab, enabled);
}
