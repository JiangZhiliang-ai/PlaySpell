import { mkdir, mkdtemp, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { collectArtifacts } from './evalArtifacts.js';
import {
  EVAL_TIMEOUT_MS, EvalRecorder, evalPaths, initialProgress, parseEvalArgs, parsePrompts,
  summarize, summaryMarkdown, type EvalResult,
} from './evaluation.js';
import type { GameHarnessStateEvent } from './gameHarness.js';

const stamp = '20261222T010203456Z';
const prompt = { id: 'dodge', prompt: '原文。' };
function result(overrides: Partial<EvalResult> = {}): EvalResult {
  return {
    ...prompt, ...initialProgress(), startedAt: stamp, elapsedMs: 3000, repairAttempts: 0, entrypoint: null,
    status: 'completed', report: null, verdict: 'pass', score: 98, play: null,
    validations: [{ ok: true, findings: [] }], screenshots: { first: null, action: null, end: null },
    ...overrides,
  };
}

describe('desktop evaluation', () => {
  it('preserves prompt order and selects exactly one case only on explicit request', () => {
    const prompts = [prompt, { id: 'long', prompt: '多行\n原文' }];
    expect(parsePrompts(prompts)).toEqual(prompts);
    expect(parsePrompts(prompts, parseEvalArgs(['--only', 'long']).only)).toEqual([prompts[1]]);
    expect(() => parseEvalArgs(['--only'])).toThrow();
    expect(() => parseEvalArgs(['--all'])).toThrow();
    expect(() => parsePrompts(prompts, 'absent')).toThrow();
  });

  it('rejects duplicate or unsafe ids and empty input before launching', () => {
    for (const input of [null, [], [prompt, prompt], [{ ...prompt, id: '../x' }], [{ ...prompt, prompt: ' ' }]]) {
      expect(() => parsePrompts(input)).toThrow();
    }
    expect(() => evalPaths('../x', 'dodge')).toThrow();
    expect(() => evalPaths(stamp, '..')).toThrow();
    expect(evalPaths(stamp, 'dodge').userData).not.toContain(evalPaths(stamp, 'dodge').run);
  });

  it('counts started role turns once, including failed and interrupted turns', () => {
    const recorder = new EvalRecorder(JSON.stringify({ ...prompt, runId: stamp }));
    vi.spyOn(recorder, 'save').mockImplementation(() => {});
    const turn = { state: 'running', phase: 'repair', activeTurnId: '1' } as GameHarnessStateEvent;
    recorder.turn({ ...turn, activeTurnId: null });
    recorder.turn(turn);
    recorder.turn(turn);
    recorder.turn({ ...turn, phase: 'reviewer', activeTurnId: '2' });
    recorder.turn({ ...turn, state: 'failed' });
    expect(recorder.data.turns).toEqual({ advisor: 0, planner: 0, implementer: 0, reviewer: 1, repair: 1, rebuild: 0, configure: 0 });
    recorder.delivery({ ok: false, findings: ['IMAGE_GENERATION: failed'] });
    recorder.delivery({ ok: true, findings: [] });
    expect(recorder.data.validations).toHaveLength(2);
  });

  it('counts timeouts and failures in the denominator and distinguishes delivery from playtest', () => {
    const summary = summarize(stamp, [
      result(), result({ id: 'b', status: 'timeout', elapsedMs: EVAL_TIMEOUT_MS, verdict: null }),
      result({ id: 'c', status: 'failed', validations: [{ ok: false, findings: ['coverage'] }] }),
    ]);
    expect(summary).toMatchObject({
      total: 3, completed: 1, playtestPasses: 2, averageMs: 602000, longestMs: 1800000, successRate: 1 / 3,
    });
    expect(summaryMarkdown(summary)).toContain('33.3%');
    expect(summaryMarkdown(summary)).toContain('coverage');
    expect(summarize(stamp, []).averageMs).toBe(0);
  });

  it('links existing evidence, including the game state before restart, without trusting screenshot paths', async () => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'playspell-eval-test-')));
    try {
      const latest = 'artifacts/playtest/latest';
      const prefix = latest + '/screenshots/';
      await mkdir(join(root, prefix), { recursive: true });
      await mkdir(join(root, 'dist'));
      await writeFile(join(root, 'dist/index.html'), 'game');
      await Promise.all(['before', 'collect', 'end', 'after'].map((id) => writeFile(join(root, prefix + id + '.png'), id)));
      await writeFile(join(root, latest, 'report.json'), JSON.stringify({
        version: 1, verdict: 'pass', score: 99,
        screenshots: { before: prefix + 'before.png', after: prefix + 'after.png', action: [prefix + 'collect.png'] },
        journey: [
          { action: 'primary', screenshotPath: '../outside.png' },
          { action: 'wait', screenshotPath: prefix + 'end.png' },
          { action: 'restart', screenshotPath: prefix + 'after.png' },
        ],
      }));
      const row = result({ engine: 'web' });
      await collectArtifacts(root, stamp, row);
      expect(row.screenshots).toEqual({
        first: prefix + 'before.png', action: prefix + 'collect.png', end: prefix + 'end.png',
      });
      const text = summaryMarkdown(summarize(stamp, [row]));
      expect(text).toContain('[结束](./dodge/artifacts/playtest/latest/screenshots/end.png)');
      expect(text).toContain('npm run eval:play -- ' + stamp + '/dodge');

      const archived = 'artifacts/playtest/history/' + stamp + '-1234abcd';
      await mkdir(join(root, 'artifacts/playtest/history'));
      await rename(join(root, latest), join(root, archived));
      await mkdir(join(root, latest));
      await writeFile(join(root, latest, 'report.json'), JSON.stringify({ version: 1, verdict: 'repair', score: 0 }));
      const failed = result({ status: 'failed' });
      await collectArtifacts(root, stamp, failed);
      expect(failed).toMatchObject({
        verdict: 'repair', score: 0, report: latest + '/report.json',
        archivedScreenshotReport: archived + '/report.json',
        screenshots: { first: archived + '/screenshots/before.png', end: archived + '/screenshots/end.png' },
      });
      expect(summaryMarkdown(summarize(stamp, [failed]))).toContain('[历史试玩截图](./dodge/' + archived);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
