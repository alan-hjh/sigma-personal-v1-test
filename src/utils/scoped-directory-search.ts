// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.

import type { DirEntry } from '@/types/dir-entry';
import { isSameOrDescendantPath } from '@/utils/normalize-path';

export type ScopeSearchProgress = {
  entries: DirEntry[];
  visited: number;
  errors: string[];
  limitReached: boolean;
  status: 'searching' | 'complete' | 'partial' | 'canceled';
};

type ScopeSearchOptions = {
  root: string;
  query: string;
  limit: number;
  signal: AbortSignal;
  read: (path: string) => Promise<DirEntry[]>;
  onProgress?: (progress: ScopeSearchProgress) => void;
  includeFiles?: boolean;
  includeDirectories?: boolean;
  exactMatch?: boolean;
};

const DIRECTORY_LIMIT = 2000;
const ENTRY_LIMIT = 100000;
const ERROR_LIMIT = 10;

export async function searchDirectoryScope(options: ScopeSearchOptions): Promise<ScopeSearchProgress> {
  const result: ScopeSearchProgress = {
    entries: [],
    visited: 0,
    errors: [],
    limitReached: false,
    status: 'searching',
  };
  const query = options.query.trim().toLowerCase();
  const queue = [options.root];
  const seen = new Set(queue);
  let examined = 0;

  function publish() {
    options.onProgress?.({
      ...result,
      entries: [...result.entries],
      errors: [...result.errors],
    });
  }

  function finish(status: ScopeSearchProgress['status']) {
    result.status = status;
    return result;
  }

  if (!query) return finish('complete');

  for (let index = 0; index < queue.length; index += 1) {
    if (options.signal.aborted) return finish('canceled');

    if (index >= DIRECTORY_LIMIT) {
      result.limitReached = true;
      break;
    }

    let entries: DirEntry[];

    try {
      entries = await options.read(queue[index]);
    }
    catch (error) {
      if (options.signal.aborted) return finish('canceled');
      if (result.errors.length < ERROR_LIMIT) result.errors.push(`${queue[index]}: ${String(error)}`);
      result.visited += 1;
      publish();
      continue;
    }

    if (options.signal.aborted) return finish('canceled');

    result.visited += 1;

    for (const entry of entries) {
      examined += 1;

      if (examined > ENTRY_LIMIT) {
        result.limitReached = true;
        return finish('partial');
      }

      if (!isSameOrDescendantPath(entry.path, options.root)) continue;

      // Junctions and symlinks may escape the explicitly requested directory or form cycles.
      if (entry.is_dir && !entry.is_symlink && entry.link_type !== 'junction' && entry.link_type !== 'symlink'
        && !seen.has(entry.path)) {
        if (queue.length < DIRECTORY_LIMIT) {
          seen.add(entry.path);
          queue.push(entry.path);
        }
        else {
          result.limitReached = true;
        }
      }

      const name = entry.name.toLowerCase();
      const matches = options.exactMatch ? name === query : name.includes(query);

      if (matches && ((entry.is_dir && options.includeDirectories !== false) || (entry.is_file && options.includeFiles !== false))) {
        result.entries.push(entry);

        if (result.entries.length >= Math.max(1, options.limit)) {
          result.limitReached = true;
          return finish('partial');
        }
      }
    }

    publish();
  }

  return finish(result.errors.length || result.limitReached ? 'partial' : 'complete');
}
