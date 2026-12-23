import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ProjectRecord } from '../shared/contracts.js';
import { ProjectIconQueue } from './projectIconQueue.js';

function fixture(id: string, overrides: Partial<ProjectRecord> = {}): ProjectRecord {
  return {
    id, name: '星环航线', idea: '', status: 'draft', stage: 'brief', icon: null,
    pinned: false, root: '/unused', engine: 'web', targetFrameRate: 60,
    createdAt: '', updatedAt: '', model: null, threadId: null, activeTurnId: null,
    toolsetVersion: 0, lastError: null, ...overrides,
  };
}

describe('project icon queue', () => {
  it('repairs old and missing icons serially across statuses and continues after errors', async () => {
    let active = 0;
    let peak = 0;
    const calls: string[] = [];
    const queue = new ProjectIconQueue(async id => {
      calls.push(id);
      peak = Math.max(peak, ++active);
      await Promise.resolve();
      active--;
      if (id === 'failed') throw new Error('offline');
    });
    const legacy = { path: '.playspell/icon.png', source: 'procedural' as const, updatedAt: '' };
    await queue.backfill([
      fixture('failed', { status: 'failed', icon: legacy }),
      fixture('waiting', { status: 'waiting', name: '', idea: '雨林跳跃' }),
      fixture('empty', { name: '  ' }), fixture('new'), fixture('complete', { status: 'completed' }),
    ]);
    expect(peak).toBe(1);
    expect(calls).toEqual(['failed', 'waiting', 'new', 'complete']);
    await queue.request('failed');
    expect(calls.at(-1)).toBe('failed');
  });

  it('preserves a saved AI icon but repairs a missing PNG even if its record survived', async () => {
    const root = await mkdtemp(join(tmpdir(), 'sp-icon-queue-'));
    try {
      const calls: string[] = [];
      const queue = new ProjectIconQueue(async id => { calls.push(id); });
      const project = fixture('ready', { root, status: 'completed',
        icon: { source: 'ai', path: '.playspell/icon.png', updatedAt: '' } });
      await mkdir(join(root, '.playspell'));
      const file = join(root, '.playspell/icon.png');
      await writeFile(file, 'existing');
      await queue.backfill([project]);
      expect(calls).toEqual([]);
      await rm(file);
      await queue.backfill([project]);
      expect(calls).toEqual(['ready']);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('starts a fresh project during backfill but never duplicates an in-flight turn', async () => {
    const calls: string[] = [];
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    const queue = new ProjectIconQueue(async id => { calls.push(id); await pending; });
    const repair = queue.backfill([fixture('old'), fixture('later')]);
    await Promise.resolve();
    const fresh = queue.request('fresh');
    await queue.request('fresh');
    await queue.request('old');
    expect(calls).toEqual(['old', 'fresh']);
    release();
    await Promise.all([repair, fresh]);
    expect(calls).toEqual(['old', 'fresh', 'later']);
  });
});
