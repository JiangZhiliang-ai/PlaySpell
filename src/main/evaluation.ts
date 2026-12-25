import { BRAND } from '../shared/brand.js';
import { renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { GameEngine, ProjectStatus } from '../shared/contracts.js';
import type { GameHarnessStateEvent, HostDeliveryValidation } from './gameHarness.js';

export const EVAL_TIMEOUT_MS = 30 * 60 * 1000;
export const EVAL_EFFORT = 'medium';
export const EVAL_MODEL = 'gpt-6.3-astra';
export interface EvalPrompt { id: string; prompt: string }

export function parsePrompts(value: unknown, only?: string): EvalPrompt[] {
  if (!Array.isArray(value) || !value.length) throw new Error('题集必须是非空数组');
  const seen = new Set<string>();
  const prompts = value.map((item) => {
    const { id, prompt } = item ?? {};
    if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,63}$/u.test(id) || seen.has(id)) {
      throw new Error('题目 id 无效或重复');
    }
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 12_000 || prompt.includes('\0')) {
      throw new Error(`${id} 题目文本无效`);
    }
    seen.add(id);
    return { id, prompt } as EvalPrompt;
  });
  if (only === undefined) return prompts;
  if (!seen.has(only)) throw new Error(`不存在的题目：${only}`);
  return prompts.filter(({ id }) => id === only);
}

export function parseEvalArgs(args: string[], source = 'evals/prompts.json') {
  if (!source.trim() || (args.length && (args.length !== 2 || args[0] !== '--only' || !args[1]))) {
    throw new Error('用法：PLAYSPELL_EVAL_PROMPTS=evals/prompts.json npm run eval [-- --only dodge]');
  }
  return { source: resolve(source), only: args[1] };
}

export function evalPaths(runId: string, id: string) {
  if (!/^\d{8}T\d{9}Z$/u.test(runId) || !/^[a-z0-9][a-z0-9_-]{0,63}$/u.test(id)) {
    throw new Error('无效的评测批次或题目 id');
  }
  const base = resolve('.playspell-eval');
  const run = join(base, 'runs', runId);
  const userData = join(base, 'user-data', runId, id);
  return { base, run, userData, root: join(run, id), progress: join(userData, 'progress.json') };
}

export function initialProgress() {
  return {
    status: 'running' as ProjectStatus | 'timeout',
    error: null as string | null,
    projectId: null as string | null,
    engine: null as GameEngine | null,
    version: null as string | null,
    model: null as string | null,
    effort: EVAL_EFFORT,
    turns: { advisor: 0, planner: 0, implementer: 0, reviewer: 0, repair: 0, rebuild: 0, configure: 0 },
    preflight: [] as {kind: string; detail: string}[],
    images: 0,
    imagePaths: [] as string[],
    imageChecks: [] as string[],
    validations: [] as HostDeliveryValidation[],
    reviewerFindings: [] as string[],
    declinedApprovals: [] as string[],
  };
}
export type EvalProgress = ReturnType<typeof initialProgress>;

/** One Electron process per case. Checkpoints are outside the generated game so
 * a killed turn still contributes its real counts and previous gate failures. */
export class EvalRecorder {
  readonly data = initialProgress();
  readonly paths: ReturnType<typeof evalPaths>;
  readonly prompt: EvalPrompt;
  readonly #turns = new Set<string>();
  constructor(json: string) {
    const value = JSON.parse(json);
    this.prompt = parsePrompts([value])[0]!;
    this.paths = evalPaths(value.runId, this.prompt.id);
  }

  save(message: string) {
    const path = this.paths.progress;
    writeFileSync(path + '.tmp', JSON.stringify(this.data), { mode: 0o600 });
    renameSync(path + '.tmp', path);
    process.stdout.write(`[${new Date().toISOString()}] ${this.prompt.id} · ${message}\n`);
  }

