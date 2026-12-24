import { describe, expect, it } from 'vitest';
import { resolveDragMode } from '@/utils/drag-operation-policy';
describe('Windows drag operation policy', () => {
  it('moves on same volume, copies on another volume', () => {
    expect(resolveDragMode('same', false, false)).toBe('move');
    expect(resolveDragMode('different', false, false)).toBe('copy');
  });
  it('honors Ctrl and Shift explicitly without guessing unknown volumes', () => {
    expect(resolveDragMode('same', true, false)).toBe('copy');
    expect(resolveDragMode('different', false, true)).toBe('move');
    expect(resolveDragMode('unknown', false, false)).toBeNull();
    expect(resolveDragMode('unknown', true, true)).toBeNull();
    expect(resolveDragMode('same', false, true, 'copy')).toBe('copy');
  });
});
