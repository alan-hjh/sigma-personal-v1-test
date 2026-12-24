// SPDX-License-Identifier: GPL-3.0-or-later
// Session actions never survive a restart. The journal contains only metadata.
import type { UndoAction } from '@/utils/operation-toast';

export interface JournalEntry {
  id: string;
  time: number;
  title: string;
  sources: string[];
  destination?: string;
  outcome: 'success' | 'partial' | 'failed' | 'cancelled';
  detail?: string;
  undo: 'unavailable' | 'available' | 'completed' | 'failed';
}

export const JOURNAL_KEY = 'sigma-personal-v1-operation-journal';
const maxAge = 30 * 24 * 60 * 60 * 1000;
const maxBytes = 512 * 1024;
const stack: {
  id: string;
  action: UndoAction;
}[] = [];
let sequence = 0;
let running = false;

function readStoredJournal(): JournalEntry[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(JOURNAL_KEY) ?? '[]');
    return Array.isArray(data)
      ? data.filter(item => item && typeof item.time === 'number' && Date.now() - item.time <= maxAge)
      : [];
  }
  catch {
    return [];
  }
}

// A persisted "available" state is historical evidence of an issued token,
// not permission to execute it after reload or eviction from the session stack.
export function readOperationJournal(): JournalEntry[] {
  return readStoredJournal().map(entry => entry.undo === 'available' && !stack.some(action => action.id === entry.id)
    ? {
        ...entry,
        undo: 'unavailable',
      }
    : entry);
}

function save(entries: JournalEntry[]) {
  try {
    const bounded = entries.slice(-500);
    while (bounded.length && JSON.stringify(bounded).length * 2 > maxBytes) bounded.shift();
    localStorage.setItem(JOURNAL_KEY, JSON.stringify(bounded));
  }
  catch (error) {
    console.error('Operation journal could not be persisted:', error);
  }
}

export function recordOperation(entry: Omit<JournalEntry, 'id' | 'time' | 'undo'>, action?: UndoAction | null): string {
  const id = `${Date.now()}-${++sequence}`;
  save([...readOperationJournal(), {
    ...entry,
    id,
    time: Date.now(),
    undo: action ? 'available' : 'unavailable',
  }]);
  if (action) stack.push({
    id,
    action,
  });
  if (stack.length > 100) stack.shift();
  return id;
}

export async function undoRecordedOperation(id?: string): Promise<boolean> {
  if (running) return false;
  const index = id ? stack.findIndex(entry => entry.id === id) : stack.length - 1;
  if (index < 0) return false;
  const [entry] = stack.splice(index, 1);
  running = true;
  let result: JournalEntry['undo'] = 'failed';

  try {
    await entry.action();
    result = 'completed';
    return true;
  }
  finally {
    running = false;
    save(readOperationJournal().map(row => row.id === entry.id
      ? {
          ...row,
          undo: result,
        }
      : row));
  }
}