  turn({ phase, state, activeTurnId }: GameHarnessStateEvent) {
    if (!phase || state !== 'running' || !activeTurnId || this.#turns.has(activeTurnId)) return;
    this.#turns.add(activeTurnId);
    this.data.turns[phase] += 1;
    this.save(`${phase} #${this.data.turns[phase]}`);
  }

  delivery(result: HostDeliveryValidation) {
    this.data.validations.push(result);
    this.save(result.ok ? '宿主校验通过' : result.findings.join(' / ').slice(0, 800));
  }
}

export interface EvalResult extends EvalPrompt, EvalProgress {
  repairAttempts: number;
  elapsedMs: number;
  startedAt: string;
  entrypoint: string | null;
  report: string | null;
  verdict: 'pass' | 'repair' | null;
  score: number | null;
  screenshots: { first: string | null; action: string | null; end: string | null };
  archivedScreenshotReport?: string;
  play: string | null;
}

export function summarize(runId: string, results: EvalResult[]) {
  const total = results.length;
  const completed = results.filter((r) => r.status === 'completed'
    && r.validations.at(-1)?.ok && r.verdict === 'pass').length;
  const playtestPasses = results.filter((r) => r.verdict === 'pass').length;
  const elapsed = results.map((r) => r.elapsedMs);
  return {
    runId, total, completed, playtestPasses,
    successRate: total ? completed / total : 0,
    averageMs: total ? Math.round(elapsed.reduce((a, b) => a + b, 0) / total) : 0,
    longestMs: Math.max(0, ...elapsed), timeoutMs: EVAL_TIMEOUT_MS, results,
  };
}

function duration(ms: number) {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)} 分 ${s % 60} 秒`;
}

export function summaryMarkdown(summary: ReturnType<typeof summarize>) {
  const rows = [
    `# ${BRAND.productName} 评测 · ${summary.runId}`, '',
    `交付成功 ${summary.completed}/${summary.total}（${(summary.successRate * 100).toFixed(1)}%），最近一次宿主试玩通过 ${summary.playtestPasses}/${summary.total}。平均用时 ${duration(summary.averageMs)}，最长 ${duration(summary.longestMs)}。`,
    '', '交付成功要求项目完成、最后一次宿主校验通过且试玩报告为 pass。耗时包含建项目、制作、修复和校验，失败及超时均计入平均值。修复回合单独列出。', '',
    '| 题目 | 引擎 | 状态 | 用时 | 引擎判断 / 规划 / 实现 / 评审 | 重建 / 配置纠正 | 修复 | 生图 | 最近试玩 | 截图 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ];
  const details: string[] = [];
  for (const r of summary.results) {
    const t = r.turns;
    const link = (title: string, path: string | null) => path ? `[${title}](./${r.id}/${path})` : '—';
    const shots = [link('首帧', r.screenshots.first), link('操作', r.screenshots.action), link('结束', r.screenshots.end)];
    if (r.archivedScreenshotReport) shots.unshift(link('历史试玩截图', r.archivedScreenshotReport));
    rows.push(`| ${r.id} | ${r.engine ?? '—'} | ${r.status} | ${duration(r.elapsedMs)} | ${t.advisor} / ${t.planner} / ${t.implementer} / ${t.reviewer} | ${t.repair} | ${r.images} | ${link(`${r.verdict} · ${r.score}`, r.report)} | ${shots.join(' ')} |`);
    details.push('', `## ${r.id}`, '', r.prompt, '', r.play ? `在桌面应用源码目录执行 \`${r.play}\`` : '未找到正式构建。', '');
    for (const item of r.preflight) details.push(`- 制作预检 ${item.kind}　${item.detail}`);
    if (r.error) details.push(`- 最终原因　${r.error.replace(/\s+/gu, ' ')}`);
    if (!r.validations.length) details.push('- 宿主校验未返回结果。');
    r.validations.forEach((v, i) => {
      details.push(`- 第 ${i + 1} 次宿主校验　${v.ok ? '通过' : v.findings.join(' / ').replace(/\s+/gu, ' ')}`);
    });
  }
  return [...rows, ...details, ''].join('\n');
}
