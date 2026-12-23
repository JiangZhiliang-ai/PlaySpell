import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { evalPaths, type EvalResult } from '../src/main/evaluation.js';
import { PreviewServer } from '../src/main/previewServer.js';

const [target, option, extra] = process.argv.slice(2);
const [runId, id, tail] = (target ?? '').split('/');
if (!id || tail !== undefined || extra || (option && option !== '--check')) {
  throw new Error('用法：npm run eval:play -- 批次/题目id [--check]');
}
const { root, run } = evalPaths(runId, id);
const { results } = JSON.parse(await readFile(join(run, 'summary.json'), 'utf8')) as { results: EvalResult[] };
const result = results.find((row) => row.id === id);
if (!result?.entrypoint) throw new Error('该题没有保留可预览的构建');
const server = new PreviewServer();
const godot = result.engine === 'godot';
try {
  const url = await server.start(id, root, {
    directory: godot ? 'build/web' : 'dist', sourceFallback: false,
    sourceAssetOverlay: false, hideGodotSplash: godot,
  });
  const response = await fetch(url);
  if (!response.ok || !(await response.text()).trim()) throw new Error(`访问构建失败 HTTP ${response.status}`);
  console.log(`${id} · HTTP ${response.status} · ${url}`);
  if (option !== '--check') {
    const command = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open';
    execFileSync(command, [url]);
    console.log('按 Ctrl+C 关闭本地试玩服务');
    await new Promise<void>((done) => {
      process.once('SIGINT', done);
      process.once('SIGTERM', done);
    });
  }
} finally {
  await server.stopAll();
}
