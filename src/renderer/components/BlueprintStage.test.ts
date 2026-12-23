import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import type { GameAssetRecord } from '../../shared/contracts';
import { translateProgress, type Phase } from '../progressTranslator';
import { BlueprintStage } from './BlueprintStage';

const start = '2026-12-22T00:00:00Z';
function render(phase: Phase, assets: GameAssetRecord[] = []) {
  const progress = translateProgress({
    status: 'running',
    events: [
      {
        id: 'a',
        projectId: 'p',
        kind: 'lifecycle',
        message: '',
        title: '',
        timestamp: start,
        stage: 'verify',
        method: 'harness/repair/attempt-started',
      },
    ],
  });
  return renderToStaticMarkup(
    createElement(BlueprintStage, {
      progress: { ...progress, phase },
      assets,
      previewUrl: 'http://127.0.0.1:5678/',
    }),
  );
}
it.each([
  ['plan', 'bp-wave'],
  ['make', 'bp-floor'],
  ['test', 'bp-key'],
  ['repair', 'bp-scan'],
  ['done', 'M248 158'],
] as const)('按阶段绘制 %s，不依赖外部图像', (phase, marker) => {
  expect(render(phase)).toContain(marker);
  expect(render(phase)).not.toMatch(/<image|\.png|\.gif/);
});
it('只展示本轮最近三张生成图片，排除导入和历史记录', () => {
  const assets = [1, 2, 3, 4, 5, 6].map(
    (i) =>
      ({
        id: String(i),
        kind: 'image',
        source: i === 5 ? 'imported' : 'generated',
        relativePath: 'public/assets/' + i + '.webp',
        createdAt: i === 6 ? '2025-12-22T00:00:00Z' : start.replace('00Z', '0' + i + 'Z'),
      }) as GameAssetRecord,
  );
  const html = render('make', assets);
  expect(html.match(/<image /g)).toHaveLength(3);
  for (const i of [2, 3, 4]) expect(html).toContain('http://127.0.0.1:5678/assets/' + i + '.webp');
});
it('支持静态降级且源文件小于 15 KB', () => {
  const files = ['BlueprintStage.tsx', 'blueprintStage.css'].map((name) =>
    readFileSync(new URL(name, import.meta.url), 'utf8'),
  );
  expect(files[1]).toMatch(/prefers-reduced-motion: reduce[\s\S]*animation:\s*none/);
  expect(files.join('')).not.toMatch(/\.(png|gif)/i);
  expect(Buffer.byteLength(files.join(''))).toBeLessThan(15000);
});
