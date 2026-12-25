import { spawn } from 'node:child_process';
import { constants } from 'node:fs';
import { chmod, copyFile, mkdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { desktopExecutable } from './desktop-runtime.mjs';
import { collectArtifacts } from '../src/main/evalArtifacts.js';
import {
  EVAL_TIMEOUT_MS, evalPaths, initialProgress, parseEvalArgs, parsePrompts,
  summarize, summaryMarkdown, type EvalPrompt, type EvalResult,
} from '../src/main/evaluation.js';

const electron = desktopExecutable();
const args = parseEvalArgs(process.argv.slice(2), process.env.PLAYSPELL_EVAL_PROMPTS);
const prompts = parsePrompts(JSON.parse(await readFile(args.source, 'utf8')), args.only);
const runId = new Date().toISOString().replace(/[-:.]/gu, '');
const { base, run, userData } = evalPaths(runId, prompts[0]!.id);
const privateRun = dirname(userData);
const results: EvalResult[] = [];
for (const path of [base, dirname(run), dirname(privateRun)]) {
  await mkdir(path, { recursive: true, mode: 0o700 });
  if (await realpath(path) !== path) throw new Error('评测目录不能包含符号链接');
}
await mkdir(run, { mode: 0o700 });
await mkdir(privateRun, { mode: 0o700 });
await writeFile(join(run, 'prompts.json'), JSON.stringify(prompts, null, 2) + '\n');
console.log(`评测批次 ${runId} · ${prompts.length} 题 · ${run}`);

try {
  for (const prompt of prompts) {
    console.log(`[${results.length + 1}/${prompts.length}] ${prompt.id} · ${new Date().toISOString()}`);
    const result = await runOne(prompt);
    results.push(result);
    const summary = summarize(runId, results);
    await publish('summary.json', JSON.stringify(summary, null, 2) + '\n');
    await publish('summary.md', summaryMarkdown(summary));
    console.log(`${prompt.id} · ${result.status} · ${Math.round(result.elapsedMs / 1000)} 秒 · ${result.play ?? '无构建'}`);
  }
} finally {
  await rm(privateRun, { recursive: true, force: true });
}
const summary = summarize(runId, results);
console.log(`交付成功 ${summary.completed}/${summary.total} · ${join(run, 'summary.md')}`);
if (summary.completed !== summary.total) process.exitCode = 1;

async function publish(name: string, content: string) {
  const path = join(run, name);
  await writeFile(path + '.tmp', content, { flag: 'wx' });
  await rename(path + '.tmp', path);
}

async function runOne(prompt: EvalPrompt): Promise<EvalResult> {
  const { root, userData, progress } = evalPaths(runId, prompt.id);
  const home = join(userData, 'codex-home');
  const auth = join(home, 'auth.json');
  await mkdir(root, { mode: 0o700 });
  await mkdir(home, { recursive: true, mode: 0o700 });
  const started = Date.now();
  const result: EvalResult = {
    ...prompt, ...initialProgress(), repairAttempts: 0, startedAt: new Date(started).toISOString(),
    elapsedMs: 0, report: null, verdict: null, score: null, entrypoint: null, play: null,
    screenshots: { first: null, action: null, end: null },
  };
  try {
    await copyFile(join(homedir(), '.codex', 'auth.json'), auth, constants.COPYFILE_EXCL);
    await chmod(auth, 0o600);
    // The parent waits for each Electron process to exit. Even a blocked main
    // loop cannot extend its case deadline or share a runtime with the next case.
    const child = spawn(electron, [`--user-data-dir=${userData}`, '.'], {
      stdio: 'inherit',
      env: { ...process.env, CODEX_HOME: home, PLAYSPELL_EVAL_CASE: JSON.stringify({ runId, ...prompt }) },
    });
    let timedOut = false;
    let forceStop: NodeJS.Timeout | undefined;
    const deadline = setTimeout(() => {
      timedOut = true;
      console.error(`${prompt.id} 超时，停止当前应用`);
      child.kill('SIGTERM');
      forceStop = setTimeout(() => child.kill('SIGKILL'), 10_000);
    }, Math.max(0, started + EVAL_TIMEOUT_MS - Date.now()));
    try {
      const code = await new Promise<number | null>((done, reject) => {
        child.once('error', reject);
        child.once('exit', done);
      });
      result.elapsedMs = Date.now() - started;
      const snapshot = await readFile(progress, 'utf8').catch(() => null);
      if (snapshot) Object.assign(result, JSON.parse(snapshot));
      if (timedOut || result.elapsedMs > EVAL_TIMEOUT_MS) {
        result.status = 'timeout';
        result.error = '单题超过 30 分钟，已停止';
        result.elapsedMs = EVAL_TIMEOUT_MS;
      } else if (code !== 0 || result.status === 'running') {
        result.status = 'failed';
        result.error ??= `Electron 未正常完成（退出码 ${code}）`;
      }
    } finally {
      clearTimeout(deadline);
      clearTimeout(forceStop);
    }
    result.repairAttempts = result.turns.repair;
    await collectArtifacts(root, runId, result);
  } catch (error) {
    result.elapsedMs ||= Date.now() - started;
    if (result.status !== 'timeout') result.status = 'failed';
    result.error ??= error instanceof Error ? error.message : String(error);
    console.error(result.error);
  } finally {
    await rm(userData, { recursive: true, force: true });
  }
  return result;
}
