import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { PROJECT_ICON_RELATIVE_PATH } from './projectIcon.js';
import type { ProjectRecord } from '../shared/contracts.js';

export async function needsGameIcon(project: ProjectRecord): Promise<boolean> {
  if (!(project.name.trim() || project.idea.trim())) return false;
  if (project.icon?.source !== 'ai') return true;
  // The record can outlive its PNG. Do not spend another turn on access errors.
  try {
    await lstat(join(project.root, PROJECT_ICON_RELATIVE_PATH));
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT';
  }
}

/** Startup repairs are serial. A new game need not wait behind an old 240s turn. */
export class ProjectIconQueue {
  readonly #running = new Set<string>();
  readonly #generate: (id: string) => Promise<void>;

  constructor(generate: (id: string) => Promise<void>) {
    this.#generate = generate;
  }

  async request(id: string): Promise<void> {
    if (this.#running.has(id)) return;
    this.#running.add(id);
    try {
      await this.#generate(id);
    } catch {
      // A missing project, offline provider or failed turn must not stop the queue.
    } finally {
      this.#running.delete(id);
    }
  }

  async backfill(projects: readonly ProjectRecord[]): Promise<void> {
    for (const project of projects) {
      if (await needsGameIcon(project)) await this.request(project.id);
    }
  }
}
