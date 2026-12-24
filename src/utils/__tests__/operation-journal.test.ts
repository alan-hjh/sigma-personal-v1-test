import {
  beforeEach, describe, expect, it, vi,
} from 'vitest';
import { JOURNAL_KEY, readOperationJournal, recordOperation, undoRecordedOperation } from '@/utils/operation-journal';
beforeEach(() => localStorage.clear());
describe('session undo and persistent journal', () => {
  it('shares toast and keyboard entry, allows each action only once', async () => {
    const action = vi.fn(async () => {});
    const id = recordOperation({
      title: 'rename',
      sources: ['old'],
      destination: 'new',
      outcome: 'success',
    }, action);
    expect(await undoRecordedOperation(id)).toBe(true);
    expect(await undoRecordedOperation(id)).toBe(false);
    expect(action).toHaveBeenCalledTimes(1);
    expect(readOperationJournal()[0].undo).toBe('completed');
  });
  it('records refused undo without claiming success or retrying', async () => {
    const id = recordOperation({
      title: 'move',
      sources: ['a'],
      outcome: 'success',
    }, async () => { throw new Error('changed'); });
    await expect(undoRecordedOperation()).rejects.toThrow('changed');
    expect(readOperationJournal()[0].undo).toBe('failed');
    expect(await undoRecordedOperation(id)).toBe(false);
  });
});

it('marks a persisted token from an earlier session unavailable', async () => {
  localStorage.setItem(JOURNAL_KEY, JSON.stringify([{
    id: 'expired-session',
    time: Date.now(),
    title: 'move',
    sources: ['a'],
    outcome: 'success',
    undo: 'available',
  }]));
  expect(readOperationJournal()[0].undo).toBe('unavailable');
  expect(await undoRecordedOperation('expired-session')).toBe(false);
});
