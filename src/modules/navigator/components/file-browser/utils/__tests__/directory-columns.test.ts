// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it, vi } from 'vitest';
import { buildDirectoryColumnPaths, createDirectoryColumnLoader } from '../directory-columns';

describe('directory column navigation', () => {
  it('lists ancestors through current without traversing beyond UNC shares', () => {
    expect(buildDirectoryColumnPaths('C:/work/module')).toEqual(['C:/', 'C:/work', 'C:/work/module']);
    expect(buildDirectoryColumnPaths('//server/share/work/module')).toEqual(['//server/share', '//server/share/work', '//server/share/work/module']);
    expect(buildDirectoryColumnPaths('/home/user')).toEqual(['/', '/home', '/home/user']);
  });
  it('discarded query never replaces new path state; independent pane loader remains valid', async () => {
    let resolveOld!: (entries: string[]) => void;
    const results: string[] = [];
    const first = createDirectoryColumnLoader<string>(async path => path === 'old'
      ? await new Promise((resolve) => {
          resolveOld = resolve;
        })
      : [path]);
    const other = createDirectoryColumnLoader<string>(async path => [path]);
    const old = first.load(['old'], (path, entries) => results.push(path + entries.join()));
    await first.load(['new'], (path, entries) => results.push(path + entries.join()));
    await other.load(['right'], (path, entries) => results.push(path + entries.join()));
    resolveOld(['late']);
    await old;
    expect(results).toEqual(['newnew', 'rightright']);
  });
  it('bounds pending reads and never starts stale queued ancestors', async () => {
    const started: string[] = [];
    const accepted: string[] = [];
    const finishes = new Map<string, (entries: string[]) => void>();
    const loader = createDirectoryColumnLoader<string>((path) => {
      started.push(path);
      return new Promise(resolve => finishes.set(path, resolve));
    });

    function accept(path: string) {
      accepted.push(path);
    }

    const old = loader.load(['1', '2', '3', '4', '5', '6'], accept);
    await Promise.resolve();
    expect(started).toEqual(['1', '2', '3', '4']);
    const current = loader.load(['new'], accept);
    expect(started).toEqual(['1', '2', '3', '4']);
    finishes.get('1')!([]);
    await vi.waitFor(() => expect(started).toEqual(['1', '2', '3', '4', 'new']));
    finishes.get('new')!([]);
    for (const path of ['2', '3', '4']) finishes.get(path)!([]);
    await Promise.all([old, current]);
    expect(accepted).toEqual(['new']);
    expect(started).not.toContain('5');
    expect(started).not.toContain('6');
  });
});
