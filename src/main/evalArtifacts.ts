import { lstat, readFile, readdir, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import type { GameplayExperienceReport } from './gameplayExperienceEvaluator.js';
import type { EvalResult } from './evaluation.js';

async function regularFile(root: string, path: string) {
  const file = join(root, path);
  try {
    const info = await lstat(file);
    return info.isFile() && info.size > 0 && await realpath(file) === file ? info : null;
  } catch {
    return null;
  }
}

export async function collectArtifacts(root: string, runId: string, result: EvalResult) {
  const entrypoint = result.engine === 'godot' ? 'build/web/index.html' : 'dist/index.html';
  if (await regularFile(root, entrypoint)) {
    result.entrypoint = entrypoint;
    result.play = `npm run eval:play -- ${runId}/${result.id}`;
  }
  const latest = 'artifacts/playtest/latest';
  const report = await readReport(root, latest);
  if (!report) return;
  result.report = latest + '/report.json';
  result.verdict = report.verdict;
  result.score = report.score;
  result.screenshots = await collectScreenshots(root, latest, report);
  if (Object.values(result.screenshots).some(Boolean)) return;

  // A final preflight failure publishes a report with no frames. Link the
  // most recent actual play separately, keeping the final verdict intact.
  const history = join(root, 'artifacts/playtest/history');
  if (await realpath(history).catch(() => null) !== history) return;
  for (const id of (await readdir(history)).sort().reverse()) {
    if (!/^\d{8}T\d{9}Z-[a-f0-9]{8}$/u.test(id)) continue;
    const directory = 'artifacts/playtest/history/' + id;
    const archived = await readReport(root, directory);
    if (!archived) continue;
    const shots = await collectScreenshots(root, directory, archived);
    if (!Object.values(shots).some(Boolean)) continue;
    result.screenshots = shots;
    result.archivedScreenshotReport = directory + '/report.json';
    return;
  }
}

async function readReport(root: string, directory: string) {
  const path = directory + '/report.json';
  const info = await regularFile(root, path);
  if (!info || info.size > 1024 * 1024) return;
  const report: GameplayExperienceReport = JSON.parse(await readFile(join(root, path), 'utf8'));
  if (report.version !== 1 || !['pass', 'repair'].includes(report.verdict) || !Number.isFinite(report.score)) return;
  return report;
}

async function collectScreenshots(root: string, directory: string, report: GameplayExperienceReport) {
  const shots = report.screenshots;
  if (!shots) return { first: null, action: null, end: null };
  async function shot(name?: string | null) {
    if (!name || !/^artifacts\/playtest\/latest\/screenshots\/[\w.-]+\.png$/u.test(name)) return null;
    const path = name.replace('artifacts/playtest/latest', directory);
    return await regularFile(root, path) ? path : null;
  }
  const steps = report.journey ?? [];
  const restart = steps.map((step) => step.action).lastIndexOf('restart');
  const action = steps.find((step) => step.action === 'primary') ?? steps.find((step) => step.action === 'move');
  return {
    first: await shot(shots.before) ?? await shot(steps[0]?.screenshotPath),
    action: await shot(action?.screenshotPath) ?? await shot(shots.action?.[0]),
    // The final "after" is usually the restarted game. Preserve the last state before restart.
    end: await shot(steps[restart - 1]?.screenshotPath) ?? await shot(shots.after),
  };
}
