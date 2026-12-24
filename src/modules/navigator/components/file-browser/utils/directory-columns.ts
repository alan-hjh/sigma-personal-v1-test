// SPDX-License-Identifier: GPL-3.0-or-later
import { canonicalizePath, getParentPath, isUncShareRootPath, isWindowsDriveRootPath } from '@/utils/normalize-path';
import { isVirtualDirectoryPath } from '@/utils/virtual-path-constants';

export function buildDirectoryColumnPaths(path: string): string[] {
  if (!path || isVirtualDirectoryPath(path)) return [];
  const paths: string[] = [];
  let current: string | null = canonicalizePath(path);

  while (current) {
    const displayPath: string = isWindowsDriveRootPath(current) ? canonicalizePath(current) + '/' : current;
    paths.unshift(displayPath);
    if (isUncShareRootPath(current)) break;
    current = getParentPath(current);
  }

  return paths;
}

export function createDirectoryColumnLoader<T>(read: (path: string) => Promise<T[]>) {
  const maxConcurrent = 4;
  let generation = 0;
  let active = 0;
  type Job = {
    run: () => Promise<void>;
    skip: () => void;
  };
  const queue: Job[] = [];

  function cancel() {
    generation++;
    // A submitted backend call cannot be interrupted here; do not submit any
    // remaining old work. The active calls keep their slots until settled.
    queue.splice(0).forEach(job => job.skip());
  }

  function pump() {
    while (active < maxConcurrent && queue.length > 0) {
      const job = queue.shift()!;
      active++;
      void job.run().finally(() => {
        active--;
        pump();
      });
    }
  }

  return {
    cancel,
    async load(paths: string[], accept: (path: string, entries: T[]) => void, fail?: (path: string, reason: unknown) => void) {
      cancel();
      const request = generation;
      const jobs = paths.map(path => new Promise<void>((resolve) => {
        queue.push({
          skip: resolve,
          async run() {
            try {
              const entries = await read(path);
              if (request === generation) accept(path, entries);
            }
            catch (reason) {
              if (request === generation) fail?.(path, reason);
            }
            finally {
              resolve();
            }
          },
        });
      }));
      pump();
      await Promise.all(jobs);
    },
  };
}
